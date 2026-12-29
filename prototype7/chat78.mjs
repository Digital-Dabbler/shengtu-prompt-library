// 小库的对话存于服务端；未发送的草稿只在本页按会话暂存。
import {accept,lengthOf,readAttachments,uploadBooks} from './attachments79.mjs'
import {position,openingIdeas} from './model.mjs'
import {renderMarkdown} from './markdown713.mjs'
const fresh=()=>({text:'',steer:'',items:[],images:[],files:[]})
const picker=`<input type="file" hidden multiple accept="${accept}">`
const parseInfo='选择 Office 或 PDF 后，原件会传到当前词库服务所在的电脑，只在内存中解析文字，不保存原件，也不调用模型。'
const keys='Ctrl + Enter 或 Shift + Enter 换行'
const hint=`Enter 发送给小库 · ${keys} · 可能产生模型费用`
const toolPhrases={
 search:['正在翻词库，找找灵感…','刚查过词库'],library:['正在查词库里的记录…','刚查过词库记录'],
 details:['正在细看素材…','刚看过素材详情'],similar:['正在找风格相近的素材…','刚查过相似素材'],
 duplicate:['正在看看有没有重复的…','刚核对过重复项'],skill:['正在翻创作手册…','刚翻过创作手册'],
 files:['正在清点附件…','刚查过附件清单'],document:['正在翻阅附件…','刚读过附件'],
 sheet:['正在查看表格…','刚查过表格'],image:['正在看参考图的细节…','刚看过参考图'],
 notes:['正在翻这段对话的笔记…','刚查过会话笔记'],draft:['正在整理会话草稿…','刚整理过草稿'],
 proposal:['正在拟一份修改建议…','已拟好建议，尚未写入词库']
}
function toolPhrase(event){
 if(!event||!Object.hasOwn(toolPhrases,event.kind))return ''
 if(event.state==='failed')return '这一步没走通，正在等后续回复…'
 const [doing,done]=toolPhrases[event.kind]
 return event.state==='active'?doing:event.state==='done'?done:''
}
function policy({enabled,privacy},brief=false){
 const model=privacy?`${privacy.endpoint||privacy.provider} / ${privacy.model?.replace?.(privacy.provider+'/','')??'未设置'}`:enabled?'已启用':'未启用'
 if(brief)return `近期对话、附件和引用素材可能会交给模型（${model}）处理，并产生费用。`
 if(privacy?.native===true)return `小库对话模型：${model}\n\n添加附件时不会上传或调用模型。发送后，文件和图片原件（含原始元数据）会在词库服务所在电脑上随本会话长期保存，同一会话可继续使用。\n\n发送、追加要求或重新生成时，对话、图片、文件名和引用素材会交给模型，可能产生费用。模型可按需读取附件内容，检索你有权查看的私人和公共素材。\n\n修改词库仍需你确认。收录页的图片反推和文字提词使用独立配置。`
  return `小库对话模型：${model}\n\n输入文字或添加素材不会调用模型。${parseInfo}图片会压成静态图，文本和代码只按文字读取。\n\n发送后，压缩图片、文件名和提取的文字会存入当前会话历史。发送或重新生成时，近期对话、图片、文件内容和引用素材会交给模型，可能产生费用。长文件会自动选段。模型还可按需检索当前库中你能查看的私人及公共素材，并将相关结果用于后续请求。\n\n修改词库仍需你确认。收录页的图片反推和文字提词使用独立配置。`
}
const verbs={save:'新增',edit:'修改',delete:'删除',share:'申请投稿',restore:'恢复',restoreVersion:'恢复版本',undo:'撤销'},kinds={term:'小词',prompt:'提示词',plan:'方案'}
const fields={title:'名称',text:'正文',avoid:'避免',usage:'用法',styleText:'风格',browseCategory:'分类',visualRole:'画面作用',quote:'原句'}
const photo=url=>/^data:image\/jpeg;base64,[a-zA-Z0-9+/]+=*$/.test(url)

function preview(p){
 if(!p||!Object.hasOwn(verbs,p.action)||(!Object.hasOwn(kinds,p.kind)&&p.action!=='undo'))return null
 const verb=verbs[p.action],kind=kinds[p.kind]
 const describe=row=>Object.entries(fields).filter(([key])=>row[key]||p.before?.[key]||p[key])
  .map(([key,label])=>`${label}：${row[key]||'（空）'}`).join('\n')
 const before=p.before?`修改前\n${describe(p.before)}\n\n修改后\n`:''
 const title=p.action==='undo'?'撤销个人词库变更':p.action==='restoreVersion'?`恢复${kind}的历史版本`:`${verb}个人词库中的${kind}`
 return {verb,title,body:before+describe(p)}
}

