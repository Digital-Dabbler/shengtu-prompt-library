// 7C.11 仅使用项目锁定的 SDK 与随包目录，不发现本机 Pi 或联网查询模型。
import { ModelRuntime } from '@earendil-works/pi-coding-agent';
import { builtinModels, qwenProvider, routesFor } from './providers713.mjs';
import { combineAnalyzers, createAnalyzer } from '../spaces/smart-model.mjs';

export function qwenModels() {
  return structuredClone(builtinModels(qwenProvider));
}

// 上游客户端即使收到指定的密钥，仍会叠加进程里的额外请求头、项目或日志配置。
// 不临时改 process.env（其他并发任务也在用它），发现冲突就在发送前拒绝。
function checkEnvironment(api) {
  const names = api === 'anthropic-messages' ? ['ANTHROPIC_CUSTOM_HEADERS','ANTHROPIC_LOG']
    : api.startsWith('google') ? ['GOOGLE_GENAI_USE_VERTEXAI','GOOGLE_GENAI_USE_ENTERPRISE',
      'GOOGLE_CLOUD_PROJECT','GOOGLE_CLOUD_LOCATION','GOOGLE_APPLICATION_CREDENTIALS',
      'GOOGLE_GENAI_API_VERSION','GOOGLE_GENAI_USER_PROJECT','GOOGLE_GENAI_ACCESS_TOKEN','GOOGLE_GENAI_DEBUG']
    : ['OPENAI_CUSTOM_HEADERS','OPENAI_LOG','OPENAI_ADMIN_KEY','OPENAI_ORG_ID','OPENAI_PROJECT_ID'];
  if (names.some(name => process.env[name])) throw Error('本机环境与新版独立授权冲突，未发送材料。');
}

const clean = value => typeof value === 'string' ? value.trim() : '';
function limit(value, fallback, max) {
  const n = Number(value);
  return Number.isSafeInteger(n) && n > 0 && n <= max ? n : fallback;
}

// Pi 1.12.0: pi-ai/dist/auth/resolve.js：返回 undefined 会继续找机器环境变量，
// env:{} 也只是叠加。因此只读凭据库只认一个服务商，其他读取直接拒绝。
function credentials(provider, key) {
  return {
    async read(id) {
      if (id !== provider) throw Error('未授权的服务商。');
      return {type:'api_key', key, env:{}};
    },
    async list() { return [{providerId:provider, type:'api_key'}]; },
    async modify() { throw Error('禁止修改凭据。'); },
    async delete() { throw Error('禁止删除凭据。'); },
  };
}

// 单平台旧入口只接受明确给出的目录和授权，不参与管理页面的配置读取。
export function configure(env = {}) {
  const provider = clean(env.SWC711_PROVIDER);
  const key = clean(env.SWC711_API_KEY);
  const catalog = key ? builtinModels(provider) : [];
  const requested = new Set(clean(env.SWC711_MODELS).split(',').map(clean).filter(Boolean));
  const routes = new Map();
  if ([...requested].every(id=>catalog.some(m=>m.id===id))) {
    for (const id of requested) routes.set(id,{provider,id,key});
  }
  const chat = routes.keys().next().value;
  return settingsFor(routes,chat,clean(env.SWC711_IMAGE_MODEL)||chat,clean(env.SWC711_TEXT_MODEL)||chat,
    limit(env.SWC711_IMAGE_LIMIT,30,30));
}

export function configureProviders(value) {
  return {...settingsFor(routesFor(value),value.chat,value.image,value.text,30),
    customOrigin:value.custom?new URL(value.custom.baseUrl).origin:undefined,configRevision:value.revision};
}

function settingsFor(routes, chat, image, text, imageLimit) {
  const models = Object.freeze(routes.has(chat) ? [chat,...[...routes.keys()].filter(k=>k!==chat)] : []);
  async function open(ref, signal) {
    if (!models.length) throw Error('新版尚未配置独立的服务商、密钥和模型，未发送材料。');
    if (!models.includes(ref)) throw Error('所选模型不在允许清单内。');
    return openRoute(routes.get(ref),signal);
  }
  function analyzer(ref) {
    const route = routes.get(ref);
    return createAnalyzer({SWC_SMART_PROVIDER:route?.provider,SWC_SMART_MODEL:route?.id},
      async ({signal}) => (await openRoute(route,signal)).runtime);
  }
  return {analyze:combineAnalyzers(analyzer(image),analyzer(text)),provider:routes.get(chat)?.provider ?? '',
    models,open,imageLimit,imageModel:routes.has(image)?image:'',textModel:routes.has(text)?text:''};
}

