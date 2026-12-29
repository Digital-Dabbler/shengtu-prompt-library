// 网页沿用页签会话；Chrome 侧栏关闭会销毁页签，单独保存侧栏凭证。
const panel=typeof window!=='undefined'&&!!window.parent&&window.parent!==window
const storage=()=>panel?localStorage:sessionStorage
const site=globalThis.document?.body?.dataset?.site
const keyName=site?'swc.7e.session.'+site:'swc.7c.session'
const extension=site?'liaichnoocimilefilmcambpdhllcjhd':'apmnhonahaoeelojhkjbbgijkfaaegba'
const bridge=msg=>globalThis.chrome?.runtime?.sendMessage?.(extension,msg)?.catch(()=>null)
async function redeem(){
 const offer=await bridge({type:'d7:hello'})
 if(!offer?.ticket)return
 const res=await fetch('/redeem',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ticket:offer.ticket})})
 if(!res.ok)return
 const {token}=await res.json()
 if(!token)return
 sessionStorage.setItem(keyName,token)
 return {key:token,invalidate,chat:offer.chat}
}

export function linkWeb(ctx,dock){
 if(!panel){
   if(site||!globalThis.chrome?.runtime?.sendMessage)return
  // 扩展后台只在内存中登记网页，正常时保留报到，断开后降低重试频率。
  let timer,closed=false
  const seen=async()=>{
   if(closed||ctx.epoch()!==0)return
   const ok=await bridge({type:'d7:seen',scope:ctx.draftScope})
   if(!closed)timer=setTimeout(seen,ok?20000:40000)
  }
  seen()
  window.addEventListener('pagehide',()=>{closed=true;clearTimeout(timer);bridge({type:'d7:seen',scope:null})},{once:true})
  if(ctx.live.chat)dock.resumeChat(ctx.live.chat)
  return
 }
 const account=$('account'),group=document.createElement('div'),button=document.createElement('button')
 group.style.cssText='display:flex;align-items:center;gap:4px;flex:none'
 button.type='button';button.title='在网页中打开';button.setAttribute('aria-label',button.title)
 button.style.cssText='width:32px;height:32px;padding:8px;color:var(--muted)'
 button.innerHTML='<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3h7v7M21 3 10 14M10 5H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-5"/></svg>'
 account.before(group);group.append(button,account)
 button.onclick=async()=>{
  button.disabled=true
  try{
   if(site||location.hostname!=='127.0.0.1'){
    const {panelSend}=await import('./sync74.mjs')
    if(!(await panelSend({type:'d7:web'}))?.ok)throw Error()
    return
   }
   const res=await fetch('/handoff',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+ctx.live.key,'X-Library':JSON.parse(ctx.draftScope)[1]},body:'{}'})
   if(!res.ok)throw Error()
   const {ticket}=await res.json(),{panelSend}=await import('./sync74.mjs')
   if(!(await panelSend({type:'d7:web',scope:ctx.draftScope,ticket,chat:dock.chatId()}))?.ok)throw Error()
  }catch{ctx.toast('未能打开网页版，请重新加载扩展并确认已登录。')}
  finally{button.disabled=false}
 }
}
const $=id=>document.getElementById(id)

// 邀请码仅在生成时显示，不放进 HTML、地址、持久存储或提示消息。
export async function openInvites(ctx){
 const {menu,showMenu}=ctx,epoch=ctx.epoch()
 let box,input,busy=false
 const active=()=>menu.open&&ctx.epoch()===epoch&&menu.querySelector('#invite7')===box
 const clear=()=>{if(input)input.value='';input=null}
 function draw(html){
  clear()
  showMenu('邀请成员',`<div id="invite7" class="model712">${html}</div>`)
  box=menu.querySelector('#invite7')
 }
 async function request(action,revision,confirmChange=false){
  if(busy||!active())return
  busy=true
  try{
   if(confirmChange){
    const label=action==='close'?'关闭注册':'更换邀请码'
    if(!await ctx.confirm(label+'？','原邀请码会立即失效，已注册成员仍可登录。',label)||!active())return
   }
   if(action!=='get'||box.onclick)draw('<p role="status">正在更新邀请设置…</p>')
   const data=await ctx.api({op:'invite',action,...action!=='get'&&{revision}})
   if(!active())return
   const enabled=data.enabled===true,nextRevision=data.revision
   draw(`<p>${enabled?'邀请码注册已开启。持码人可注册为本站普通成员。':'成员注册已关闭。开启后，可将邀请码发给团队成员。'}</p>`+
    (data.code?'<label>团队邀请码<input readonly autocomplete="off" spellcheck="false"></label><p>仅本次显示。请复制后私下发送，不要公开转发。</p>':'')+
    `<button type="button" class="pr-main" data-invite="rotate">${enabled?'更换邀请码':'开启注册并生成邀请码'}</button>`+
    (enabled?'<button type="button" data-invite="close">关闭注册</button>':''))
   if(data.code){
    input=menu.querySelector('#invite7 input');input.value=data.code
     input.onclick=()=>input.select();input.focus();input.select()
   }
   box.onclick=event=>{
    const next=event.target.closest('[data-invite]')?.dataset.invite
    if(next==='rotate'||next==='close')return request(next,nextRevision,enabled)
   }
  }catch{
   if(!active())return
   draw('<p role="alert">未能确认注册状态，请重新读取。若没有收到新码，请更换邀请码。</p><button type="button" class="pr-main" data-invite="get">重新读取</button>')
   box.onclick=e=>{if(e.target.closest('[data-invite]'))return request('get')}
  }finally{busy=false}
 }
 menu.addEventListener('close',clear,{once:true})
 draw('<p role="status">正在读取邀请设置…</p>')
 await request('get')
}

