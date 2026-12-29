import {escapeHTML as esc} from './model.mjs'

const types={term:'小词',plan:'方案',prompt:'提示词'}
const labels={ready:'可通过',edit:'待修改',similar:'疑似重复'}
const verbs={collected:'已收录',approve:'按原文通过',edited:'采用建议',reject:'退回',defer:'暂缓',resume:'恢复',undo:'撤销发布',undoPublish:'撤销发布',withdraw:'撤回'}
const btn=(action,label,id='',primary=false)=>`<button data-share="${action}" data-id="${esc(id)}" class="${primary?'pr-main':''}">${label}</button>`
const actions=(...buttons)=>`<div class="sh-actions">${buttons.join('')}</div>`
const ref=({id,version})=>({id,version})
import {signature as key} from './share-key.mjs'
function receipt({submitted,collected,skipped}={}){
 if(!submitted&&collected&&!skipped)return '公共词库已收录'
 if(!collected&&!skipped)return '已提交，等待审核'
 return [submitted?`已提交 ${submitted} 条`:'',collected?`${collected} 条公共词库已收录`:'',skipped?`${skipped} 条重复申请已跳过`:''].filter(Boolean).join('，')
}
const linked=x=>x.refs?.length||x.snapshots?.length
const count=items=>items.reduce((n,g)=>n+g.count,0)
const when=at=>new Date(at).toLocaleString('zh-CN')
function copy(x,heading=''){
 const details=[['用途',x.usage],['风格',x.styleText],['避免',x.avoid]].filter(([,v])=>v).map(([k,v])=>`<p>${k}：${esc(v)}</p>`).join('')
 return `${heading||`<strong>${esc(x.title)}</strong>`}<small>${types[x.kind]}${x.browseCategory?' · '+esc(x.browseCategory):''}</small><p>${esc(x.text)}</p>${details}`
}

