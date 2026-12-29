importScripts('address.js','image.js','capture.js')
const {local,session}=chrome.storage
chrome.sidePanel.setPanelBehavior({openPanelOnActionClick:true})
chrome.runtime.onInstalled.addListener(()=>chrome.contextMenus.removeAll(()=>{
  chrome.contextMenus.create({id:'text',contexts:['selection'],title:'发送到生图词库'})
  chrome.contextMenus.create({id:'image',contexts:['image'],title:'发送到生图词库'})
}))

// 选站、收集、领取和确认共用一个串行入口，避免异步取图越过切站边界。
let pending=Promise.resolve()
function serial(job){
  const result=pending.then(job)
  pending=result.catch(()=>{})
  return result
}
function requireValid(ok){if(!ok)throw Error('需要重新连接')}
async function current(){
  const {target}=await local.get('target')
  if(!target||!target.site||serverSite(target.site)!==target.site||typeof target.version!=='string')return {site:null,version:null}
  return target
}
const binding=id=>'window:'+id
async function keyFor(site,scope){
  requireValid(typeof scope==='string'&&scope.length<=256)
  const pair=JSON.parse(scope)
  requireValid(Array.isArray(pair)&&pair.length===2&&pair.every(x=>typeof x==='string'&&x.trim()))
  const bytes=new TextEncoder().encode(JSON.stringify([site,...pair]))
  return 'queue:'+btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))))
}
async function handle(message){
  const {windowId,type,scope,previous,claim,ack}=message
  requireValid(Number.isSafeInteger(windowId)&&windowId>=0)
  const name=binding(windowId),target=await current()
  if(type==='e7:start'){
    const panel=crypto.randomUUID()
    await session.set({[name]:{panel,version:target.version}})
    return {ok:true,...target,panel}
  }
  const slot=(await session.get(name))[name]
  requireValid(slot&&slot.panel===message.panel&&target.version===message.version&&target.site===message.site)
  if(type==='e7:change'){
    const site=serverSite(message.address)
    requireValid(site)
    const next=site===target.site?target:{site,version:crypto.randomUUID()}
    if(next!==target)await local.set({target:next})
    await session.set({[name]:{panel:slot.panel,version:next.version}})
    return {ok:true,...next}
  }
  requireValid(target.site&&slot.version===target.version)
  if(type==='d7:web'){
    await chrome.tabs.create({url:target.site})
    return {ok:true}
  }
  requireValid(type==='c74:sync')
  const empty={ok:true,items:[]}
  if(scope===null){
    if(slot.active===await keyFor(target.site,previous))await session.set({[name]:{panel:slot.panel,version:slot.version}})
    return empty
  }
  const key=await keyFor(target.site,scope)
  if(slot.active!==key){
    if(claim!==true)return empty
    await session.set({[name]:{...slot,active:key}})
  }
  const queue=(await local.get(key))[key]||[]
  if(queue.length&&Array.isArray(ack)&&ack.includes(queue[0].id)){
    queue.shift()
    if(queue.length)await local.set({[key]:queue});else await local.remove(key)
  }
  return {ok:true,items:queue.slice(0,1)}
}
chrome.runtime.onMessage.addListener((m,sender,reply)=>{
  if(sender.id!==chrome.runtime.id||sender.url!==chrome.runtime.getURL('panel.html'))return false
  serial(()=>handle(m)).then(reply,()=>reply({ok:false,items:[]}))
  return true
})
chrome.windows.onRemoved.addListener(id=>serial(()=>session.remove(binding(id))))
chrome.contextMenus.onClicked.addListener((info,tab)=>serial(async()=>{
  const name=binding(tab?.windowId),slot=(await session.get(name))[name],target=await current()
  const active=target.site&&slot?.version===target.version?slot.active:null
  return collect(info,tab,active)
}).catch(()=>status(tab,info,false,'未能暂存，请检查扩展存储空间，先处理已有草稿')))
