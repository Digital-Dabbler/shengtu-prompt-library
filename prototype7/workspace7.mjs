import {client7,watch74} from './client7.mjs'

export function createRecovery(ctx){
 const {menu,showMenu,esc,api,refresh,toast}=ctx
 let serial=0
 function reset(){serial++;menu.oninput=null;if(click)menu.removeEventListener?.('click',click);click=null}
 let click
 async function open(current,done){
  reset()
  const ticket=serial,epoch=ctx.epoch(),trash=!current
  const active=()=>ticket===serial&&epoch===ctx.epoch()&&menu.open
  const heading=trash?'回收站':'历史版本'
  let rows=[],query='',busy=false
  const kind={prompt:'提示词',term:'小词',plan:'方案'}
  const pic=a=>a.image||a.cover
  const image=a=>pic(a)?`<img alt="素材配图" loading="lazy" src="${esc(pic(a))}">`:''
  function list(){
   const today=new Date(),yesterday=new Date(today);yesterday.setDate(today.getDate()-1)
   let prior='',html=''
   rows.forEach(({asset:a,at},i)=>{
    if(![a.title,a.text,a.avoid,a.usage,kind[a.kind]].some(s=>s?.toLowerCase().includes(query)))return
    const date=new Date(at),day=date.toDateString()
    const group=day===today.toDateString()?'今天':day===yesterday.toDateString()?'昨天':date.toLocaleDateString('zh-CN')
    if(day!==prior)html+=`<h3>${group}</h3>`
    prior=day
    const time=date.toTimeString().slice(0,5)
    html+=`<div class="rc-row"><button data-rc="preview" data-i="${i}">${image(a)}<span><strong>${esc(a.title)}</strong><small>${kind[a.kind]} · ${time}</small></span></button>${trash?`<button data-rc="restore" data-i="${i}">恢复</button>`:`<button data-rc="preview" data-i="${i}">查看</button>`}</div>`
   })
   return html||`<p>${query?'没有匹配的素材':trash?'回收站是空的':'暂无历史版本'}</p>`
  }
  function draw(){
   showMenu(heading,`<div class="rc7">${trash?`<input type="search" aria-label="搜索已删除的素材" placeholder="搜索已删除的素材" value="${esc(query)}">`:''}<div data-rc-list>${list()}</div></div>`)
  }
  function preview(i,a){
   const extras=[['分类',a.browseCategory],['避免',a.avoid],['说明',a.usage],['风格',a.styleText]].filter(([,v])=>v).map(([k,v])=>`<p>${k}：${esc(v)}</p>`).join('')
   showMenu(trash?'素材预览':'版本预览',`<div class="rc7"><strong>${esc(a.title)}</strong>${image(a)}<p>${esc(a.text)}</p>${extras}<div class="rc-row"><button data-rc="back">返回</button><button data-rc="${trash?'restore':'confirm'}" data-i="${i}">${trash?'恢复':'恢复此版本'}</button></div></div>`)
  }
  showMenu(heading,'<p>正在读取…</p>')
  const marker=menu.querySelector('h2')
  try{rows=(await api(trash?{op:'trash'}:{op:'versions',id:current.id})).items}
  catch(e){if(active()&&!e.stale)showMenu(heading,`<p>${esc(e.message)}</p>`);return}
  if(!active()||marker!==menu.querySelector('h2'))return
  draw()
  menu.oninput=e=>{
   if(!active()||e.target.type!=='search')return
   const target=menu.querySelector('[data-rc-list]');if(!target)return
   query=e.target.value.trim().toLowerCase();target.innerHTML=list()
  }
  click=async e=>{
   const data=e.target.closest('[data-rc]')?.dataset
   if(!data?.rc||busy||!active())return
   if(data.rc==='back')return draw()
   const row=rows[data.i];if(!row)return
   const {asset,batch}=row
   if(data.rc==='preview')return preview(data.i,asset)
   if(data.rc==='confirm')return showMenu('恢复这个版本？',`<p>当前内容会保留在历史版本中。未保存的修改将丢失。</p><button data-rc="preview" data-i="${data.i}">取消</button><button data-rc="restore" data-i="${data.i}">恢复</button>`)
   if(data.rc!=='restore')return
   busy=true;menu.inert=true
   try{
    await api(trash?{op:'undo',scope:'mine',batch,ids:[asset.id]}:{op:'restoreVersion',id:current.id,version:current.version,batch})
    if(epoch!==ctx.epoch())return
    if(active()){menu.close();done?.()}
    await refresh();if(epoch===ctx.epoch())toast('已恢复')
   }catch(err){if(!err.stale&&active())toast(err.message)}finally{busy=false;menu.inert=false}
  }
  menu.addEventListener('click',click)
  menu.addEventListener('close',()=>{if(ticket===serial&&!menu.open)reset()},{once:true})
 }
 return {reset,trash:()=>open(),versions:open}
}

