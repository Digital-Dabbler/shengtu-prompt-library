// 只读 Pi 1.12 随包目录，不查本机账号或远程模型。Pi 的签名见 pi-ai/dist/providers/all.d.ts。
import {builtinProviders, getBuiltinModels} from '@earendil-works/pi-ai/providers/all';

export const qwenProvider = 'qwen-token-plan-individual-cn';
export function check(condition,message) { if (!condition) throw Error(message); }

// Azure、Cloudflare 需要额外的部署地址/账号；Bedrock 不支持注入禁止跳转的 fetch。
// Vertex 的 API key 模式由 SDK 自行选择全球端点，不需要项目或区域凭证。
const catalog = new Map();
for (const {id,auth} of builtinProviders()) {
  if (!auth.apiKey || id === 'amazon-bedrock') continue;
  const models = getBuiltinModels(id).filter(m => m.provider === id &&
    (id === 'google-vertex' || (m.baseUrl.startsWith('https://') && !m.baseUrl.includes('{'))));
  if (models.length) catalog.set(id,models.map(m=>({id:m.id,vision:m.input.includes('image')})));
}
export function builtinModels(id) { return catalog.get(id) ?? []; }

export function customConfig({baseUrl,models}) {
  const invalid='请输入 HTTPS 或本机回环接口的基础地址，不带账号、参数或对话路径';
  check(typeof baseUrl==='string' && baseUrl.length<=2048 && /^https?:\/\/[^/]/i.test(baseUrl) &&
    !/[\s\\?#@]/.test(baseUrl) && URL.canParse(baseUrl),invalid);
  const url=new URL(baseUrl);
  check(url.protocol==='https:' || ['localhost','127.0.0.1','[::1]'].includes(url.hostname),invalid);
  const normalized=url.href.replace(/\/+$/,'');
  check(!/\/chat\/completions$/i.test(normalized),invalid);
  check(Array.isArray(models) && models.length>0 && models.length<=100,'请提供 1 到 100 个自定义模型');
  const ids=new Set();
  return {baseUrl:normalized,models:models.map(m=>{
    check(typeof m?.id==='string' && /^[a-zA-Z0-9._:@+/-]{1,200}$/.test(m.id) &&
      !ids.has(m.id) && typeof m.vision==='boolean','自定义模型名称重复或格式不正确');
    ids.add(m.id);
    return {id:m.id,vision:m.vision};
  })};
}

export function providersFor({keys,custom}) {
  const providers = [...catalog].map(([id,models])=>({id,models,configured:!!keys[id]}));
  providers.push({id:'custom',models:custom?.models ?? [],baseUrl:custom?.baseUrl ?? '',configured:!!keys.custom});
  return providers;
}

export function routesFor(value) {
  if (value.custom) customConfig(value.custom);
  check(!value.keys.custom || value.custom,'未配置自定义接口地址');
  const providers = providersFor(value);
  const routes = new Map();
  for (const {id:provider,models,baseUrl} of providers) {
    const key = value.keys[provider];
    for (const {id,vision} of models) routes.set(`${provider}/${id}`,{provider,id,vision,key,baseUrl});
  }
  check(routes.has(value.chat) && routes.has(value.text) && routes.get(value.image)?.vision,
    '请选择受支持的模型，图片反推需要看图能力');
  return new Map([...routes].filter(([,route])=>route.key));
}