export function mountChat(root,ctx){
 const {esc,icon}=ctx,drafts=new Map(),expanded=new WeakSet(),codes=[]
 let parseAccepted=false,paused,ideas,offers=[]
 let browsing=false,editingTitle=false,canRename=false,readingTop=0
 let session,sessions,enabled,draft,mode,busy,error,timer,serial=0,privacy,accepted
 let notice,question,clock,started,phase='',observed=false,dismissed
 const durations=new Map(),votes=new Map()
 const elapsed=()=>Math.max(0,Math.round((Date.now()-started)/1000))
 const duration=n=>n<60?`${n} 秒`:`${Math.floor(n/60)} 分 ${n%60} 秒`
 function progress(){
  const sec=elapsed(),text=phase==='wait'?toolPhrase(session?.progress)||(sec<12?'思考中…':sec<30?'小库还在琢磨呢…':'这次有点慢，还在等回复…'):phase
  return `${text} · ${observed?'已等':'已用'} ${duration(sec)}`
 }
 function track(label,late=false){
  if(started==null){started=Date.now();observed=late}
  phase=label
 }
 function finishClock(){clearInterval(clock);clock=started=undefined;phase='';observed=false}
 function ask(title,body,label){
  if(question)return Promise.resolve(false)
  const epoch=ctx.epoch(),ticket=serial
  return new Promise(resolve=>{
   question={title,body,label,finish:yes=>resolve(yes&&epoch===ctx.epoch()&&ticket===serial)}
   draw();root.querySelector('[data-chat=dismissNotice]')?.focus({preventScroll:true})
  })
 }
 function answer(yes){
  const pending=question;question=null
  if(pending)pending.finish(yes)
 }
 function inform(body,title='小提示'){
  if(question)return
  notice={title,body}
  const slot=root.querySelector('.ch-notices')
  if(slot)slot.innerHTML=card();else draw()
 }
 function card(){
  const warning=error||(!session?.running&&session!==dismissed&&session?.error)
  const item=question||notice||(warning&&{title:'需要留意',body:warning})
  if(!item)return session?.running&&!phase?`<div class="ch-recheck">进度暂时未知${button('refreshChat','重新读取会话')}</div>`:''
  const warn=!question&&!notice
  return `<section class="ch-notice${warn?' ch-warning':''}" role="${warn?'alert':'status'}">${mark('info')}<div><strong>${esc(item.title)}</strong><p tabindex="0">${esc(item.body)}</p>${question?`<div class="ch-decisions">${button('dismissNotice','取消')}${button('confirmNotice',esc(item.label))}</div>`:warn&&error?button('refreshChat','重新读取会话'):''}</div>${question?'':glyph('dismissNotice','关闭提示','close')}</section>`
 }
 root.dataset.chat78=''
 function reset(){
  answer(false);finishClock();notice=dismissed=null;durations.clear();votes.clear()
  browsing=editingTitle=canRename=false;readingTop=0
  ideas=openingIdeas();offers=[]
  clearTimeout(timer);serial++;drafts.clear();draft=fresh();session=null;sessions=[];enabled=null
  privacy=accepted=null;paused=null;parseAccepted=false;busy=false;mode='mini';error='';draw()
 }
 const hasMessages=()=>!!session?.messages?.length
 // 点击外部临时折叠，显式收起则不记录。恢复本地视图，不发起聊天或重载会话。
 function collapseChat(){
  if(question)answer(false)
  if(mode==='mini'||root.ownerDocument?.querySelector?.('dialog[open]'))return
  editingTitle=false
  const log=root.querySelector('.dk-log'),input=root.querySelector('textarea')
  paused={mode,id:session?.id,top:log?.scrollTop,atEnd:log&&log.scrollTop+log.clientHeight>=log.scrollHeight-2,
   outer:root.scrollTop,field:input?.name,start:input?.selectionStart,end:input?.selectionEnd,scroll:input?.scrollTop}
  if(browsing){paused.top=readingTop;paused.atEnd=false;browsing=false}
  mode='mini';draw()
 }
 function restoreChat(){
  const saved=paused
  if(!saved)return
  paused=null;mode=saved.mode==='quick'&&!hasMessages()?'focus':saved.mode
  draw()
  const log=root.querySelector('.dk-log'),input=root.querySelector('textarea')
  if(saved.id===session?.id){
   if(log&&!saved.atEnd&&saved.top!=null)log.scrollTop=saved.top
   root.scrollTop=saved.outer
   if(input&&input.name===saved.field&&saved.start!=null){
    input.setSelectionRange(saved.start,saved.end);input.scrollTop=saved.scroll
   }
  }
  input?.focus({preventScroll:true})
 }
 root.ownerDocument?.addEventListener?.('click',event=>{
  if(!root.contains(event.target)&&!event.target.closest?.('dialog'))collapseChat()
 },true)
 function has(id){return draft.items.some(x=>x.id===id)}
 function filesReady(){
  if(!draft.files.some(f=>!!(f.data||f.book)!==(privacy?.native===true)))return true
  inform('附件处理方式已变更，请移除文件后重新添加。');return false
 }
 function add({id,title}){
  if(!id||has(id))return false
  if(busy||steering()||question){inform('小库正在处理，请稍后再添加。');return false}
  if(draft.items.length>=10){inform('一次最多引用 10 项素材。');return false}
  draft.items.push({id,title})
  draw();ctx.changed();return true
 }
 function button(action,label,i=0,disabled=false){
  return `<button data-chat="${action}" data-i="${i}"${action==='send'?` title="${hint}"`:''}${disabled?' disabled':''}>${label}</button>`
 }
 function batchPreview(m){
  const {items}=m.proposal
  if(!Array.isArray(items)||!items.length)return null
  const rows=items.map(preview)
  if(rows.some(p=>!p))return null
  const excluded=draft.excluded?.get(m.id)
  const selected=rows.flatMap((_,j)=>excluded?.has(j)?[]:[j])
  return {rows,selected}
 }
 function proposal(m,i,locked){
  if(!m.proposal)return ''
  const batch=m.proposal.action==='batch',p=batch?batchPreview(m):preview(m.proposal)
  if(!p)return '<small>提案内容不完整，无法批准。请重新生成。</small>'
  const pending=!m.approving&&!m.approved&&!m.rejected&&!m.undone
  const content=batch?`<strong>共 ${p.rows.length} 项变更</strong>`+p.rows.map((row,j)=>{
   const summary=`${row.verb} · ${m.proposal.items[j].title||row.title}`
   const check=pending?`<input type="checkbox" name="proposalItem" data-i="${i}" value="${j}" aria-label="选择${esc(summary)}"${p.selected.includes(j)?' checked':''}${locked?' disabled':''}>`:''
   const skipped=m.approved&&Array.isArray(m.selected)&&!m.selected.includes(j)
   return `<div class="ch-change">${check}<details><summary>${esc(summary)}${skipped?'（未执行）':''}</summary><p>${esc(row.title+'\n'+row.body)}</p></details></div>`
  }).join(''):`<strong>${esc(p.title)}</strong><p>${esc(p.body)}</p>`
  let controls='已确认执行'
  if(m.approving)controls='保存状态不确定，请先查看变更记录。'
  else if(m.undone)controls='已撤销'
  else if(m.rejected)controls='已取消'
  else if(m.approved&&m.approvedBatch)controls+=button('undoApproved','撤销本次变更',i,locked)
  else if(pending)controls=batch?button('reject','取消整组',i,locked)+button('approve',`核对所选 ${p.selected.length} 项`,i,locked||!p.selected.length):button('approve',`核对并${p.verb}`,i,locked)
  return `<section class="ch-proposal">${content}<div class="dk-line">${controls}</div></section>`
 }
 async function decide(m,action){
  if(!m?.proposal||m.approving||m.rejected||m.undone||draft.edit)return
  if(action==='undoApproved'){
   if(m.approved&&m.approvedBatch)return run(action,{...current(),messageId:m.id})
   return
  }
  if(m.approved)return
  const batch=m.proposal.action==='batch',epoch=ctx.epoch(),ticket=serial
  const p=batch?batchPreview(m):preview(m.proposal)
  if(!p)return
  if(action==='reject')return batch&&run(action,{...current(),messageId:m.id})
  if(batch&&!p.selected.length)return
  const body=batch?p.selected.map(j=>`${j+1}. ${p.rows[j].title}\n${p.rows[j].body}`).join('\n\n'):p.body
  try{
   const ok=await ask(batch?`执行所选 ${p.selected.length} 项变更？`:p.title+'？',body,batch?'确认执行':`确认${p.verb}`)
   if(ok&&epoch===ctx.epoch()&&ticket===serial)return run('approve',{...current(),messageId:m.id,...batch&&{selected:p.selected}})
  }catch{if(ticket===serial&&epoch===ctx.epoch())inform('未能显示确认信息，请重试。')}
 }
 function attachments(row,turn=''){
  const {images=[],files=[]}=row,open=expanded.has(row)
  const remove=(action,i,label)=>turn===''?`<button data-chat="${action}" data-i="${i}" aria-label="移除${label}" ${busy?'disabled':''}>${icon('close')}</button>`:''
  const pics=images.slice(0,open?images.length:3).map((url,i)=>photo(url)?`<div class="dk-file ch-photo">
   <button data-chat="zoom" data-i="${i}" data-turn="${turn}"><img loading="lazy" src="${url}" alt="查看图片 ${i+1}"><b>${i+1}</b></button>
   ${remove('detach',i,'图片 '+(i+1))}</div>`:'').join('')
  const toggle=images.length>3?`<button data-chat="toggleImages" data-turn="${turn}" aria-expanded="${open}" title="${open?'收起':'展开'}图片">${open?'收起':`+${images.length-3}`}</button>`:''
  const docs=files.map((f,i)=>{
   const size=f.size>=1048576?(f.size/1048576).toFixed(1)+' MB':f.size>=1024?Math.ceil(f.size/1024)+' KB':f.size?f.size+' B':''
   const detail=[size,f.sections?`已解析 ${lengthOf(f)} 字`:turn===''?'待发送原件':'按需读取',f.note].filter(Boolean).join(' · ')
   return `<div class="dk-file"><span tabindex="0" class="ch-doc" data-info="${esc(f.name+'\n'+detail)}">${esc(f.name)}<small>${esc(detail)}</small></span>${remove('detachFile',i,esc(f.name))}</div>`
  }).join('')
  return `${pics?`<div class="dk-files ch-pics">${pics}${toggle}</div>`:''}${docs?`<div class="dk-files">${docs}</div>`:''}`
 }
 function hidePeek(){root.querySelector('.ch-peek')?.hidePopover?.()}
 root.onpointerover=root.onfocusin=e=>{
  const target=e.target.closest('[data-chat=zoom],.ch-doc')
  if(!target||target.contains(e.relatedTarget)||e.pointerType==='touch')return
  const peek=root.querySelector('.ch-peek')
  if(!peek?.showPopover)return
  const win=root.ownerDocument.defaultView,box=target.getBoundingClientRect()
  const p=position(win.innerWidth,win.innerHeight,box),src=target.querySelector('img')?.src
  if(photo(src))peek.innerHTML=`<img src="${src}" alt="图片预览" style="height:${Math.max(0,p.height-18)}px">`
  else peek.textContent=target.dataset.info
  Object.assign(peek.style,{left:p.left+'px',top:p.top+'px',width:p.width+'px',maxHeight:p.height+'px'})
  peek.showPopover()
  if(p.top<box.top)peek.style.top=box.top-peek.offsetHeight-6+'px'
 }
 root.onpointerout=root.onfocusout=e=>{
  const target=e.target.closest('[data-chat=zoom],.ch-doc')
  if(target&&!target.contains(e.relatedTarget))hidePeek()
 }
 root.addEventListener?.('scroll',hidePeek,true)
 function context(){
  const {items,images,files}=draft
  const parts=[items.length&&`${items.length} 项素材`,images.length&&`${images.length} 张图`,files.length&&`${files.length} 个文件`].filter(Boolean)
  return parts.length?'本轮：'+parts.join('、'):''
 }
 async function confirmParse(active){
  const key=ctx.chatAccount&&`swc:chat-parse:${ctx.chatAccount}`
  if(key)try{parseAccepted=localStorage.getItem(key)==='1'||parseAccepted}catch{}
  if(parseAccepted)return true
  if(!await ask('解析文档？',parseInfo+'发送后，文件名和解析文字会存入会话历史并供模型使用。','继续解析')||!active())return false
  parseAccepted=true
  if(key)try{localStorage.setItem(key,'1')}catch{}
  return true
 }
 async function attach(files){
  if(!files.length||question)return
  if(busy||session?.running||draft.edit)return inform('请等处理或手改结束后再添加附件。')
  const ticket=++serial,epoch=ctx.epoch(),active=()=>ticket===serial&&epoch===ctx.epoch()
  busy=true;track('正在整理附件');draw()
  try{
   if(ctx.live&&enabled===null&&!privacy){
    const info=await ctx.api({op:'chat',action:'privacy'})
    if(!active())return
    privacy=info.privacy
   }
   if(!filesReady())return
   const next=await readAttachments(files,draft,{active,api:ctx.api,privacy,confirmParse:()=>confirmParse(active)})
   if(!next||!active())return
   Object.assign(draft,next)
  }catch(e){if(active()&&!e.stale)inform('本次未添加：'+e.message)}
  finally{if(active()){busy=false;finishClock();draw()}}
 }
 function turn(m,i){
  const locked=busy||session.running||!!draft.edit||!!question
  const retry=glyph('retry','重新生成','retry',locked,i)
  const parent=session.messages.findIndex(x=>x.id===m.parentId)
  const from=parent<0||parent===i-1?'':`<small class="ch-parent">接第 ${parent+1} 条</small>`
  const sources=m.materials?.map(x=>esc(x.title)).join('、')
  const refs=sources?`<small>引用：${sources}</small>`:''
  const note=m.attachmentNote?`<small>${esc(m.attachmentNote)}</small>`:''
  if(m.role==='user')return `<div class="dk-brief" aria-label="第 ${i+1} 条">${from}<p>${esc(m.text)}</p>${refs}${attachments(m,i)}${note}
   ${!session.running&&i===session.messages.length-1?retry:''}</div>`
  return `<article class="dk-turn" aria-label="第 ${i+1} 条">${from}${renderMarkdown(m.text,codes)}${refs}${note}
   <div class="dk-line ch-actions">${glyph('copy','复制回复','copy',false,i)}${vote('like','有帮助',m.id,i)}${vote('dislike','没帮助',m.id,i)}${retry}${glyph('edit','手动编辑','edit',locked,i)}${more('更多回复操作',button('branch','从这里继续',i,locked))}${durations.has(m.id)?`<small>用时 ${duration(durations.get(m.id))}</small>`:''}</div>${proposal(m,i,locked)}</article>`
 }
 function vote(action,label,id,i){
  return `<button data-chat="${action}" data-i="${i}" aria-label="${label}" aria-pressed="${votes.get(id)===action}" title="${label}（仅本页标记）"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M7 10H3v11h4zm0 0 5-7c2 0 3 1 2 5l-.3 1H20q2 0 1.4 2.5L19 19q-.5 2-3 2H7Z"/></svg></button>`
 }
 function steering(){return privacy?.native===true&&session?.running}
 // 尚未查询能力时不能先截断草稿；明确为旧模式后才使用旧限制。
 function textLimit(){return privacy?.native===true||(!privacy&&enabled===null)?'':' maxlength="20000"'}
 function steerInput(){
  return `<textarea name="text" rows="1" aria-label="追加要求" placeholder="追加要求，仅文字" ${busy?'disabled':''}>\n${esc(draft.steer)}</textarea>`
 }
 function composer(items,locked){
  if(steering())return `${steerInput()}<div class="dk-line ch-tools">${glyph('steer','追加要求','up',busy)}${glyph('stop','停止生成','stop',busy)}</div>`
  if(draft.edit&&!session?.running)return `<strong>手改为新版本，原回复保留</strong>
   <textarea name="edit" rows="6"${textLimit()} aria-label="手改正文" ${locked?'disabled':''}>\n${esc(draft.edit.text)}</textarea>
   <div class="dk-line">${button('cancel','取消')}${button('apply','保留新版',0,locked)}</div>`
   const parent=session?.messages.findIndex(m=>m.id===draft.parentId)??-1
  return `${parent<0?'':button('cancel',`接第 ${parent+1} 条继续 · 取消`)}
   ${items?`<div class="dk-items">${items}</div>`:''}${attachments(draft)}
   <textarea name="text" rows="${mode==='quick'?1:3}"${textLimit()} aria-label="发送给小库" placeholder="${hasMessages()?'继续对话…':'描述你想创作的画面…'}" ${locked?'disabled':''}>\n${esc(draft.text)}</textarea>
   ${picker}
    <small class="ch-count">${context()}</small><div class="dk-line ch-tools">${glyph('attach','添加图片或文件','plus',locked)}${modelPicker(locked)}${session?.running?glyph('stop','停止生成','stop',busy):glyph('send',hint,'up',busy)}</div>`
 }
 function mark(name){
  const shape={contract:'<path d="M20 4l-7 7m0-6v6h6M4 20l7-7m-6 0h6v6"/>',info:'<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-9v.5"/>',retry:'<path d="M4 10a8 8 0 1 1 1 7M4 4v6h6"/>',more:'<path stroke-width="3" d="M5 12h.1M12 12h.1M19 12h.1"/>'}[name]
  return shape?`<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${shape}</svg>`:icon(name)
 }
 function glyph(action,label,name,disabled=false,i=0){
  const title=action==='steer'?`Enter 追加要求 · ${keys}`:label
  return `<button type="button" data-chat="${action}" data-i="${i}" aria-label="${label}" title="${title}" ${disabled?'disabled':''}>${mark(name)}</button>`
 }
 function more(label,content){
  return `<details class="ch-more"><summary aria-label="${label}" title="${label}">${mark('more')}</summary><div>${content}</div></details>`
 }
 function historyPage(){
  const groups=new Map(),now=Date.now()
  for(const [i,item] of sessions.entries()){
   const date=new Date(item.updatedAt),valid=!!item.updatedAt&&Number.isFinite(+date)
   const age=valid?Math.max(0,now-date):0
   const group=valid?(age<7*86400000?'最近':'更早'):'以往对话'
   const time=!valid?'':age<60000?'刚刚':age<3600000?`${Math.floor(age/60000)} 分钟前`:age<86400000?`${Math.floor(age/3600000)} 小时前`:age<7*86400000?`${Math.floor(age/86400000)} 天前`:date.toLocaleDateString('zh-CN')
   if(!groups.has(group))groups.set(group,[])
   const selected=item.id===session?.id
   groups.get(group).push(`<button data-chat="chooseChat" data-i="${i}" aria-current="${selected}" title="${esc(item.title)}"><span>${esc(item.title)}</span><small>${time|| (selected?'当前':'')}</small></button>`)
  }
  return `<div class="dk-line ch-back">${glyph('backChat','返回对话','back')}聊天记录</div><div class="ch-history">${[...groups].map(([heading,rows])=>`<h3>${heading}</h3>${rows.join('')}`).join('')||'<p>还没有聊天记录</p>'}</div>`
 }
 function titleBar(locked){
  const title=esc(session?.title||'新对话')
  const name=editingTitle?`<input name="chatTitle" autocomplete="off" aria-label="编辑对话标题" value="${esc(draft.pendingTitle??session.title)}">${glyph('saveTitle','保存标题','check')}${glyph('cancelTitle','取消改名','close')}`:
   `<button data-chat="rename" class="ch-title" title="${canRename?'点击编辑标题':'当前对话'}" ${locked||!canRename||!session?'disabled':''}><span>${title}</span>${canRename&&session?icon('edit'):''}</button>${session&&privacy?.native?more('会话操作',button('deleteSession','删除会话',0,locked)):''}`
  return `<div class="dk-line ch-session">${glyph('history','聊天记录','history',locked)}${name}</div>`
 }
 function redrawTitle(){
  const top=root.querySelector('.dk-log')?.scrollTop;draw()
  const log=root.querySelector('.dk-log');if(log&&top!=null)log.scrollTop=top
  const field=root.querySelector('[name=chatTitle]');field?.focus();field?.select()
 }
 async function saveTitle(value){
  if(!editingTitle||busy)return
  const title=value.trim()
  if(!title||[...title].length>80)return inform('标题需要 1 至 80 个字')
  editingTitle=false
  if(title===session.title){delete draft.pendingTitle;return redrawTitle()}
  const top=root.querySelector('.dk-log')?.scrollTop,id=session.id,original=draft
  original.pendingTitle=title
  await run('rename',{sessionId:id,previous:session.title,title})
  if(session?.id!==id||original!==draft)return
  if(!error)delete original.pendingTitle
  else if(mode==='focus'){editingTitle=true;redrawTitle()}
  const log=root.querySelector('.dk-log');if(log&&id===session?.id&&top!=null)log.scrollTop=top
 }
 function models(){return privacy?.native===true&&Array.isArray(privacy.models)?privacy.models.filter(id=>typeof id==='string'&&id):[]}
 function modelPicker(locked){
  if(!models().length)return ''
  const options=models().map(id=>`<option value="${esc(id)}"${id===privacy.model?' selected':''}>${esc(id)}</option>`).join('')
  const id=privacy.model||models()[0],label=id.slice(id.indexOf('/')+1).replace(/^qwen/i,'Qwen ').replace(/-max$/i,' Max')
  return `<label class="ch-picker ch-model" title="${esc(id)}"><span>${esc(label)}</span>${icon('down')}<select name="model" aria-label="切换模型" ${locked?'disabled':''}>${options}</select></label>`
 }
 function welcome(){
  const info=ctx.context?.(),name=info?.accounts?.[info.user]
  return `<div class="ch-welcome"><h2>${name?`你好，${esc(name)}<br>`:''}今天想创作什么？</h2><div class="ch-ideas">${ideaButtons()}</div></div>`
 }
 function ideaButtons(){
  offers=busy||error||hasMessages()||draft.text||draft.edit?[]:ideas({sessionId:session?.id,items:draft.items,images:draft.images,files:draft.files,rows:ctx.rows?.()||[]})
  return offers.map(({label,icon:name},i)=>button('idea',icon(name)+`<span>${esc(label)}</span>`,i)).join('')
 }
 function fitInput(input){
  if(!input?.style)return
  const top=input.scrollTop
  input.style.height='auto'
  input.style.height=input.scrollHeight+'px'
  input.scrollTop=top
 }
 if(typeof ResizeObserver!=='undefined'){
  let width
  new ResizeObserver(([entry])=>{
   if(width===entry.contentRect.width)return
   width=entry.contentRect.width;fitInput(root.querySelector('textarea'))
  }).observe(root)
 }
 function draw(){
  clearInterval(clock)
  render()
  if(phase&&!question&&!error&&mode!=='mini'&&!browsing){
   clock=setInterval(()=>{const el=root.querySelector('[data-elapsed]');if(el)el.textContent=progress()},1000)
   clock.unref?.()
  }
  fitInput(root.querySelector('textarea'))
  const log=root.querySelector('.dk-log');if(log)log.scrollTop=hasMessages()?log.scrollHeight:0
 }
 function render(){
   codes.length=0
   root.dataset.mode=mode
   const full=mode==='focus',locked=busy||session?.running||!!question
   const notices=`<div class="ch-notices">${card()}</div>`
   const work=root.ownerDocument?.getElementById('work')
   if(work)work.inert=full
    if(mode==='mini'){
     if(steering()){
      root.innerHTML=notices+`<div class="dk-mini">${steerInput()}${glyph('steer','追加要求','up',busy)}${glyph('stop','停止生成','stop',busy)}${glyph('open','展开小库','expand')}</div>`
      return
     }
    const count=draft.items.length+draft.images.length+draft.files.length
    root.innerHTML=notices+`<div class="dk-mini">
     ${glyph('attach','添加图片或文件，也可拖入或粘贴','plus',locked||draft.edit)}${picker}
      <textarea name="text" rows="1"${textLimit()} aria-label="发送给小库" placeholder="有什么想法，告诉小库…" ${locked?(paused?'readonly':'disabled'):''}>\n${esc(draft.text)}</textarea>
      ${count||draft.edit||draft.parentId?button('draft',draft.edit?'手改':count?`${count} 项`:'分支'):''}
      ${session?.running?glyph('stop','停止生成','stop',busy):glyph('send',hint,'up',busy||draft.edit)}
     ${glyph('open','展开小库','expand')}</div>
      `
    return
   }
  const items=draft.items.map((x,i)=>button('remove',`<span>${esc(x.title)}</span>${icon('close')}`,i,busy)).join('')
  const messages=session?.messages||[]
  const start=full?0:Math.max(0,messages.length-2)
  const header=`<div class="dk-head dk-line">${icon('spark')}<strong>小库</strong>
   ${full?`${glyph('info','能力、隐私与费用','info')}${glyph('new','新对话','plus',locked)}${hasMessages()?glyph('quick','切换到快捷对话','contract'):glyph('min','缩回迷你输入框','contract')}`:`<small>${draft.items.length?`已选 ${draft.items.length} 项`:'快捷对话'}</small>${glyph('open','完整展开','expand')}`}</div>
   `
  if(full&&browsing){root.innerHTML=header+historyPage()+notices;return}
  const waiting=phase&&!question&&!error?`<div class="ch-wait" role="status">${icon('spark')}<span data-elapsed>${esc(progress())}</span></div>`:''
  root.innerHTML=header+`${full?titleBar(locked):''}
    ${messages.length||full||waiting?`<div class="dk-log${messages.length||waiting?'':' ch-empty'}" role="log" tabindex="0">${messages.slice(start).map((m,i)=>turn(m,start+i)).join('')||(!waiting?welcome():'')}${waiting}</div>`:''}
    ${notices}
    <div class="dk-composer">
    ${composer(items,locked)}
   </div><div class="ch-peek" popover="manual" role="tooltip"></div>`
 }
 function current(){return session?{sessionId:session.id}:{}}
 async function run(action,args={},poll=false){
  if(busy)return
  clearTimeout(timer)
  const ticket=++serial,epoch=ctx.epoch(),active=()=>ticket===serial&&ctx.epoch()===epoch
   if(!poll){busy=true;error='';notice=null;draw()}
  try{
   if(action==='deleteSession'){
    const ok=await ask('删除会话？',`将删除「${session.title}」的聊天记录、附件和未发送草稿，无法撤销。`,'确认删除')
    if(!ok||!active())return
   }
   if(action==='send'||action==='retry'||action==='steer'){
    const notice=JSON.stringify([privacy?.provider,privacy?.model,privacy?.version])
    const key=ctx.chatAccount&&`swc:chat-notice:${privacy?.native===true?'native:':''}${ctx.chatAccount}`
    if(key)try{accepted=localStorage.getItem(key)??accepted}catch{}
    if(accepted!==notice){
     const ok=await ask('关于模型费用',policy({enabled,privacy},true),'同意并继续')
     if(!active()||!ok)return
     accepted=notice
     if(key)try{localStorage.setItem(key,notice)}catch{}
    }
    if(privacy)args.notice=notice
   }
   if(['send','retry'].includes(action)){track(action==='retry'?'正在重新生成':'正在发送消息');draw()}
   if(action==='send'&&privacy?.native&&args.files){
    if(args.files.some(f=>f.book)){track('正在上传表格');draw()}
    args.files=await uploadBooks(args.files,body=>{if(!active())throw Error('发送已取消');return ctx.api(body)})
    if(!active())return
    track('正在发送消息');draw()
   }
   const request={op:'chat',action,...args}
   if(action==='switchModel'&&!session){
    const created=await ctx.api({op:'chat',action:'new'})
    if(!active())return
    if(!created.session?.id)throw Error('无法创建会话，请重新展开小库。')
    ;({session,sessions,enabled,privacy}=created)
    request.sessionId=session.id
   }
   let result=await ctx.api(request)
   if(!active())return
   if(result.confirmBatch){
    const {images,groups,maxCalls,token}=result.confirmBatch
    finishClock()
    const ok=await ask('分批分析图片？',`共 ${images} 张图，将分 ${groups} 组分析并汇总，最多调用模型 ${maxCalls} 次，可能产生额外费用。`,'同意并继续')
    if(!ok||!active())return
    track('正在提交图片');draw()
    result=await ctx.api({...request,batchToken:token})
    if(result.confirmBatch)throw Error('分批确认已失效，请重新发送。')
   }
   if(!active())return
   if(action==='send')draft={...fresh(),excluded:draft.excluded}
   if(action==='steer')draft.steer=''
   if(draft.steer&&!result.session?.running){
    draft.text=[draft.text,draft.steer].filter(Boolean).join('\n');draft.steer=''
    inform('生成已结束，未发送的追加要求已放回草稿。')
   }
   if(action==='edit'||action==='retry'){delete draft.edit;delete draft.parentId}
   if(action==='deleteSession')drafts.delete(session.id)
   else if(session)drafts.set(session.id,draft)
   if(session?.id!==result.session?.id&&session)draft=drafts.get(result.session?.id)||fresh()
     ;({session,sessions,enabled,privacy}=result)
    canRename=result.canRename===true
    if(session?.running)track('wait',started==null)
    else if(started!=null){
     const last=session?.messages?.at(-1)
     if(!observed&&action!=='stop'&&!session?.error&&last?.role==='assistant')durations.set(last.id,elapsed())
     finishClock()
    }
   if(!poll)ctx.changed()
   if(action==='approve'||action==='reject')draft.excluded?.delete(args.messageId)
   if(action==='approve'||action==='undoApproved'){
    try{await ctx.refresh()}catch{if(active())error='操作已完成，列表刷新失败，请刷新页面核对。'}
    if(!active())return
    if(action==='approve'&&result.approvedBatch){
     ctx.approvalFeedback?.show('已执行所选变更',{batch:result.approvedBatch},()=>{
      if(session?.id!==args.sessionId||busy||session.running||draft.edit)return inform('请回到原会话，等处理结束后在批准卡上撤销。')
      return decide(session.messages.find(x=>x.id===args.messageId),'undoApproved')
     })
    }else ctx.approvalFeedback?.reset()
   }
  }catch(e){
   if(active()&&!e.stale){
    error=e.message;finishClock()
    if(['approve','reject','undoApproved'].includes(action)){
     const m=session.messages.find(x=>x.id===args.messageId)
     if(m)m.approving=true
    }
   }
  }
  finally{
   if(active()){
    busy=false
     if(!poll||!session?.running||error){
      draw()
      if(mode!=='mini'&&!poll)root.querySelector(session?.running&&!steering()?'[data-chat="stop"]':'textarea')?.focus()
     }else{
      const label=root.querySelector('[data-elapsed]');if(label)label.textContent=progress()
     }
    if(session?.running&&!error)timer=setTimeout(()=>run('list',current(),true),1500)
   }
  }
 }
 root.oninput=({target})=>{
  if(target.name==='chatTitle'){draft.pendingTitle=target.value;return}
  if(target.name==='text'||target.name==='edit')fitInput(target)
  if(target.name==='text'){
   draft[steering()?'steer':'text']=target.value
   const box=root.querySelector('.ch-ideas')
   if(box&&(offers.length>0||!target.value))box.innerHTML=ideaButtons()
  }
  if(target.name==='edit'&&draft.edit)draft.edit.text=target.value
 }
 root.onchange=({target})=>{
  if(question)return
  if(editingTitle&&target.name==='model'){target.value=privacy.model;inform('请先保存标题或按 Esc 取消');return}
  if(target.name==='proposalItem'){
   const m=session?.messages[target.dataset.i],j=Number(target.value)
   if(busy||session?.running||draft.edit||m?.proposal?.action!=='batch'||m.approved||m.approving||m.rejected||!m.proposal.items?.[j])return
   draft.excluded??=new Map()
   const excluded=draft.excluded.get(m.id)||new Set()
   if(target.checked)excluded.delete(j);else excluded.add(j)
   draft.excluded.set(m.id,excluded)
   const approve=target.closest?.('.ch-proposal')?.querySelector('[data-chat=approve]')
   const count=m.proposal.items.length-excluded.size
   if(approve){approve.disabled=!count;approve.textContent=`核对所选 ${count} 项`}
   return
  }
  if(target.type==='file')return attach([...target.files])
  if(target.name==='model'&&!session?.running&&target.value!==privacy?.model&&models().includes(target.value))return run('switchModel',{...current(),model:target.value})
 }
 root.ondragover=e=>{
  if(e.dataTransfer.types.includes('Files')){e.preventDefault();root.classList?.add('dk-drag')}
 }
 root.ondragleave=()=>root.classList?.remove('dk-drag')
 root.ondrop=root.onpaste=e=>{
  if(browsing||editingTitle){if(e.dataTransfer)e.preventDefault();return}
  const files=(e.dataTransfer||e.clipboardData)?.files
  root.ondragleave()
  if(!files?.length)return
  e.preventDefault();e.stopPropagation?.();return attach([...files])
 }
 root.onkeydown=e=>{
  if(e.isComposing||e.keyCode===229||e.defaultPrevented)return
  if(e.key==='Enter'&&e.repeat){e.preventDefault();return}
  if(question){if(e.key==='Escape'){e.preventDefault();return act({chat:'dismissNotice'})}return}
  if(e.target.name==='chatTitle'){
   if(e.key==='Enter'){e.preventDefault();return saveTitle(e.target.value)}
   if(e.key==='Escape'){e.preventDefault();return act({chat:'cancelTitle'})}
   return
  }
  if(browsing&&e.key==='Escape'){e.preventDefault();return act({chat:'backChat'})}
  if(e.key==='Escape'){
   e.preventDefault();const menu=root.querySelector('.ch-more[open]')
   if(menu){menu.open=false;menu.querySelector('summary').focus();return}
   return act({chat:'min'})
  }
  if(e.key==='Enter'&&e.target.name==='text'&&!e.altKey&&!e.metaKey){
   e.preventDefault()
   const field=e.target
   if(field.disabled||field.readOnly||busy)return
   if(e.ctrlKey||e.shiftKey){
    field.setRangeText('\n',field.selectionStart,field.selectionEnd,'end')
    root.oninput({target:field});return
   }
   return act({chat:steering()?'steer':'send'})
  }
 }
 root.onclick=e=>{
  for(const menu of root.querySelectorAll?.('.ch-more[open]')||[])if(!menu.contains(e.target))menu.open=false
  const target=e.target.closest('[data-chat]'),action=target?.dataset.chat
  if(paused&&(e.target.name==='text'&&!action||action==='draft'))return restoreChat()
  return act(target?.dataset,target)
 }
 function act(data,target){
  if(!data)return
  const {chat,i}=data
  if(question){
   if(chat==='confirmNotice'||chat==='dismissNotice'){answer(chat==='confirmNotice');draw()}
   return
  }
  if(chat==='dismissNotice'){
   if(notice)notice=null
   else{dismissed=session;error=''}
   const slot=root.querySelector('.ch-notices');if(slot)slot.innerHTML=card();else draw()
   return
  }
  if(chat==='refreshChat'&&!busy)return run('list',current())
  if(chat==='saveTitle')return saveTitle(root.querySelector('[name=chatTitle]').value)
  if(chat==='cancelTitle'){editingTitle=false;delete draft.pendingTitle;redrawTitle();return}
  if(chat==='rename'&&canRename&&session&&!busy&&!session.running){editingTitle=true;redrawTitle();return}
  if(editingTitle){inform('请先保存标题或按 Esc 取消');return}
  if(chat==='history'&&!busy&&!session?.running){
   readingTop=root.querySelector('.dk-log')?.scrollTop??0;browsing=true;draw()
   root.querySelector('[data-chat=backChat]')?.focus();return
  }
  if(chat==='backChat'||chat==='chooseChat'){
   const next=chat==='chooseChat'?sessions[i]:null
   browsing=false
   if(next&&next.id!==session?.id)return run('list',{sessionId:next.id})
   draw();const log=root.querySelector('.dk-log');if(log)log.scrollTop=readingTop
   root.querySelector('[data-chat=history]')?.focus();return
  }
  if(['new','quick','min','open'].includes(chat))browsing=false
  if(paused&&['send','steer'].includes(chat))restoreChat()
  if(chat==='min'||chat==='quick'||chat==='open'||chat==='draft'){
   paused=null
   mode=chat==='min'?'mini':chat==='quick'&&hasMessages()?'quick':'focus'
   draw();root.querySelector('textarea')?.focus()
   if(chat==='open'||(chat!=='min'&&(enabled===null||error)))return run('list',current())
   return
  }
  if(busy)return
  if(chat==='info')return inform('可以从词库寻找素材、分析参考图和文档，或一起修改提示词。\n'+policy({enabled,privacy}),'小库 · 模型与隐私')
  if(chat==='like'||chat==='dislike'){
   const m=session?.messages[i];if(m?.role!=='assistant')return
   if(votes.get(m.id)===chat)votes.delete(m.id);else votes.set(m.id,chat)
   const tools=target?.closest?.('.ch-actions')
   if(tools)for(const el of tools.querySelectorAll('[aria-pressed]'))el.setAttribute('aria-pressed',String(votes.get(m.id)===el.dataset.chat))
   else draw()
   return
  }
  if(chat==='idea'){
   if(!offers[i]||draft.text||hasMessages()||mode!=='focus'||draft.edit)return
   draft.text=offers[i].prompt;offers=[]
   const box=root.querySelector('.ch-ideas');if(box)box.replaceChildren()
   const field=root.querySelector('textarea');field.value=draft.text;fitInput(field);field.focus();return
  }
  if(chat==='copy')return ctx.copy(session.messages[i].text,target)
  if(chat==='copyCode'&&typeof codes[i]==='string')return ctx.copy(codes[i],target)
  if(chat==='zoom'){
   hidePeek()
   const url=(data.turn===''?draft:session.messages[data.turn]).images[i]
   if(photo(url))ctx.zoom(url)
   return
  }
  if(chat==='attach')return root.querySelector('input[type=file]')?.click()
  if(chat==='toggleImages'){
   const row=data.turn===''?draft:session.messages[data.turn]
   if(expanded.has(row))expanded.delete(row);else expanded.add(row)
   const log=root.querySelector('.dk-log'),top=log?.scrollTop
   draw()
   if(log)root.querySelector('.dk-log').scrollTop=top
   return
  }
  if(chat==='detach'){draft.images.splice(i,1);draft.imageFiles?.splice(i,1);draw();return}
  if(chat==='detachFile'){draft.files.splice(i,1);draw();return}
  if(chat==='remove'){draft.items.splice(i,1);ctx.changed();draw()}
  if(chat==='stop')return run('stop',current())
  if(chat==='steer'&&steering()){
   if(!draft.steer.trim())return inform('请填写要追加的要求。')
   return run('steer',{...current(),text:draft.steer})
  }
  if(session?.running)return
  if(chat==='deleteSession'&&privacy?.native===true&&session)return run('deleteSession',current())
  if(chat==='new')return run('new')
  const m=session?.messages[i]
  if(['approve','reject','undoApproved'].includes(chat))return decide(m,chat)
  if(chat==='branch'||chat==='edit'||chat==='cancel'){
   if(chat==='branch')draft.parentId=m.id
   if(chat==='edit')draft.edit={messageId:m.id,text:m.text}
   else if(draft.edit)delete draft.edit
   else if(chat==='cancel')delete draft.parentId
   draw();root.querySelector('textarea')?.focus();return
  }
  if(chat==='apply'&&draft.edit){
   if(!draft.edit.text.trim())return inform('请填写新版正文。')
   return run('edit',{...current(),...draft.edit})
  }
  if(chat==='send'&&!draft.edit){
   if(!draft.text.trim())return inform('请告诉小库要做什么。')
   if(mode==='mini')mode=hasMessages()?'quick':'focus'
   if(enabled===null){
    const original=draft
    return run('list').then(()=>{
     if(draft===original&&!error&&!session?.running&&mode!=='mini')return act({chat:'send'})
    })
   }
  }
  if((chat==='send'||chat==='retry')&&enabled===false)return inform('小库模型未启用，素材不会发送。')
  if(!enabled||draft.edit)return
  if(chat==='retry')return run('retry',{...current(),messageId:m.id})
  if(chat==='send'){
   const {text,items,images,files,parentId}=draft
   const native=privacy?.native===true
   if(!filesReady())return
   const docs=files
   const imageFiles=native?draft.imageFiles?.map(({name,data})=>({name,data})):undefined
   if(native&&images.length!==(imageFiles?.length??0))return inform('请重新添加图片原件。')
   return run('send',{...current(),text,ids:items.map(x=>x.id),images,...imageFiles?.length&&{imageFiles},...docs.length&&{files:docs},...parentId&&{parentId}})
  }
 }
 reset()
 return {add,has,reset,collapseChat,chatId:()=>mode!=='mini'?session?.id:undefined,
  resumeChat(sessionId){paused=null;mode='focus';draw();return run('list',{sessionId})},
  privacyInfo:async()=>policy(await ctx.api({op:'chat',action:'privacy'}))}
}
