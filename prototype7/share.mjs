import {escapeHTML as esc} from './model.mjs'

// 只演练当前页面里的授权副本流程，不作为正式权限校验。审核视图只读投稿副本。
const types=['小词','方案','提示词']
const clean=s=>s.trim().replace(/\s+/g,' ')
const signature=x=>JSON.stringify([x.kind,clean(x.text),x.avoid||''])
const snapshot=({kind,title,text,category,note,avoid})=>({kind,title,text,category,note,avoid})
const valid=x=>x?.source==='个人'&&!x.privateRefs&&types[x.kind]&&x.text?.trim()&&x.title?.trim()
const btn=(action,label,id='',primary=false)=>`<button data-share="${action}" data-id="${id}" class="${primary?'pr-main':''}">${label}</button>`
const block=body=>`<div class="sh-body"><p class="sh-error" role="alert"></p>${body}</div>`
const actions=(...buttons)=>`<div class="sh-actions">${buttons.join('')}</div>`
const copy=x=>`<strong>${esc(x.title)}</strong><small>${types[x.kind]}${x.category?' · '+esc(x.category):''}</small><p>${esc(x.text)}</p>${x.note?`<p>说明：${esc(x.note)}</p>`:''}${x.avoid?`<p>避免：${esc(x.avoid)}</p>`:''}`
const waiting=r=>r?.status==='待审核'
const labels={ready:'建议通过',edit:'需要整理',similar:'疑似相似',duplicate:'完全重复'}
// 只做本地文字规则演练，不判断真实语义或质量。
export function precheck(x,rows){
 const pool=rows.filter(y=>y.source==='公共'&&y.kind===x.kind)
 const same=pool.find(y=>signature(x)===signature(y))
 if(same)return {type:'duplicate',reason:'正文和避免项与公共内容一致，不再发布。',reference:same}
 const near=pool.find(y=>y.title===x.title||(Math.min(y.title.length,x.title.length)>1&&(y.title.includes(x.title)||x.title.includes(y.title))))
 if(near)return {type:'similar',reason:'名称相近，正文或避免项不同，请对照。',reference:near}
 const text=x.kind===0?clean(x.text).replace(/^(?:非常)+(?:漂亮|好看|美丽)的/u,'').trim():x.text
 if(text&&text!==x.text)return {type:'edit',reason:'建议精简主观修饰或多余空白。',suggestion:{...x,text}}
 return {type:'ready',reason:'未发现同文或近名内容，请人工确认。'}
}