function clearPage(){
 document.body.replaceChildren()
 document.body.inert=true
}
function invalidate(status){
 clearPage()
  if(status===401)storage().removeItem(keyName)
 location.reload()
}
export async function leaveLive(logout){
 clearPage()
  storage().removeItem(keyName)
 try{await logout();location.reload()}
 catch{
  document.body.inert=false
  document.body.textContent='此页签已退出，但未能确认服务端注销。请检查连接后刷新页面。'
 }
}

export async function enterLive(){
 document.title=site?'生图词库':'生图词库 · 7D 验收版'
 if(panel)window.parent.postMessage({type:'d7:ready',...site&&{version:7}},'chrome-extension://'+extension)
 window.addEventListener('pageshow',e=>{if(e.persisted)invalidate('restore')})
 const saved=storage().getItem(keyName)
 if(saved)return {key:saved,invalidate}
 if(!site&&!panel&&globalThis.chrome?.runtime?.sendMessage){
  const incoming=await redeem().catch(()=>null)
  if(incoming)return incoming
 }
 const root=$('auth7')
 const first=!!site&&location.hostname==='127.0.0.1'&&document.body.dataset.bootstrap!==undefined
 root.hidden=false
 root.innerHTML=`<form id="authForm" method="post">
  <h1>登录测试词库</h1>
  <label>账号<input id="authName" autocomplete="username" required></label>
  <label>密码<input id="authPassword" type="password" autocomplete="current-password" required></label>
  ${site&&!first?'<label id="inviteLabel" hidden>团队邀请码<input id="authInvite" placeholder="请粘贴管理员发来的邀请码" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="64" required disabled></label>':''}
  <output id="authError" role="alert"></output>
  <button id="authSubmit" type="submit">登录</button>
  <button id="authMode" type="button">没有账号？注册</button>
 </form>`
 const form=$('authForm'),mode=$('authMode'),submit=$('authSubmit'),error=$('authError'),password=$('authPassword')
 const invite=site&&!first?$('authInvite'):null
 let register=first
 if(site){
  mode.hidden=first
  mode.textContent='使用邀请码注册'
  root.querySelector('h1').textContent=register?'创建首位管理员':'登录生图词库'
  if(register){submit.textContent='创建并登录';password.autocomplete='new-password'}
 }else if(location.hostname!=='127.0.0.1'){
  mode.hidden=true
  root.querySelector('h1').textContent='登录测试词库 · 请使用服务器预建的测试账号'
 }
 mode.onclick=()=>{
  if(first||form.inert)return
  register=!register
  error.textContent=password.value=''
  if(invite){
   invite.value='';invite.disabled=$('inviteLabel').hidden=!register
  }
  password.autocomplete=register?'new-password':'current-password'
  submit.textContent=register?'注册并登录':'登录'
  mode.textContent=register?'已有账号？登录':site?'使用邀请码注册':'没有账号？注册'
  root.querySelector('h1').textContent=site?(register?'注册成员账号':'登录生图词库'):(register?'注册测试账号':'登录测试词库')
 }
 return new Promise(resolve=>{
  form.onsubmit=async e=>{
   e.preventDefault()
   if(form.inert)return
    const name=$('authName').value.trim()
    if(!name||!password.value){error.textContent='请输入账号和密码';return}
    const body={name,password:password.value}
    if(register&&invite){
     body.invite=invite.value.trim()
     if(!body.invite){error.textContent='请输入团队邀请码';return}
    }
   form.inert=true;error.textContent=register?'正在注册…':'正在登录…'
   try{
     const response=await fetch(register?'/register':'/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)})
    const data=await response.json()
    if(!response.ok||!data.token){error.textContent=data.error||'登录失败，请重试';return}
    storage().setItem(keyName,data.token)
    root.hidden=true;root.replaceChildren()
    resolve({key:data.token,invalidate})
   }catch{error.textContent='无法登录，请检查服务连接及浏览器存储权限。'}
    finally{password.value='';if(invite)invite.value='';form.inert=false}
  }
 })
}