const probe=Symbol('单次连接测试');

// Pi 1.12 的 RequestOptions.fetch 只管 HTTP；固定走 SSE，禁止其他来源及重定向。
function guardedFetch(model,once) {
  const origin=model.api==='google-vertex' ? 'https://aiplatform.googleapis.com' : new URL(model.baseUrl).origin;
  let sent=false;
  return async (input,init)=>{
    const url=new URL(input instanceof Request ? input.url : input);
    if (url.origin!==origin || (model.provider==='custom' && url.href!==model.baseUrl+'/chat/completions')) {
      throw Error('接口地址与授权不匹配。');
    }
    if (once && sent) throw Error('连接测试禁止重试。');
    sent=true;
    return fetch(input,{...init,redirect:'error'});
  };
}

async function openRoute({provider,id,key,baseUrl,vision}, signal) {
  signal?.throwIfAborted();
  if (provider==='google-vertex' && (key==='gcp-vertex-credentials' || /^<[^>]+>$/.test(key))) {
    throw Error('请使用独立授权，不能使用本机凭据。');
  }
  const runtime = await ModelRuntime.create({credentials:credentials(provider,key),
    modelsPath:null, allowModelNetwork:false, refreshOnCreate:false, signal});
  try {
    signal?.throwIfAborted();
    if (provider==='custom') {
      // 不给注册项传 apiKey：Pi 的配置值语法会展开环境变量或运行命令。
      runtime.registerProvider(provider,{api:'openai-completions',baseUrl,models:[{
        id,name:id,reasoning:false,input:vision?['text','image']:['text'],
        cost:{input:0,output:0,cacheRead:0,cacheWrite:0},contextWindow:32768,maxTokens:4096,
      }]});
    }
    const model = runtime.getModel(provider,id);
    if (model?.provider !== provider || model.id !== id) throw Error('找不到所选模型。');

    // SDK 会话预检走 getAuth；推理、摘要及 completeSimple 都走 streamSimple。
    const auth = runtime.getAuth.bind(runtime);
    runtime.getAuth = async (target, options) => {
      if ((typeof target === 'string' ? target : target.provider) !== provider) throw Error('未授权的服务商。');
      return auth(provider, {...options,apiKey:key,env:{}});
    };
    const pinned=structuredClone(model);
    for (const method of ['streamSimple','stream']) {
      const stream = runtime[method].bind(runtime);
      runtime[method] = (target, context, options) => {
        if (target?.provider !== provider || target.id !== id) throw Error('本轮不能切换模型。');
        checkEnvironment(pinned.api);
        return stream(pinned,context,{...options,apiKey:key,env:{},transport:'sse',
          fetch:guardedFetch(pinned,options?.[probe])});
      };
    }
    return {runtime,model};
  } catch(error) { await runtime.dispose(); throw error; }
}

// 只走独立运行时，不创建会话，不加载工具、历史或用户材料。
export async function testConnection(settings, signal) {
  const id = settings.models[0];
  if (!id) throw Error('尚未配置独立授权和模型，未发送测试请求。');
  const deadline = AbortSignal.timeout(30000);
  const stop = signal ? AbortSignal.any([signal,deadline]) : deadline;
  try {
    const {runtime,model} = await settings.open(id,stop);
    try {
      stop.throwIfAborted();
      const reply = await runtime.completeSimple(model, {
        messages:[{role:'user',content:'请只回复 OK。',timestamp:Date.now()}],
      }, {signal:stop,maxTokens:32,maxRetries:0,[probe]:true});
      stop.throwIfAborted();
      if (reply.stopReason !== 'stop' || !reply.content.some(c => c.type === 'text' && clean(c.text))) throw Error();
      return {ok:true};
    } finally { await runtime.dispose(); }
  } catch {
    if (signal?.aborted) throw Error('已取消连接测试。');
    if (deadline.aborted) throw Error('连接测试超时，请稍后再试。');
    throw Error('连接测试失败，请检查授权、模型和网络。');
  }
}
