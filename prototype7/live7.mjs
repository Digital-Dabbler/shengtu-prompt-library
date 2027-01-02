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
 button.type='button';button.title='打开网页版';button.setAttribute('aria-label',button.title)
 button.className='pr-button';button.innerHTML=ctx.icon('browser')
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

// 过期后只读取页面内存，独立弹窗不打断原有编辑框，也不请求已变更的库。
export function expiredLibrary(ctx,reverse,dock){
 const lib=$('lib')
 lib.textContent='已过期 · 复制草稿'
 lib.onclick=()=>{
  const drafts=[...reverse.recoveryDrafts(),...dock.recoveryDrafts()]
  const dialog=document.createElement('dialog')
  dialog.className='dk-dialog lib-expired'
  dialog.innerHTML=`<h2>此页的资源库已变更</h2><p>已停止写入。请先复制未保存的内容，再刷新页面。图片和附件请保留本地原件。</p>
   ${drafts.length?`<select aria-label="选择草稿">${drafts.map(d=>`<option>${ctx.esc(d.title)}</option>`).join('')}</select>
    <textarea readonly rows="7" aria-label="草稿正文"></textarea><button data-copy>复制这份草稿</button>`:'<p>没有可提取的收录或聊天草稿。</p>'}
   <p>返回后，收起小库或关闭其他弹窗，可从左上角再次复制草稿。</p><button data-close>返回原页面</button>`
  if(drafts.length){
   const select=dialog.querySelector('select'),input=dialog.querySelector('textarea'),copy=dialog.querySelector('[data-copy]')
   input.value=drafts[0].text
   select.onchange=()=>{input.value=drafts[select.selectedIndex].text}
   copy.onclick=()=>ctx.copy(drafts[select.selectedIndex||0].text,copy)
  }
  dialog.querySelector('[data-close]').onclick=()=>dialog.close()
  dialog.onclose=()=>dialog.remove()
  document.body.append(dialog);dialog.showModal()
 }
 lib.onclick()
}

export async function changeLibrary(id,{ctx,remote,dock,reverse,editing,disconnect,connect,restore,refresh}){
 const previous=ctx.libraryId()
 if(editing())throw Error('请先保存或取消当前编辑，再切换资源库。')
 const blocked=dock.canSwitchLibrary()||reverse.canSwitchLibrary()
 if(blocked)throw Error(blocked)
 try{
  await disconnect?.()
  await remote.switchLibrary(id)
  restore(previous)
  const results=await Promise.allSettled([dock.switchLibrary(),reverse.switchLibrary(),refresh()])
  const failed=results.find(r=>r.status==='rejected')
  if(failed)throw failed.reason
 }finally{if(ctx.draftScope)connect()}
}

export function libraryRows({libraries,current,libraryAdmin},query,esc){
 const key=query.trim().toLowerCase()
 return libraries.map(({name,id,path,offline},i)=>{
  const selected=id===current,local=libraryAdmin===true
  if(!name.toLowerCase().includes(key)&&!(local&&path?.toLowerCase().includes(key)))return ''
  return `<div class="lib-row"><button data-lib="choose" data-index="${i}" aria-current="${selected}" ${offline?'disabled':''}>
   <span><strong>${esc(name)}</strong>${local&&path?`<small title="${esc(path)}">${esc(path)}</small>`:''}</span>
   ${offline?'<small>离线</small>':''}${selected?'<b>✓</b>':''}</button>
   ${local?`<button data-lib="more" data-index="${i}" aria-label="${esc(name)}的更多操作">⋯</button>`:''}</div>`
 }).join('')||'<p>没有匹配的资源库</p>'
}