// 只展示服务已授权的副本。菜单绑定本次同步的快照，绝不用刷新后的版本替换已选版本。
export function createSharing7(ctx){
 const {menu,showMenu,toast,context,rows,api,epoch}=ctx
 let snapshot,revision=0,page,draft,busy,view
 let status='全部'
 const recent=new Map()
 const current=()=>snapshot?.epoch===epoch()?snapshot:null
 const canReview=()=>!!current()?.report&&!!context().access?.reviewer
 const owner=()=>canReview()&&snapshot.report.owner&&context().access.owner
 const pending=()=>canReview()?count(snapshot.report.items):0
 const valid=()=>current()&&page===snapshot&&menu.open
 const openView=()=>menu.open&&page&&menu.querySelector('.sh7')?view:null
 function clearReview(){
  if(['review','moderation'].includes(openView()))menu.close()
  recent.clear()
  if(snapshot)snapshot.report=null
 }
 const filtered=report=>report&&{...report,items:report.items.filter(g=>Object.hasOwn(labels,g.category))}
 function reset(at){
  if(snapshot?.epoch!==at){
   if(page?.epoch!==at&&openView())menu.close()
   snapshot=page=draft=null;status='全部';recent.clear()
  }
 }
 async function sync(){
  const at=epoch(),token=++revision
  reset(at)
  if(!context().access?.reviewer&&snapshot?.report)clearReview()
  try{
   const [mine,report]=await Promise.all([api({op:'submissions'}),context().access?.reviewer?api({op:'report'}):null])
   if(at!==epoch()||token!==revision)return false
   snapshot={epoch:at,posts:mine.items,report:filtered(report)}
   return true
  }catch(e){
   if(at!==epoch()||token!==revision)return false
   snapshot=null;toast('共享状态未更新：'+e.message)
   return false
  }
 }
 // 后台更新只重画列表；确认、退回和规则编辑保持原快照，稍后再查。
 async function syncChanges({mine:posts,review:queue,access}={},stillCurrent=()=>true){
  if(!stillCurrent())return false
  const at=epoch(),rights=context().access
  reset(at)
  if(!rights?.reviewer||snapshot?.report?.owner&&!rights.owner){
   if(snapshot?.report||access){++revision;clearReview()}
  }
  const readPosts=posts||!snapshot,readReport=rights?.reviewer&&(access||queue||!snapshot?.report)
  if(!readPosts&&!readReport)return true
  const editing=()=>busy===at||['moderation','personal'].includes(openView())
  if(editing())return false
  const token=++revision
  const [own,report]=await Promise.all([readPosts?api({op:'submissions'}):null,readReport?api({op:'report'}):null])
  if(at!==epoch()||token!==revision||!stillCurrent()||editing()||report&&!context().access?.reviewer)return false
  const shown=openView(),scroll=menu.scrollTop
  const redraw=shown==='mine'&&own||shown==='review'&&report
  const selected=new Map(),expanded=new Set()
  if(redraw){
   if(shown==='review'){
    const ids=chosen('ready')
    for(const g of page.report.items)if(ids.has(g.id))selected.set(g.id,g.version)
   }
   for(const el of menu.querySelectorAll('details[open]'))expanded.add(el.dataset.fold)
  }
  snapshot={epoch:at,posts:own?own.items:snapshot.posts,report:report?filtered(report):snapshot?.report}
  if(redraw){
   if(shown==='mine')mine(status)
   else{
    position=scroll;review(true)
    const retained=new Set(visible().filter(g=>selected.has(g.id)&&selected.get(g.id)===g.version).map(g=>g.id))
    for(const el of menu.querySelectorAll('input[name=ready]'))el.checked=retained.has(el.value)
    if(retained.size)updateSelection()
   }
   for(const el of menu.querySelectorAll('details[data-fold]'))if(expanded.has(el.dataset.fold))el.open=true
   menu.scrollTop=scroll
  }else if(shown)page=snapshot
  return true
 }
 function warn(text){
  const hint=menu.querySelector('.sh-error')
  if(menu.open&&hint){hint.textContent=text;menu.scrollTop=0}else toast(text)
 }
 function show(title,body,mode='moderation'){
  view=mode
  page=snapshot
  showMenu(title,`<div class="sh-body sh7"><p class="sh-error" role="alert"></p>${body}</div>`)
  menu.scrollTop=0
 }
 async function change(request,after){
  const at=epoch(),original=page
  if(busy===at)return
  busy=at
  try{
   const result=await api(request)
   if(at!==epoch())return
   try{await ctx.refresh()}catch(e){
    if(at===epoch()){page=null;warn('操作已保存，请刷新页面核对：'+e.message)}
    return
   }
   if(at!==epoch()||original!==page||!menu.open)return
   if(!current())return warn('操作已保存，暂时无法刷新共享内容。请刷新页面核对。')
   await after(result)
  }finally{if(busy===at)busy=undefined}
 }
 const latest=x=>current()?.posts.find(p=>p.source===x.id)
 function label(row){
  const x=row.raw
  if(x?.scope!=='mine')return ''
  if(linked(x))return '含私人引用'
  const p=latest(x)
  if(p?.status==='待审核')return p.status
  if(rows().some(y=>y.raw.scope==='public'&&key(y.raw)===key(x)))return '已收录'
  if(p&&(p.sourceVersion??p.version)===x.version&&['未通过','已共享','已收录'].includes(p.status))return p.status
  return '申请共享'
 }
 const eligible=row=>!!current()&&label(row)==='申请共享'&&!snapshot.posts.some(p=>p.status==='待审核'&&key(p)===key(row.raw))
 function preview(op,items,previous){
  draft={op,items,previous}
  show('确认申请共享',`<p>审核通过后，成员可使用以下文字副本。原件不变，图片和附件不共享。</p>${items.map(x=>`<section>${copy(x)}</section>`).join('')}${actions(btn(previous?'back':'cancel','取消'),btn('send',`提交申请（${items.length}）`,'',true))}`,'personal')
 }
 function submit(row){
  if(!current()||!rows().includes(row)||row.raw.scope!=='mine')return toast('请重新选择自己的素材')
  if(linked(row.raw))return toast('含私人引用，请先另存为独立文字')
  if(label(row)==='已收录')return toast('公共词库已收录')
  if(!eligible(row))return latest(row.raw)?mine():toast('已有相同内容或正在审核')
  preview('share',[row.raw])
 }
 function batch(previous){
  if(!current())return toast('请刷新后重试')
  draft=previous??{items:rows().filter(eligible).map(r=>r.raw),ids:new Set(),query:'',kind:''}
  const {items,ids,query,kind}=draft
  const list=items.map(x=>`<label class="sh-choice"><input type="checkbox" name="candidate" value="${esc(x.id)}"${ids.has(x.id)?' checked':''}><span>${esc(x.title)}</span><small>${types[x.kind]}</small></label>`).join('')
  const search=`<div class="sh-find"><input type="search" placeholder="搜索我的素材" aria-label="搜索我的素材" value="${esc(query)}"><select aria-label="素材类型"><option value="">全部</option>${Object.entries(types).map(([k,v])=>`<option value="${k}"${k===kind?' selected':''}>${v}</option>`).join('')}</select></div>`
  show('选择素材',(list?search+`<div>${list}<p data-empty hidden>没有匹配的素材</p></div>`:'<p>暂无可申请的素材。</p>')+actions(btn('mine','取消'),list?btn('preview','申请共享','',true):''),'personal')
  if(list)updateChoices()
 }
 function updateChoices(){
  const fields=menu.querySelectorAll('.sh-choice')
  let matches=0
  fields.forEach((el,i)=>{
   const x=draft.items[i]
   el.hidden=!!draft.kind&&x.kind!==draft.kind||!`${x.title} ${x.text}`.toLowerCase().includes(draft.query.trim().toLowerCase())
   if(!el.hidden)matches++
  })
  const empty=menu.querySelector('[data-empty]'),button=menu.querySelector('[data-share="preview"]')
  if(empty)empty.hidden=matches>0
  if(button){button.disabled=!draft.ids.size;button.textContent=`申请共享（${draft.ids.size}）`}
 }
 menu.addEventListener('input',({target})=>{
  if(!valid()||!draft?.ids)return
  if(target.type==='search')draft.query=target.value
  else if(target.tagName==='SELECT')draft.kind=target.value
  else if(target.name==='candidate')draft.ids=chosen('candidate')
  else return
  updateChoices()
 })
 function mine(next='全部'){
  if(!current())return toast('请刷新后重试')
  draft=null;status=next
  const text=p=>p.status==='已共享'?'已通过':p.status
  const tabs=['全部','待审核','已通过','已收录','未通过','已撤回'].filter(s=>s==='全部'||snapshot.posts.some(p=>text(p)===s)||s===status)
  const filters=tabs.length>1?`<div class="sh-status">${tabs.map(s=>`<button data-share="status" data-id="${s}" aria-pressed="${s===status}">${s}</button>`).join('')}</div>`:''
  const list=snapshot.posts.filter(p=>status==='全部'||text(p)===status).map(p=>{
   const retry=p.status==='未通过'&&latest({id:p.source})===p&&rows().some(r=>r.id===p.source&&r.raw.version===(p.sourceVersion??p.version))
   return `<div class="sh-post"><details data-fold="${esc(p.id)}"><summary><span>${esc(p.title)}</span><small>${esc(text(p))}</small></summary>${copy(p)}</details><div><small>${types[p.kind]}</small>${p.status==='待审核'?btn('withdraw','撤回',p.id):retry?btn('retry','修改后重提',p.id):''}</div>${p.reason?`<p>原因：${esc(p.reason)}</p>`:''}</div>`
  }).join('')
  show('我的共享',`<div class="sh7-tools">${btn('batch','＋ 添加共享')}</div>${filters}<div>${list||'<p>暂无记录。</p>'}</div>`,'mine')
 }
 const chosen=name=>new Set([...menu.querySelectorAll(`input[name=${name}]:checked`)].map(el=>el.value))
 function personal(action,id){
  if(action==='batch')return batch()
  if(action==='mine')return mine(status)
  if(action==='status')return mine(id)
  if(action==='back')return draft.op==='retry'?revise(draft.items[0]):batch(draft.previous)
  if(action==='preview'){
   const ids=chosen('candidate'),items=draft.items.filter(x=>ids.has(x.id))
   if(!items.length)return warn('请先勾选素材')
   if(items.length>100)return warn('一次最多申请 100 条')
   draft.ids=ids
   return preview('share',items,draft)
  }
  if(action==='send'&&draft?.op){
   const {op,items}=draft,[x]=items
   const request=op==='retry'?{op,...ref(x),title:x.title,text:x.text}:{op,items:items.map(ref)}
   const fromList=!!draft.previous
   return change(request,result=>{draft=null;if(fromList)mine();else menu.close();toast(receipt(result))})
  }
  const p=snapshot.posts.find(x=>x.id===id)
  if(!p)return
  if(action==='withdraw'&&p.status==='待审核')return change({op:'withdraw',...ref(p)},()=>mine(status))
  if(p.status!=='未通过')return
  if(action==='retry')return revise(p)
  if(action==='revise'){
   const text=menu.querySelector('textarea').value
   if(!text.trim()||text.trim()===p.text.trim())return warn('请先修改投稿正文')
   return preview('retry',[{...p,text}],true)
  }
 }
 function revise(p){
  draft=null
  show('修改后重提',`<p>只改共享副本，不改变私人原件。</p><strong>${esc(p.title)}</strong><label>正文<textarea rows="6" maxlength="20000">${esc(p.text)}</textarea></label>${actions(btn('mine','取消'),btn('revise','核对修改',p.id,true))}`,'personal')
 }
 let category='ready',position=0
 const selectable=g=>!g.deferred&&g.category==='ready'
 const inCategory=k=>snapshot.report.items.filter(g=>g.category===k)
 const visible=()=>inCategory(category).sort((a,b)=>Number(a.deferred)-Number(b.deferred))
 const batchLabel=()=>'批量通过'
 function card(g){
  const {id,category,reason,reference,suggestion,deferred}=g
  const grouped=g.count>1
  const select=selectable(g)?`<label><input type="checkbox" name="ready" value="${esc(id)}" aria-label="选择${esc(g.title)}"><strong>${esc(g.title)}</strong></label>`:''
  const warning=category==='ready'?'':`<small>${esc(reason||labels[category])}</small>`
  const comparison=reference?`<details data-fold="${esc(id)}"><summary>查看对比：${esc(reference.title)}</summary>${copy(reference)}</details>`:''
  const edit=suggestion?`<div class="sh-suggest"><small>修改建议</small><p>${esc(suggestion)}</p></div>`:''
  const publish=deferred?'':btn('approve','通过',id,!edit)+(edit?btn('edited','采用并通过',id,true):'')
  return `<section>${copy(g,select)}${grouped?`<small>${g.count} 份申请</small>`:''}
   ${warning}${comparison}${edit}${deferred?'<small>此前已暂缓，恢复后可继续审核。</small>':''}
   ${actions(btn('return','不通过',id),deferred?btn('defer','恢复',id):publish)}</section>`
 }
 function review(keep=false){
  if(!canReview())return toast('当前账号没有本库审核权')
  draft=null
  const keys=Object.keys(labels)
  if(!keep){category='ready';position=0}
  if(!inCategory(category).length){
   const i=keys.indexOf(category)
   category=[...keys.slice(i+1),...keys.slice(0,i)].find(k=>inCategory(k).length)||'ready';position=0
  }
  const {history,examples,rule}=snapshot.report,list=visible()
  const tabs=`<div class="sh-cats">${keys.map(k=>{const n=count(inCategory(k));return `<button data-share="category" data-id="${k}" aria-pressed="${category===k}" ${n?'':'disabled'}>${labels[k]} ${n}</button>`}).join('')}</div>`
  const multi=list.some(selectable)
  const bar=multi?`<div class="sh-actions" data-bulk hidden><small role="status" data-picked></small><button class="pr-main" data-share="publish" disabled>${batchLabel()}</button></div>`:''
  const notices=[...recent.values()].reverse().filter(b=>b.until>Date.now()).map(b=>`<div class="sh-undo" role="status" data-batch="${esc(b.batch)}">已发布 ${b.n} 条公共素材${btn('undo','撤销',b.batch)}</div>`).join('')
  const log=`<details data-fold="history"><summary>审核记录（${history.length}）</summary>${history.map(r=>`<small>${when(r.at)} · ${verbs[r.action]??'更新'}</small>${esc(r.title)}${r.reason?`<p>退回原因：${esc(r.reason)}</p>`:''}`).join('')||'暂无审核记录'}</details>`
  const tools=`<button class="sh-more" aria-label="更多审核操作" data-share="tools">⋯</button>`
  const rules=rule?`<details data-fold="rule"><summary>本库公共规则</summary><p>${esc(rule)}</p></details>`:''
  show(`共享审核（${pending()}）${tools}`,tabs+notices+rules+(multi?btn('select','全选'):'')+(list.map(card).join('')||'<p>暂无待审核的申请。</p>')+log+(ctx.live||examples?'':btn('examples','加载 6 份演练投稿'))+bar,'review')
  menu.scrollTop=position
 }
 function selection(){
  const ids=chosen('ready'),groups=visible().filter(g=>selectable(g)&&ids.has(g.id))
  return groups.length===ids.size?groups:[]
 }
 function updateSelection(){
  if(!valid()||!canReview())return
  const groups=selection(),button=menu.querySelector('[data-share="publish"]')
  if(!button)return
  button.disabled=!groups.length;button.textContent=batchLabel()
  menu.querySelector('[data-bulk]').hidden=!groups.length
  menu.querySelector('[data-share="select"]').textContent=groups.length===visible().filter(selectable).length?'取消全选':'全选'
  menu.querySelector('[data-picked]').textContent=groups.length?`已选 ${groups.length} 条`+(count(groups)>groups.length?` · ${count(groups)} 份申请`:''):''
 }
 function decide(groups,action,reason){
  if(!groups.length)return warn('请重新选择要处理的组')
  const decisions=groups.map(g=>({...ref(g),action,...(reason?{reason}:{})}))
  return change({op:'decide',decisions},({batch,until})=>{
   if(batch&&until>Date.now()){
    recent.set(batch,{batch,until,n:groups.length})
    setTimeout(()=>{recent.delete(batch);menu.querySelector(`[data-batch="${batch}"]`)?.remove?.()},until-Date.now())?.unref?.()
   }
    review(true)
  })
 }
 function manage(){
  const {delegated,rule,members=[],delegateId}=snapshot.report
  const grants=ctx.live?members.filter(m=>m.id!==ctx.identities()[0].id&&(!delegateId||delegateId===m.id))
   .map(m=>btn('delegate',(delegateId?'撤销审核权：':'授权审核：')+esc(m.name),m.id)).join('')||'暂无可授权成员，请在成员注册后刷新。':
   `乙目前${delegated?'可以':'不能'}审核本库投稿。${btn('delegate',delegated?'撤销乙的审核权':'授权乙审核')}`
  show('规则与授权',`<p>仅影响本库，不会改变个人偏好。审核结果不会自动改写规则。</p><label>公共规则<textarea rows="5" maxlength="1000">${esc(rule)}</textarea></label>${btn('rule','保存规则')}
   <section>${grants}</section>${btn('review','返回审核')}`)
 }
 async function history(){
  const original=page,{events}=await api({op:'history',scope:'public'})
  if(original!==page||!valid()||!canReview())return
  draft={events}
  const list=events.map(event=>{
   const available=event.changes.filter(c=>!c.undone).length
   const rows=event.changes.map(c=>{
    const title=({create:'已发布',edit:'已修改',delete:'已删除'}[c.action]||'变更')+' · '+esc(c.title)
    if(!owner()||c.undone||available===1)return `<p>${title}${c.undone?'（已撤销）':''}</p>`
    return `<label><input type="checkbox" name="restore-${esc(event.id)}" value="${esc(c.id)}">${title}</label>`
   }).join('')
   const control=owner()&&available?actions(available===1?btn('restoreAll','撤销',event.id):btn('restore','撤销所选',event.id)):''
   return `<section><small>${when(event.at)}${event.actor?' · '+esc(event.actor):''}</small>${rows}${control}</section>`
  }).join('')
  show('公共变更',btn('review','返回审核')+(list||'<p>暂无公共变更</p>'))
 }
 function admin(action,id){
  if(action==='manage')return manage()
  if(action==='rule')return change({op:'rule',text:menu.querySelector('textarea').value},()=>{manage();toast('已更新本库规则')})
  if(action==='delegate'||action==='grant'){
   const {members,delegateId,delegated}=snapshot.report
   const member=ctx.live?members?.find(m=>m.id===id):{name:'乙'}
   if(!member||ctx.live&&delegateId&&delegateId!==id)return warn('请刷新后重新选择成员')
   const enabled=ctx.live?!delegateId:!delegated,name=esc(member.name)
   if(action==='delegate')return show(enabled?`授权${name}审核本库？`:`撤销${name}的审核权？`,`<p>${enabled?`${name}可查看并处理本库投稿，不能查看他人私人原件、修改规则或长期管理公共内容。`:'撤权立即生效，已发布的公共素材不变。'}</p>${actions(btn('manage','取消'),btn('grant',enabled?'确认授权':'确认撤权',id,true))}`)
   return change({op:'delegate',enabled,...ctx.live&&{member:id}},manage)
  }
  if(action==='restore'||action==='restoreAll'){
   const event=draft.events.find(e=>e.id===id);if(!event)return
   const ids=chosen(`restore-${id}`),items=event.changes.filter(c=>!c.undone&&(action==='restoreAll'||ids.has(c.id)))
   if(!items.length)return warn('请选择要撤销的内容')
   draft={undo:{op:'undo',scope:'public',batch:id,ids:items.map(c=>c.id)}}
   return show(`撤销 ${items.length} 项公共变更？`,`<p>将影响本库所有成员，私人原件不受影响。</p>${items.map(c=>`<p>${esc(c.title)}</p>`).join('')}${actions(btn('history','取消'),btn('confirmRestore','确认撤销','',true))}`)
  }
  if(action==='confirmRestore'&&draft?.undo)return change(draft.undo,()=>review())
 }
 async function moderation(action,id){
  if(action==='history')return history()
  if(owner()&&['manage','rule','delegate','grant','restore','restoreAll','confirmRestore'].includes(action))return admin(action,id)
  if(action==='category'&&Object.hasOwn(labels,id)&&inCategory(id).length){category=id;position=0;return review(true)}
  if(['tools','publish','return','approve','edited','defer','undo','examples'].includes(action))position=menu.scrollTop
  if(action==='tools')return show('审核管理',btn('reload','刷新')+(owner()?btn('manage','规则与授权'):'')+btn('history','公共变更')+btn('review','返回审核'))
  if(action==='review')return review(true)
  if(action==='examples'&&!ctx.live)return change({op:'examples'},()=>review(true))
  if(action==='reload'){
   const original=page;await ctx.refresh()
    if(page===original&&menu.open){if(canReview())review(true);else menu.close()}
   return
  }
  if(action==='select'){
   const boxes=[...menu.querySelectorAll('input[name=ready]')],checked=boxes.some(el=>!el.checked)
   for(const el of boxes)el.checked=checked
   return updateSelection()
  }
   if(action==='publish')return decide(selection(),'approve')
  if(action==='undo'){
   if(!(recent.get(id)?.until>Date.now()))return warn('撤销已过期或无权操作')
    return change({op:'undoPublish',batch:id},()=>{recent.delete(id);review(true)})
  }
   if(action==='reject'&&draft?.reject){
   const reason=menu.querySelector('textarea').value.trim()
   if(!reason)return warn('请填写退回原因')
    return decide(draft.reject,'reject',reason)
   }
   const g=visible().find(g=>g.id===id)
   if(!g)return
   if(action==='return'){
    draft={reject:[g]}
    return show(`退回 ${g.count} 份申请`, `<section>${copy(g)}</section><label>退回原因<textarea rows="3" maxlength="300" required></textarea></label>${actions(btn('review','取消'),btn('reject','确认退回','',true))}`)
   }
   if(action==='defer'&&g.deferred)return decide([g],'resume')
   if(!g.deferred&&(action==='approve'||action==='edited'&&g.suggestion))return decide([g],action)
 }
  menu.addEventListener('change',e=>{if(e.target.name==='ready')updateSelection()})
 menu.addEventListener('close',()=>{if(!menu.open)page=draft=null})
 menu.addEventListener('click',async event=>{
  const target=event.target.closest('[data-share]');if(!target)return
  const {share,id}=target.dataset,at=epoch()
  if(share==='cancel')return menu.close()
  if(!valid())return warn('当前内容已变化，请关闭后重新打开')
  if(busy===at)return
  try{
   if(['batch','mine','status','back','preview','send','withdraw','retry','revise'].includes(share))await personal(share,id)
   else if(canReview())await moderation(share,id)
  }catch(e){if(at===epoch())warn(e.message)}
 })
 // 仅在用户选择共享建议后生成文字候选。候选不携带原图、附件或来源记录。
 const issued=new WeakMap()
 const shareIdeas={
  available:()=>!!current()&&rows().some(eligible),
  pick(){
   if(!current())return []
   const seen=new Set(),items=[]
   for(const row of rows()){
    if(!eligible(row))continue
    const x=row.raw,signature=key(x)
    if(seen.has(signature))continue
    seen.add(signature)
    const item={...ref(x),title:x.title,kind:x.kind,text:x.text}
    if(x.kind==='term'&&x.browseCategory)item.browseCategory=x.browseCategory
    if(x.kind==='plan')Object.assign(item,{avoid:x.avoid,usage:x.usage,styleText:x.styleText})
    issued.set(item,epoch());items.push(Object.freeze(item))
    if(items.length===5)break
   }
   return items
  },
  async send(items){
   const at=epoch()
   if(busy===at)throw Error('正在提交，请稍候')
   const validItem=x=>issued.get(x)===at&&rows().some(row=>row.raw.scope==='mine'&&row.raw.id===x.id&&row.raw.version===x.version)
   if(!current()||!items?.length||items.length>5||!items.every(validItem))throw Error('素材或身份已变化，请重新选择')
   busy=at
   try{
    const result=await api({op:'share',items:items.map(ref)})
    for(const x of items)issued.delete(x)
    if(at!==epoch())return
    try{await ctx.refresh()}catch{if(at===epoch()){snapshot=null;toast('请刷新后查看我的共享')}}
    return receipt(result)
   }finally{if(busy===at)busy=undefined}
  }
 }

 return {shareIdeas,sync,syncChanges,canReview,pending,label,eligible,submit,batch,mine,review}
}
