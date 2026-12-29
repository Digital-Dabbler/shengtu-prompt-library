import {randomUUID} from 'node:crypto';
import {configureProviders,testConnection} from '../pi-sdk/runtime.mjs';
import {builtinModels,check,customConfig,providersFor,qwenProvider} from '../pi-sdk/providers713.mjs';

// 旧千问配置只在内存中转换；打开页面、重启和测试均不写保险箱。
function load(saved) {
  if (saved?.keys) return saved;
  const qwen = id => `${qwenProvider}/${id}`;
  return {keys:saved?.apiKey ? {[qwenProvider]:saved.apiKey} : {},revision:saved?.revision ?? randomUUID(),
    chat:qwen(saved?.chat ?? 'qwen4-max'),image:qwen(saved?.image ?? 'qwen4-max'),
    text:qwen(saved?.text ?? 'deepseek-v4.1-flash-1017')};
}

export function modelAdmin(vault,test=testConnection) {
  let value=load(vault.read()), testing=false;
  function view() {
    const {chat,image,text,revision}=value;
    return {providers:providersFor(value),chat,image,text,revision};
  }
  async function dispatch(body,apply) {
    const {action,revision,provider}=body;
    if (action==='get') return view();
    check(!testing,'连接测试正在进行，请稍后再试');
    check(revision===value.revision,'设置已经变化，请重新打开页面');
    check(provider==='custom'||builtinModels(provider).length,'请选择受支持的平台');
    if (action==='test') {
      check(body.confirmed===true && value.keys[provider],'请先保存授权并确认本次测试');
      check(typeof body.model==='string','请选择测试模型');
      const settings=configureProviders({...value,chat:`${provider}/${body.model}`});
      testing=true;
      try { await test(settings,AbortSignal.timeout(30000)); return {ok:true}; }
      catch { throw Error('连接测试未成功，请核对授权、模型和网络。未自动重试。'); }
      finally { testing=false; }
    }
    check(action==='save'||action==='clear','不支持此操作');
    const next={...value,keys:{...value.keys},revision:randomUUID()};
    if (action==='clear') delete next.keys[provider];
    else {
      const {chat,image,text,apiKey=''}=body;
      Object.assign(next,{chat,image,text});
      check(typeof apiKey==='string' && /^[!-~]{0,4096}$/.test(apiKey),'授权格式不正确');
      if (provider==='custom') {
        next.custom=customConfig(body);
        check(!apiKey || !Object.entries(value.keys).some(([id,key])=>id!=='custom' && apiKey===key),
          '自定义接口需要独立授权，请勿填写其他平台的授权');
        if (value.keys.custom && next.custom.baseUrl!==value.custom.baseUrl) {
          check(apiKey && apiKey!==value.keys.custom,'更换接口地址需要新授权，不能沿用原接口的授权');
        }
      } else check(body.baseUrl===undefined && body.models===undefined,'内置平台不支持更换接口地址或模型目录');
      if (apiKey) next.keys[provider]=apiKey;
      if (next.custom) {
        const fields=[next.custom.baseUrl,...next.custom.models.map(m=>m.id)];
        for (const key of [...Object.values(value.keys),apiKey]) {
          check(!key || !fields.some(field=>field===key || (key.length>=8 && field.includes(key))),
            '接口地址或模型名不能包含授权信息');
        }
      }
    }
    const settings=configureProviders(next);
    vault.write(next);
    value=next;
    apply(settings);
    return view();
  }
  return {dispatch,settings:configureProviders(value)};
}