export async function openLibraries(ctx,remote,update,choose){
 const {menu,esc,showMenu,toast}=ctx,epoch=ctx.epoch()
 let box,data,query='',busy=false
 const active=()=>menu.open&&ctx.epoch()===epoch&&menu.contains(box)
 const button=(action,label)=>`<button type="button" data-lib="${action}">${label}</button>`
 function draw(title,body,handle){
  showMenu(title,`<div class="lib-picker">${body}</div>`)
  box=menu.querySelector('.lib-picker')
  const current=box
  box.onclick=e=>{
   const item=e.target.closest('[data-lib]')?.dataset
   if(item&&current===box&&active()&&!busy)return handle(item.lib,Number(item.index))
  }
 }
 function list(){
  draw('资源库',`<input type="search" aria-label="搜索资源库" placeholder="${data.libraryAdmin===true?'搜索名称或路径':'搜索资源库'}" value="${esc(query)}">
   <div class="lib-list">${libraryRows(data,query,esc)}</div>`+
   (data.libraryAdmin===true?'<hr>'+button('create','＋ 创建资源库')+button('open','打开资源库…'):''),(action,i)=>{
   const row=data.libraries[i]
   if(action==='choose')return row.id===data.current?menu.close():run(()=>choose(row.id))
   if(action==='more')return more(row,i)
   if(action==='create')return nameForm()
   if(action==='open')return pick({action},list)
  })
  const input=box.querySelector('input')
  input.oninput=()=>{query=input.value;box.querySelector('.lib-list').innerHTML=libraryRows(data,query,esc)}
 }
 function nameForm(row,value=row?.name||''){
  draw(row?'重命名':'创建资源库',`<form><input required aria-label="资源库名称" placeholder="资源库名称" value="${esc(value)}">
   <button class="pr-main">${row?'保存':'选择父目录…'}</button></form>`+button('back','返回'),list)
  const input=box.querySelector('input');input.select()
  box.querySelector('form').onsubmit=e=>{
   e.preventDefault();const name=input.value.trim()
   if(!name)return toast('请填写资源库名称')
   return row?request({action:'rename',id:row.id,name}):selectParent(name)
  }
 }
 function selectParent(name){return pick({action:'preview',name},()=>nameForm(null,name))}
 function preview({ticket,name,path}={}){
  if(![ticket,name,path].every(v=>typeof v==='string'&&v.trim()))throw Error('未收到完整的创建预览，请更新服务后重试。')
  draw('创建资源库',`<p>将在以下位置创建「${esc(name)}」</p><div data-lib-path>${esc(path)}</div>
   <button type="button" class="pr-main" data-lib="confirm">确认创建</button>`+
   button('reselect','重选父目录…')+button('edit','修改名称')+button('back','返回'),action=>{
   if(action==='edit')return nameForm(null,name)
   if(action==='reselect')return selectParent(name)
   if(action==='confirm')return request({action:'create',ticket})
   list()
  })
 }
 function more(row,i){
  const {id,name,path,builtin,offline}=row
  draw(esc(name),(path?`<p>${esc(path)}</p>`:'')+button('rename','重命名')+
   (offline?'':button('reveal','打开所在目录'))+(builtin?'':button('relocate','重新定位…'))+
   (i?button('up','上移'):'')+(i<data.libraries.length-1?button('down','下移'):'')+
   (id===data.current?'':button('remove','移除登记'))+button('back','返回'),async action=>{
    if(action==='back')return list()
    if(action==='rename')return nameForm(row)
    if(action==='relocate')return pick({action,id},()=>more(row,i))
    if(action==='up'||action==='down'){
     const ids=data.libraries.map(l=>l.id)
     ids.splice(i,1);ids.splice(action==='up'?i-1:i+1,0,id)
     return request({action:'reorder',ids})
    }
    if(action==='remove'&&!await ctx.confirm('移除「'+name+'」的登记？',
     [path||'','所有成员的列表都将移除此库，不删除文件。可选择原目录重新打开。'],'移除登记'))return
    return request({action,id})
   })
 }
 async function run(fn){
  if(!active()||busy)return
  busy=menu.inert=true
  const block=e=>e.preventDefault();menu.addEventListener('cancel',block)
  try{await fn()}catch(e){if(!e.stale)toast(e.message)}
  finally{busy=menu.inert=false;menu.removeEventListener('cancel',block)}
 }
 async function boundedAction(body){
  let timer
  try{return await Promise.race([remote.libraryAction(body),new Promise(resolve=>{timer=setTimeout(resolve,2000)})])}
  catch{return null}finally{clearTimeout(timer)}
 }
 async function checkRegistration(timedOut){
  draw('资源库','<p role="status">正在核对登记状态…</p>',()=>{})
  const latest=await boundedAction({action:'list'})
  if(!active())return
  if(!Array.isArray(latest?.libraries)){
   draw('资源库','<p role="alert">未能读取清单，登记状态不明。请重新读取后再操作。</p>'+button('list','重新读取'),()=>request({action:'list'}))
   return
  }
  data=latest;query='';update(data);list()
  toast((timedOut?'选择文件夹超时，':'')+'未能确认取消，可能已登记。已刷新清单，请核对资源库位置。')
 }
 async function pick(body,restore){
  if(!active()||busy)return
  const requestId=Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('')
  const controller=new AbortController(),{signal}=controller
  const cancel=()=>controller.abort()
  const escape=e=>{e.preventDefault();cancel()}
  const close=()=>{if(!menu.open)cancel()}
  draw('选择文件夹','<p role="status">请在系统窗口中选择'+(body.action==='preview'?'父目录':'资源库文件夹')+'。</p>'+button('cancel','取消选择'),cancel)
  menu.addEventListener('cancel',escape);menu.addEventListener('close',close)
  const timer=setTimeout(()=>controller.abort(Error('选择文件夹超时，请重新选择。')),130000)
  try{
   const stopped=new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))
   const result=await Promise.race([remote.libraryAction({...body,requestId},{signal}),stopped])
   signal.throwIfAborted()
   if(!active())return
   if(result.cancelled)return restore()
   if(body.action==='preview')return preview(result.preview)
   data=result;update(data);if(body.action==='open')query=''
   list()
  }catch(e){
   // 浏览器中断 fetch 不保证服务端收到断连；未能确认取消时，登记可能已完成。
   if(signal.aborted){
    const ack=await boundedAction({action:'cancel',requestId})
    if(!active())return
    if(ack?.cancelled!==true&&body.action!=='preview')return checkRegistration(signal.reason.name!=='AbortError')
   }
   if(!active()||e.stale)return
   restore()
   if(e.name!=='AbortError')toast(e.message)
  }finally{
   clearTimeout(timer);menu.removeEventListener('cancel',escape);menu.removeEventListener('close',close)
  }
 }
 function request(body){
  return run(async()=>{
    const result=await remote.libraryAction(body)
    if(!active()||result.cancelled)return
    data=result;update(data)
    if(['create','rename'].includes(body.action))query=''
   list()
  })
 }
 draw('资源库','<p role="status">正在读取…</p>'+button('list','重新读取'),()=>request({action:'list'}))
 await request({action:'list'})
}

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
