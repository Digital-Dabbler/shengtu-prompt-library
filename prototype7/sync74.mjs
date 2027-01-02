const release=globalThis.document?.body?.dataset?.site
const extension=release?'liaichnoocimilefilmcambpdhllcjhd':'apmnhonahaoeelojhkjbbgijkfaaegba'
export function panelSend(message){
 return new Promise(resolve=>{
  const {port1,port2}=new MessageChannel()
  const finish=value=>{clearTimeout(timer);port1.close();resolve(value)}
  const timer=setTimeout(()=>finish(null),12000)
  port1.onmessage=e=>finish(e.data)
  window.parent.postMessage(message,'chrome-extension://'+extension,[port2])
 })
}
export function receiver(scope,send,ingest,valid){
 let pending=false,last
 return async function sync(claim){
  if(pending||!valid())return
  pending=true
  try{
   for(let i=0;i<=60&&valid();i++){
    const result=await send({type:'c74:sync',scope,claim:claim&&i===0,ack:last?[last]:[]})
    if(!valid())return
    if(!result?.ok)return i?'failed':'unavailable'
    const item=result.items?.[0]
    if(!item||item.id===last)return i?'received':'empty'
    let draft=item
    if(item.kind==='image'){
     const [,type,encoded]=/^data:(image\/(?:jpeg|png|webp));base64,(.+)$/.exec(item.dataUrl)||[]
     if(!encoded)return 'failed'
     draft={kind:'image',file:new File([Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))],'image',{type})}
    }
    if(!await ingest(draft)||!valid())return 'busy'
    last=item.id
   }
   return 'received'
  }finally{pending=false}
 }
}
export function connectDrafts(ctx,view){
 const runtime=globalThis.chrome?.runtime,scope=ctx.draftScope
  const panel=!!globalThis.window?.parent&&window.parent!==window
  if((!panel&&(release||!runtime?.sendMessage))||!scope)return
  const send=panel?panelSend:msg=>runtime.sendMessage(extension,msg).catch(()=>null)
 let stopped=false,running=false,refocused=false,timer,delay=2500
 const epoch=ctx.epoch()
 const valid=()=>!stopped&&ctx.epoch()===epoch&&document.hasFocus()
 const sync=receiver(scope,send,view.ingest,valid)
 async function poll(claim){
  if(!valid())return
  if(running){refocused=true;return}
  clearTimeout(timer)
  running=true
  let state='failed'
  try{state=await sync(claim)}
  catch{if(claim&&valid())ctx.toast('暂时无法接收右键草稿。')}
  finally{running=false}
  if(refocused){refocused=false;return poll(true)}
  if(!valid())return
  // 空队列逐步放慢；聚焦或收到内容后恢复短间隔，断开时仍有上限地重试。
  if(state==='failed'||state==='unavailable')delay=Math.min(delay*2,40000)
  else if(claim||state==='received'||state==='busy')delay=2500
  else delay=Math.min(delay*2,10000)
  timer=setTimeout(()=>poll(claim&&state==='unavailable'),delay)
 }
 const claim=()=>poll(true)
 window.addEventListener('focus',claim);claim()
 return async()=>{
  stopped=true;clearTimeout(timer);window.removeEventListener('focus',claim)
  await send({type:'c74:sync',scope:null,previous:scope})
 }
}