export function createSharing({menu,showMenu,toast,context,changed}){
 const posts=[]
 const recent=new Map()
 let serial=0,shown=[]
 let draft=null
 const canReview=()=>{const {user,lib}=context();return lib===0?user===0:lib===1&&user===2}
 const records=()=>posts.filter(x=>x.lib===context().lib)
 const mineOnly=()=>records().filter(x=>x.user===context().user).reverse()
 const pending=()=>canReview()?records().filter(waiting).length:0
 const latest=x=>mineOnly().find(r=>r.origin===x.id)
 const publicRows=()=>context().rows.filter(x=>x.source==='公共')
 const duplicate=x=>publicRows().find(y=>signature(x)===signature(y))
 const sameContext=()=>draft&&draft.user===context().user&&draft.lib===context().lib
 function warn(text){
  const hint=menu.querySelector('.sh-error')
  if(hint){hint.textContent=text;menu.scrollTop=0}
  else toast(text)
 }
 function sync(){
  const {rows}=context()
  draft=null
  shown=[]
  const live=new Set(records().filter(r=>r.status==='已共享').map(r=>'published-'+r.publicId))
  for(let i=rows.length-1;i>=0;i--){
   if(rows[i].source==='公共'&&/^published-\d+$/.test(rows[i].id)&&!live.has(rows[i].id))rows.splice(i,1)
  }
  for(const r of records()){
   if(r.status!=='已共享')continue
   const id='published-'+(r.publicId??r.id)
   if(!rows.some(x=>x.id===id))rows.unshift({...r.published??r.copy,id,source:'公共',star:false})
  }
 }
 function label(x){
  if(x.source!=='个人')return ''
  if(x.privateRefs)return '含私人引用'
  const r=latest(x)
  if(waiting(r))return '待审核'
  if(duplicate(x)||(r?.status==='已共享'&&r.original===signature(x)))return '已共享'
  if(r?.status==='未通过'&&r.original===signature(x))return '未通过'
  return '申请共享'
 }
 function eligible(x){
  return valid(x)&&label(x)!=='已共享'&&!mineOnly().some(r=>waiting(r)&&(r.origin===x.id||signature(r.copy)===signature(x)))
 }
 const start=rows=>{
  const {user,lib}=context()
  draft={user,lib,entries:rows.map(x=>({origin:x.id,copy:snapshot(x),original:signature(x)}))}
 }
 const explain='仅提交下方文字副本。审核通过后本库成员可用，私人原件、图片和附件不会随之公开。'
 function preview(){
  draft.confirming=true
  showMenu('确认申请共享',block(`<p>${explain}</p>${draft.entries.map(x=>`<section>${copy(x.copy)}</section>`).join('')}${actions(btn('cancel','取消'),btn('send',`提交审核（${draft.entries.length}）`,'',true))}`))
 }
 function submit(x){
  if(!context().rows.includes(x)||x.source!=='个人')return toast('请选择自己的素材')
  if(x.privateRefs)return toast('含私人引用，请先整理成独立的公开文字')
  if(!eligible(x)||label(x)==='未通过'){
   if(!latest(x))return toast(duplicate(x)?'公共库中已有同样内容':'相同内容正在审核')
   return mine()
  }
  start([x]);preview()
 }
 function batch(){
  const candidates=context().rows.filter(x=>eligible(x)&&label(x)!=='未通过')
  start(candidates)
  const list=candidates.map((x,i)=>`<label><input type="checkbox" value="${i}"><span>${esc(x.title)}<small>${types[x.kind]} · ${esc(x.text.slice(0,60))}</small></span></label>`).join('')
  showMenu('批量申请共享',block(`<p>仅列出可提交的私人素材，不限推荐内容。</p>${list||'没有可提交的素材。'}${actions(btn('cancel','取消'),list?btn('preview','核对所选','',true):'')}`))
 }
 function mine(){
  draft=null
  const list=mineOnly().map(r=>{
   const retry=r.status==='未通过'&&latest({id:r.origin})===r&&context().rows.some(x=>x.id===r.origin&&eligible(x))
   return `<section><small>第 ${r.id} 份 · ${r.status}</small>${copy(r.copy)}${r.reason?`<p>退回原因：${esc(r.reason)}</p>`:''}${waiting(r)?btn('withdraw','撤回申请',r.id):retry?btn('retry','修改后重提',r.id):''}</section>`
  }).join('')
  showMenu('我的提交',block(btn('batch','批量申请共享')+(list||'<p>暂无提交。你也可以在私人素材详情中申请共享。</p>')))
 }
 function examples(){
  const base=publicRows().find(x=>x.kind===0)
  if(!base||records().some(r=>r.example))return
  const term=(title,text)=>({kind:0,title,text,category:'材质'})
  const silver=term('雾面银箔','银箔表面细密的哑光纹理')
  const samples=[silver,silver,term('水波玻璃','玻璃表面起伏的波纹'),term('珠母光泽','非常非常漂亮的贝壳内壁虹彩'),
   {...snapshot(base),title:base.title+'变体',text:'浅色背景下的柔和反光'},snapshot(base)]
  samples.forEach((copy,i)=>enqueue({copy,example:true,origin:`sample-${i}`,original:signature(copy)},1+i%2,context().lib))
  changed();review()
 }
 function groups(){
  const map=new Map(),pool=publicRows()
  for(const r of records().filter(waiting)){
   // 标题、说明等不同的副本须分开核对，即使正文相同。
   const key=JSON.stringify(snapshot(r.copy))
   if(!map.has(key)){
    r.report=precheck(r.copy,pool)
    map.set(key,{id:r.id,entries:[],...r.report})
   }
   map.get(key).entries.push(r)
  }
  return [...map.values()].map(g=>({...g,later:g.entries.some(r=>r.later)})).sort((a,b)=>Number(a.later)-Number(b.later))
 }
 const selectable=g=>g.type==='ready'&&!g.later
 function card(g){
  const {entries,id,type,reason,reference,suggestion,later}=g
  const multiple=entries.length>1
  const heading=`${labels[type]}${multiple?` · ${entries.length} 份相同投稿`:''}${later?' · 已暂缓':''}`
  const who=entries.map(r=>`${r.example?'示例 ':''}${esc(context().accounts[r.user])} #${r.id}`).join('、')
  const compare=reference?`<details open><summary>公共库已有内容</summary>${copy(reference)}</details>`:
   suggestion?`<details open><summary>整理建议 · 只改公开副本</summary>${copy(suggestion)}</details>`:''
  return `<section>${selectable(g)?`<label><input type="checkbox" name="ready" value="${id}">${heading}</label>`:heading}
   <small>${who}</small>${copy(entries[0].copy)}<small>${reason}</small>${compare}
   ${actions(btn('defer',later?'恢复':'暂缓',id),btn('return',multiple?'整组退回':'退回',id),
    type==='duplicate'?'':btn(multiple?'group':'approve',suggestion?'按原文通过':multiple?'合并通过':'通过',id,!suggestion),
    suggestion?btn('edited','采用建议并通过',id,true):'')}</section>`
 }
 function review(filter='all'){
  draft=null
  if(!canReview())return toast('当前账号没有本库审核权')
  const all=groups(),count=pending(),visible=all.filter(g=>filter==='all'||filter===g.type)
  const tabs=Object.entries(labels).map(([key,label])=>`<button data-share="filter" data-id="${key}" aria-pressed="${filter===key}">${label}<b>${all.filter(g=>g.type===key).length}</b></button>`).join('')
  const summary=count?`<div><strong>AI 预审完成（模拟）</strong><small>${count}/${count} 份已检查，合为 ${all.length} 组 · 按组筛选</small><progress value="${count}" max="${count}" aria-label="预审进度"></progress></div>
   <div class="sh-tabs">${tabs}</div>${filter==='all'?'':btn('review','查看全部')}`:''
  const demo=records().some(r=>r.example)?'':btn('examples','加载 6 份演练投稿')
  shown=visible.filter(selectable)
  const batchBar=shown.length?`<div class="sh-actions"><small role="status" data-picked></small>${btn('select','全选建议通过')}<button class="pr-main" data-share="publish" disabled>通过并发布 0 条</button></div>`:''
  const notices=[...recent.values()].reverse().filter(available).map(b=>`<div class="sh-undo" role="status" data-batch="${b.id}">已发布 ${b.groups.length} 条公共素材${btn('undo','撤销',b.id)}</div>`).join('')
  showMenu(`共享审核（${count}）`,block(notices+summary+(visible.map(card).join('')||'<p>暂无符合条件的申请。</p>')+demo+batchBar))
 }
 function available(b){
  return b.user===context().user&&b.lib===context().lib&&Date.now()<b.until&&canReview()
 }
 function publish(selection,edited){
  const {user,lib}=context(),id=++serial
  for(const g of selection){
   const published=edited??g.entries[0].copy
   for(const r of g.entries)Object.assign(r,{status:'已共享',publicId:g.id,published})
  }
  recent.set(id,{id,user,lib,groups:selection,until:Date.now()+8000})
  setTimeout(()=>{
   recent.delete(id);menu.querySelector(`[data-batch="${id}"]`)?.remove?.()
  },8000)?.unref?.()
  sync();changed();review()
 }
 function undo(id){
  const batch=recent.get(id)
  if(!batch||!available(batch))return warn('撤销已过期或无权操作')
  if(batch.groups.some(g=>g.entries.some(r=>r.status!=='已共享'||r.publicId!==g.id)))return warn('发布记录已变化，未撤销')
  for(const g of batch.groups)for(const r of g.entries){
   r.status='待审核';delete r.publicId;delete r.published
  }
  recent.delete(id);sync();changed();review()
 }
 const selected=()=>[...menu.querySelectorAll('input[name=ready]:checked')].map(el=>Number(el.value))
 function updateSelection(){
  const ids=selected(),button=menu.querySelector('[data-share="publish"]')
  button.disabled=!ids.length
  button.textContent=`通过并发布 ${ids.length} 条`
  menu.querySelector('[data-share="select"]').textContent=ids.length===shown.length?'取消全选':'全选建议通过'
  const total=shown.filter(g=>ids.includes(g.id)).reduce((sum,g)=>sum+g.entries.length,0)
  menu.querySelector('[data-picked]').textContent=ids.length?`已选 ${ids.length} 组，共 ${total} 份投稿`:''
 }
 menu.addEventListener('change',e=>{if(e.target.name==='ready')updateSelection()})
 function batchApproval(){
  const ids=selected()
  if(!ids.length)return warn('请先勾选建议通过的投稿')
  const available=groups().filter(selectable),seen=new Set(),selection=[]
  for(const id of ids){
   const group=available.find(g=>g.id===id)
   const original=shown.find(g=>g.id===id)
   if(!group||!original||original.entries.length!==group.entries.length||group.entries.some((r,i)=>r!==original.entries[i]))return warn('预审结果已变化，请返回重新选择')
   const key=signature(group.entries[0].copy)
   if(seen.has(key))return warn('所选正文有重复，请对照后只选一条')
   seen.add(key);selection.push(group)
  }
  publish(selection)
 }
 function send(){
  if(!sameContext()||!draft.confirming)return
  const {entries,user,lib}=draft
  const seen=new Set()
  for(const entry of entries){
   const source=context().rows.find(x=>x.id===entry.origin)
   if(!source||!eligible(source)||signature(source)!==entry.original)return warn('原件已变动，请重新申请')
   const key=signature(entry.copy)
   if(duplicate(entry.copy)||seen.has(key)||mineOnly().some(r=>waiting(r)&&signature(r.copy)===key))return warn('有重复内容，请重新选择')
   seen.add(key)
  }
  for(const entry of entries)enqueue(entry,user,lib)
  draft=null;menu.close();changed();toast(`已提交 ${entries.length} 份申请`)
 }
 function enqueue(entry,user,lib){
  posts.push({...entry,user,lib,id:posts.length+1,status:'待审核',report:precheck(entry.copy,publicRows())})
 }
 menu.addEventListener('close',()=>{if(!menu.open)draft=null})
 menu.addEventListener('click',event=>{
  const target=event.target.closest('[data-share]');if(!target)return
  const {share,id}=target.dataset
  if(share==='cancel'){draft=null;menu.close();return}
  if(share==='batch')return batch()
  if(share==='mine')return mine()
  if(share==='review')return review()
  if(share==='send')return send()
  if(share==='preview'&&sameContext()){
   const checked=[...menu.querySelectorAll('.sh-body input:checked')].map(el=>draft.entries[Number(el.value)]).filter(Boolean)
   if(!checked.length)return warn('请先勾选要申请的素材')
   draft.entries=checked;return preview()
  }
  if(canReview()){
   if(share==='examples')return examples()
   if(share==='filter'&&Object.hasOwn(labels,id))return review(id)
   if(share==='select'){
    const boxes=[...menu.querySelectorAll('input[name=ready]')],on=boxes.some(el=>!el.checked)
    for(const box of boxes)box.checked=on
    return updateSelection()
   }
   if(share==='publish')return batchApproval()
   if(share==='undo')return undo(Number(id))
  }
  const r=records().find(x=>x.id===Number(id));if(!r)return
  if(share==='withdraw'&&waiting(r)&&r.user===context().user){
   r.status='已撤回';changed();return mine()
  }
  if(['retry','revise'].includes(share)&&r.status==='未通过'&&r.user===context().user){
   const source=context().rows.find(x=>x.id===r.origin)
   if(!source||!eligible(source)||latest(source)!==r)return toast('请重新核对原件')
   if(share==='retry')return showMenu('修改后重提',block(`<p>仅修改投稿副本，不改变私人原件。</p><label>正文<textarea rows="6">${esc(r.copy.text)}</textarea></label>${actions(btn('mine','取消'),btn('revise','核对修改',r.id,true))}`))
   const text=menu.querySelector('textarea').value.trim()
   if(!text||text===r.copy.text)return warn('请先修改投稿正文')
   start([source]);draft.entries[0].copy={...r.copy,text};return preview()
  }
  if(!canReview()||!waiting(r))return
  const group=groups().find(g=>g.id===r.id);if(!group)return
  if(share==='return')return showMenu(`退回 ${group.entries.length} 份申请`,block(`<section>${copy(r.copy)}</section><label>退回原因<textarea rows="3" maxlength="300" required></textarea></label>${actions(btn('review','取消'),btn('reject','确认退回',r.id,true))}`))
  if(share==='reject'){
   const reason=menu.querySelector('textarea').value.trim()
   if(!reason)return warn('请填写退回原因')
   for(const entry of group.entries)Object.assign(entry,{status:'未通过',reason})
  }else if(['approve','group','edited'].includes(share)){
   const value=share==='edited'?group.suggestion:r.copy
   if(!value||duplicate(value))return warn('公共库已有相同内容，未重复发布')
   return publish([share==='approve'?{id:r.id,entries:[r]}:group],value)
  }else if(share==='defer')for(const entry of group.entries)entry.later=!group.later
  else return
  changed();review()
 })
 return {sync,canReview,pending,label,submit,batch,mine,review}
}