export function instantUndo(out,ctx){
 let timer,serial=0
 function reset(){
  serial++;clearTimeout(timer);out.hidden=true;out.onclick=null
 }
 function show(label,{batch,items,savedId,item},undo){
  reset()
  const id=savedId||item?.id
  if(!batch&&!id)return
  const ticket=serial,epoch=ctx.epoch(),until=Date.now()+8000
  const count=items?.length>1?` ${items.length} 条`:''
  out.innerHTML=`<span>${label}${count}</span>${id?'<button data-undo="view">查看</button>':''}${batch?'<button data-undo="yes">撤销</button>':''}<button data-undo="close" aria-label="关闭提示">×</button>`
  out.hidden=false;timer=setTimeout(reset,8000)
  out.onclick=async e=>{
   const action=e.target.dataset.undo
   if(!action||ticket!==serial)return
   reset()
    if(epoch!==ctx.epoch()||Date.now()>=until)return
    try{
     if(action==='view'&&id){
      await ctx.refresh()
      if(epoch!==ctx.epoch()||serial!==ticket+1)return
      const row=ctx.rows().find(x=>x.id===id)
      return row?ctx.inspectItem(row):ctx.toast('该素材已不在词库中。')
     }
     if(action!=='yes'||!batch)return
     if(undo)return await undo()
    await ctx.api({op:'undo',scope:'mine',batch})
    if(epoch!==ctx.epoch())return
    await ctx.refresh()
    if(epoch===ctx.epoch()&&serial===ticket+1)ctx.toast('已恢复')
   }catch(err){if(!err.stale&&epoch===ctx.epoch())ctx.toast(err.message)}
  }
 }
 return {show,reset}
}

export async function workspace7(ctx){
 let cancelConfirm,stopWatching
 const live=ctx.live&&{...ctx.live,invalidate(status){stopWatching?.();cancelConfirm?.();ctx.live.invalidate?.(status)}}
 const client=client7(fetch,live),session=await client.start()
 const {libraries,categoryNames,user,current}=session
 if(ctx.live)ctx.draftScope=JSON.stringify([user.id,current])
 const accounts=ctx.live?[user]:session.accounts
 const index=ctx.live?libraries.findIndex(l=>l.id===current):0
 if(index<0)throw Error('当前资源库不可用，请联系管理员')
 const {epoch,preference}=client
 const feedback=instantUndo(document.getElementById('instant7'),ctx)
 ctx.approvalFeedback=feedback
 ctx.smartDone=job=>{
  const skipped=Number(job.duplicates??job.reusedTerms)||0
  const usage=job.reusedCount!=null?`，复用 ${job.reusedCount} 个`:skipped?`，跳过 ${skipped} 个重复项`:''
  feedback.show(`${job.reused?'提示词已存在':'已收录提示词'}，新增 ${Number(job.added)||0} 个小词${usage}`,job)
 }
 let sequence=0
  async function api(body,{quiet=false}={}){
   const label=body.op==='smart'&&['manual','collect','text'].includes(body.action)?'已收录':body.op==='save'?(body.items.some(x=>x.id)?'已保存修改':'已收录'):
   ({favorite:'已收录',collect:'已收录',metadata:'已保存修改',delete:'已删除'})[body.op]
  const personal=body.scope!=='public'
  const ticket=personal&&(label||body.op==='restoreVersion'||(body.op==='undo'&&body.ids))?++sequence:0
  const result=await client.api(body)
  if(ticket&&ticket===sequence){
    if(quiet)feedback.reset()
    else if(body.op==='smart'&&body.action==='collect')ctx.smartDone(result)
    else if(result.reused&&result.item)feedback.show('提示词已存在',result)
    else if(label&&result.batch)feedback.show(label,result)
   else feedback.reset()
  }
  return result
 }
 const {toast}=ctx
 let access={},serial=0
 const report=e=>{if(!e.stale)toast(e.message)}
 // 每张卡只回答发起它的请求；并发请求不排队，避免稍后误确认过期操作。
 function confirm(title,lines=[],label='确认'){
  if(cancelConfirm||(live&&epoch()!==0))return Promise.resolve(false)
  const ticket=epoch()
  return new Promise((resolve,reject)=>{
   const dialog=document.createElement('dialog'),heading=document.createElement('h2')
   const note=document.createElement('p'),actions=document.createElement('div')
   const yes=document.createElement('button'),no=document.createElement('button')
   dialog.className='dk-dialog';actions.className='row'
   heading.textContent=title;note.textContent=[lines].flat().join('\n')
   dialog.setAttribute('aria-label',title)
   note.id='confirm75-note';dialog.setAttribute('aria-describedby',note.id)
   yes.type=no.type='button';yes.textContent=label;no.textContent='取消';no.autofocus=true
   actions.append(yes,no);dialog.append(heading,note,actions)
   function finish(ok){
    if(cancelConfirm!==cancel)return
    cancelConfirm=null
    const approved=ok&&dialog.open&&epoch()===ticket
    if(dialog.open)dialog.close()
    dialog.remove();resolve(approved)
   }
   const cancel=()=>finish(false)
   cancelConfirm=cancel
   yes.onclick=()=>finish(true);no.onclick=dialog.onclose=cancel
   dialog.oncancel=e=>{e.preventDefault();cancel()}
   try{document.body.append(dialog);dialog.showModal()}
   catch(e){cancelConfirm=null;dialog.remove();reject(e)}
  })
 }
 const tracking=live&&session.changes74===true
 let baseline,loading=false,sharedPublic
 async function refresh(){
  const ticket=++serial
  loading=true
  try{
   // 先取版本再读内容：并发发布只会多检查一次，不会漏掉。
   const stamp=tracking?await api({op:'changes'}):null
   if(ticket!==serial)return
   const [rows,rights]=await Promise.all([client.rows(),stamp?stamp.access:api({op:'access'})])
   if(ticket!==serial)return
   access=rights
   const synced=await ctx.syncSharing?.()
   if(ticket!==serial||live&&epoch()!==0)return
   ctx.update(rows)
   if(tracking){
    baseline=stamp;sharedPublic=synced?stamp.public:undefined
    if(!stopWatching&&typeof window!=='undefined')stopWatching=watch74(checkChanges)
   }
  }finally{if(ticket===serial)loading=false}
 }
 async function checkChanges(){
  if(!baseline||loading||epoch()!==0)return
  const ticket=serial,current=()=>ticket===serial&&epoch()===0
  const next=await api({op:'changes'})
  if(!current())return
  const rights=JSON.stringify(next.access)!==JSON.stringify(baseline.access)
  const published=next.public!==sharedPublic
  const flags={mine:published||next.mine!==baseline.mine,review:next.access.reviewer&&(published||next.review!==baseline.review),access:rights}
  access=next.access
  if(flags.mine||flags.review||rights){
   try{
    const ok=await ctx.syncChanges(flags,current)
    if(!current())return
    if(ok){
     baseline={...next,public:baseline.public};sharedPublic=next.public
    }
   }finally{if(current())ctx.updateSharing?.()}
  }
  if(next.public!==baseline.public){
   const rows=await client.rows(ctx.rows())
   if(!current())return
   ctx.update(rows,true);baseline.public=next.public
  }
 }
 Object.assign(ctx,{integrated:true,api,epoch,preference,confirm,refresh,identities:()=>accounts,categories:()=>categoryNames})
 async function save(kind,title,text,image){
  if(!text?.trim()){toast('请先填写正文');return false}
  const item=kind===2?await api({op:'favorite',title,text,image}):await api({op:'save',items:[{kind:'term',title,text}]})
  await ctx.refresh()
  if(item.reused&&image&&ctx.rows().find(x=>x.id===item.item.id)?.img!==image)throw Error('相同正文已存在，未替换原图。请到提示词详情修改图片。')
  if(item.reused)toast('已收录过')
  return true
 }
 const recovery=createRecovery(ctx)
 ctx.versions=recovery.versions
 const history=recovery.trash
 const modelAdmin=live&&user.admin===true&&session.modelAdmin===true
  ?(await import('./model-admin712.mjs')).openModelAdmin.bind(null,ctx):null
  return {save,history,report,index,user,modelAdmin,memberAdmin:!!live&&user.admin===true&&session.memberAdmin===true,access:()=>access,accounts:accounts.map(a=>a.name),libs:libraries.map(l=>l.name),
 checkChanges,
 logout(){stopWatching?.();cancelConfirm?.();return client.logout()},
 switchLibrary(index){cancelConfirm?.();return client.switchLibrary(index)},
 async select(user,lib){
  cancelConfirm?.();feedback.reset();recovery.reset();serial++;access=ctx.live?session.access:await client.switchTo(user,lib);await ctx.refresh()
 }}
}
