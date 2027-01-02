import {library,results,position,previewText,categorySlots,peekLayout,escapeHTML as esc,collect,fresh,lookup,copyText,copied,planDetail,itemCopyText,termReport,termSource,termEvidence} from './model.mjs'
import {createSharing} from './share.mjs'
import {icon,reference} from './icons.mjs'
import {mountDock} from './dock.mjs'
import {mountReverse} from './reverse.mjs'

const $=id=>document.getElementById(id)
const integrated=document.body?.hasAttribute('data-integrated')===true
const live=integrated&&document.body.dataset?.live!==undefined
const auth=live?await import('./live7.mjs'):null
const names=['小词','方案','提示词'],accounts=['甲','乙','丙'],libs=['我的灵感','摄影手记']
const list=$('list'),scroll=$('scroll'),peek=$('peek'),menu=$('menu'),detail=$('detail'),floating=$('dock')
const spaces=new Map()
let user=0,lib=0,state,kind=0,page=0,current=null,seq=0,notice,openTimer,hover,scrolling=false,idle,visible=[]
let positions=[0,0,0],sorts=['','','']
const pageSize=96,depth=[pageSize,pageSize,pageSize]
function toast(text){
 if(menu.open){
  menu.querySelector('output')?.remove()
  const out=document.createElement('output');out.textContent=text;menu.querySelector('h2').after(out);menu.scrollTop=0;return
 }
 clearTimeout(notice);$('toast').textContent=text;$('toast').hidden=false
 notice=setTimeout(()=>$('toast').hidden=true,2000)
}
function theme(value){
 document.documentElement.dataset.theme=value
 if(parent!==window)parent.postMessage(value,location.origin)
}
function toggle(){theme(document.documentElement.dataset.theme==='dark'?'light':'dark')}
window.addEventListener('message',e=>{if(e.origin===location.origin&&e.source===parent&&e.data==='theme')toggle()})
theme('light')
async function copy(text,button=document.activeElement?.closest?.('button')){
 const space=state
 const ok=await copyText(text)
 if(state!==space)return
 if(ok)return button?.isConnected?copied(button):toast('已复制')
 const dialog=document.createElement('dialog')
 dialog.className='pr-manual-copy'
 dialog.innerHTML='<form method="dialog"><label>正文已选中，请按 Ctrl+C 复制<textarea readonly rows="6"></textarea></label><button>关闭</button></form>'
 document.body.append(dialog);dialog.onclose=()=>dialog.remove()
 const field=dialog.querySelector('textarea');field.value=text;dialog.showModal();field.select()
}
function save(kind,title,text,img){
 if(integrated)return remote.save(kind,title,text,img)
 if(!text?.trim()){toast('请先填写正文');return false}
 const {row,existing}=collect(state.rows,{kind,title,text,img,id:'my'+ ++seq})
 if(existing&&img&&row.img!==img)throw new Error('正文已存在，未替换原图。请修改正文或移除本次配图。')
 if(!existing)record(row,'收录')
 toast(existing?'已在个人词库中，未重复收录':'已收录到个人词库 · '+names[kind])
 render();return true
}
function zoom(src){
 hidePeek();$('zoom').innerHTML=`<img alt="大图预览" src="${esc(src)}"><button aria-label="关闭大图">${icon('close')}</button>`
 $('zoom').showModal()
}
$('zoom').onclick=()=>$('zoom').close()
$('zoom').onclose=()=>$('zoom').replaceChildren()
const ctx={esc,icon,toast,copy,zoom,referenceButton,save:(...args)=>save(2,...args),term:(...args)=>save(0,...args),changed:refreshSelection,add:item=>{if(!dock.add(item)&&dock.has(item.id))toast('这项素材已引用到小库')}}
ctx.lookup=(query,items)=>lookup(state.rows,query,visible,items)
Object.assign(ctx,{menu,showMenu,rows:()=>state.rows,browse:()=>switchPage(0),intake:()=>switchPage(1),inspectItem:x=>{switchPage(0);kind=x.kind;render();inspectItem(x)},
 context:()=>({lib,user,rows:state.rows,accounts,access:remote?.access()}),update(rows,background=false){
  const top=scroll.scrollTop
  state.rows=rows;render()
  if(background){
   scroll.scrollTop=top
   if(current?.source==='个人'||detail.querySelector('textarea, input[name=name]'))return
   if(current&&rows.some(x=>x.id===current.id&&x.version===current.version))return
  }
  if(current){
   const x=rows.find(x=>x.id===current.id)
   if(live&&x&&current.version===x.version&&detail.querySelector('textarea, input[name=name]'))return
   if(x)inspectItem(x);else switchPage(0)
  }
 }})
if(live)ctx.live=await auth.enterLive()
if(integrated)document.body.inert=true
const remote=integrated?await import('./workspace7.mjs').then(m=>{ctx.openMaterial=m.openMaterial;return m.workspace7(ctx)}).catch(err=>{
 if(live&&!err.stale){document.body.replaceChildren();document.body.textContent=err.message+'。请刷新重试。'}
 document.body.inert=false;list.textContent=err.message;throw err
}):null
if(remote){accounts.splice(0,accounts.length,...remote.accounts);libs.splice(0,libs.length,...remote.libs)}
if(live)lib=remote.index
if(live)ctx.chatAccount=remote.user.id
const sharing=remote?(await import('./sharing7.mjs')).createSharing7(ctx):createSharing({menu,showMenu,toast,context:ctx.context,changed(){
 sharing.sync();render();if(current)inspectItem(current)
}})
if(remote)Object.assign(ctx,{syncSharing:sharing.sync,syncChanges:sharing.syncChanges,shareIdeas:sharing.shareIdeas,
 updateSharing(){
  $('account').classList.toggle('pending',sharing.canReview()&&sharing.pending()>0)
  if(menu.open&&!menu.inert&&menu.querySelector('[data-menu="logout"]')){
   const top=menu.scrollTop
   $('account').onclick();menu.scrollTop=top
  }
 }})
const dock=live?{
 ...(await import('./plans7.mjs')).planTools(ctx),
 ...(await import('./chat78.mjs')).mountChat(floating,ctx)
}:mountDock(floating,ctx)
const reverse=live?(await import('./smart7.mjs')).createSmart($('reverse'),ctx,(await import('./bulk7.mjs')).createBatch,
 (await import('./collect74.mjs')).createCollect,(await import('./pics74.mjs')).createPics):
 remote?(await import('./intake7.mjs')).mountIntake($('reverse'),ctx):mountReverse($('reverse'),ctx)
function resize(){
 hidePeek()
 if(floating.dataset.mode==='focus')return
 const top=floating.getBoundingClientRect().top
  document.documentElement.style.setProperty(live?'--chat-space':'--space',`${innerHeight-top+16}px`)
 const active=document.activeElement
 if($('work').contains(active)&&active.getBoundingClientRect().bottom>top)active.scrollIntoView({block:'nearest'})
}
if(typeof ResizeObserver!=='undefined'){new ResizeObserver(resize).observe(floating);window.addEventListener('resize',resize)}
function refreshSelection(){
 for(const button of document.querySelectorAll('[data-reference]')){
  const on=dock.has(button.dataset.id)
  const {glyph,label}=reference(on)
  button.classList.toggle('pr-on',on);button.setAttribute('aria-label',label);button.title=label
  button.innerHTML=icon(glyph)+(button.dataset.reference==='text'?label:'')
 }
}
function action(x,op,glyph,label,cls=''){
  return `<button data-action7="${op}" data-id="${x.id}" class="${cls}" aria-label="${label}">${icon(glyph)}</button>`
}
function referenceButton(x,text=false,attr='data-action7'){
 const on=dock.has(x.id),{glyph,label}=reference(on)
 const cls=!text?'pr-button':attr==='data-action7'?'pr-main':''
 return `<button type="button" ${attr}="add" data-reference="${text?'text':'icon'}" data-id="${esc(x.id)}" class="${cls}${on?' pr-on':''}" aria-label="${label}" title="${label}">${icon(glyph)}${text?label:''}</button>`
}
const add=x=>referenceButton(x)
const star=x=>action(x,'star','star',x.star?'取消收藏':'收藏','pr-button pr-fav'+(x.star?' pr-on':''))
function entry(x){
 const badge=fresh(x)?'<span class="pr-new">新</span>':''
 const attrs=`data-action7="open" data-id="${x.id}" data-peek="text"`
 const title=`<button ${attrs} class="pr-name">${esc(x.title)}</button>`
 const image=x.img?`<button data-action7="open" data-id="${x.id}" data-peek="${x.kind===1?'text':'image'}" class="pr-thumb"><img loading="lazy" src="${esc(x.img)}" alt="${esc(x.title)}"></button>`:''
  if(!x.kind)return `<div class="pr-row">${badge}${title}${star(x)}${add(x)}</div>`
  if(x.kind===1)return `<div class="pr-card">${badge}${image||`<button ${attrs} class="pr-cover">${esc(x.text.slice(0,42))}</button>`}${star(x)}<div class="pr-row pr-caption">${title}${add(x)}</div></div>`
  return `<div class="pr-row pr-prompt">${badge}${image}<div class="pr-text"><button ${attrs} class="pr-name">${esc(x.title)}<span class="pr-summary">${esc(x.text.slice(0,140))}</span></button><div class="pr-actions">${star(x)}<button data-action7="copy" data-id="${x.id}">${icon('copy')}复制</button>${add(x)}</div></div></div>`
}
let expanded=false,categoryKey=''
const categories=$('categories'),category=$('category')
category.hidden=true
function layoutCategories(){
 const width=categories.clientWidth
 if(!width||categories.hidden)return
 const labels=Array.from(category.options,o=>o.value||'全部')
 const key=JSON.stringify([width,labels,category.value,expanded])
 if(categoryKey===key)return
 categoryKey=key
 const active=document.activeElement,focus=categories.contains(active)?active.dataset.cat:null
 categories.innerHTML=labels.map((label,i)=>`<button data-cat="${i}" aria-pressed="${category.selectedIndex===i}">${esc(label)}</button>`).join('')+`<button data-cat="more" aria-expanded="${expanded}">${expanded?'收起 ⌃':'更多 ⌄'}</button>`
 const buttons=[...categories.children],more=buttons.pop()
 const slots=categorySlots(buttons.map(b=>b.offsetWidth),width,more.offsetWidth,category.selectedIndex)
 more.hidden=slots.length===buttons.length
 buttons.forEach((b,i)=>b.hidden=!expanded&&!slots.includes(i))
 if(focus!=null)categories.querySelector(`[data-cat="${focus}"]`)?.focus({preventScroll:true})
}
categories.onclick=e=>{
 const id=e.target.closest('[data-cat]')?.dataset.cat
 if(id==='more'){expanded=!expanded;categories.scrollTop=0;layoutCategories()}
 else if(id!==undefined){category.selectedIndex=Number(id);category.onchange()}
}
new ResizeObserver(layoutCategories).observe(categories)
function render(){
 hidePeek()
 const groups=results(state.rows,{q:$('q').value,stars:$('stars').ariaPressed==='true',category:$('category').value,source:$('source').value})
 $('tabs').innerHTML=groups.map((g,i)=>`<button data-tab="${i}" aria-pressed="${i===kind}">${names[i]} <small>${g.length}</small></button>`).join('')
 const create=$('newMaterial')
 create.title='新建'+names[kind];create.setAttribute('aria-label',create.title)
 categories.hidden=kind!==0;layoutCategories();$('sort').hidden=!kind;$('sort').value=sorts[kind]
  const shown=groups[kind]
  visible=shown
  $('account').classList.toggle('pending',sharing.canReview()&&sharing.pending()>0)
 if(sorts[kind]==='title')shown.sort((a,b)=>a.title.localeCompare(b.title,'zh-CN'))
 if(sorts[kind]==='img')shown.sort((a,b)=>Number(!!b.img)-Number(!!a.img))
 list.className=kind===1?'plans':''
 depth[kind]=Math.max(pageSize,Math.min(depth[kind],shown.length))
 list.innerHTML=shown.slice(0,depth[kind]).map(entry).join('')||`<div class="pr-empty">没有找到匹配的${names[kind]}${groups.map((g,i)=>g.length?`<button data-tab="${i}">查看 ${g.length} 个${names[i]}</button>`:'').join('')}<button id="clear7">清除筛选条件</button></div>`
}
function filter(){positions=[0,0,0];depth.fill(pageSize);render();scroll.scrollTop=0}
function clearFilters(){
 $('q').value=$('source').value=$('category').value='';setStars(false);filter()
}
$('q').oninput=filter;$('source').onchange=filter
$('category').onchange=()=>{depth[kind]=pageSize;render();scroll.scrollTop=0}
$('sort').onchange=()=>{depth[kind]=pageSize;sorts[kind]=$('sort').value;render();scroll.scrollTop=0}
function setStars(on){
 const star=$('stars');star.ariaPressed=String(on);star.title=on?'显示全部':'仅显示收藏'
 star.setAttribute('aria-label',star.title)
}
$('stars').innerHTML=icon('star')
$('stars').onclick=()=>{setStars($('stars').ariaPressed!=='true');filter()}
if(live){
 const create=$('newMaterial');create.hidden=false;create.innerHTML=icon('create')
 create.onclick=()=>{
  hidePeek()
  const top=scroll.scrollTop,tab=kind
  function saved(id,result){
   if(kind===tab&&!page&&!current)scroll.scrollTop=top
   const hidden=kind===tab&&id&&!visible.some(x=>x.id===id)
   ctx.approvalFeedback.show(hidden?'已保存，不在当前筛选范围内':'已保存',{...result,savedId:id})
  }
  if(tab===1)return dock.edit({},undefined,saved)
  ctx.openMaterial(ctx,tab,category.value,saved)
 }
}
$('search').insertAdjacentHTML('afterbegin',icon('search'))
let sourceReturn
function switchPage(n){
 if(sourceReturn){kind=0;sourceReturn=null;render()}
 hidePeek();page=n;current=null;detail.hidden=true;detail.replaceChildren()
 $('library').hidden=!!n;$('reverse').hidden=!n
 $('browse').ariaPressed=String(!n);$('infer').ariaPressed=String(!!n)
 if(!n)scroll.scrollTop=positions[kind]
}
$('browse').onclick=()=>{if(page||current)switchPage(0)}
$('infer').onclick=()=>{if(!page&&!current)positions[kind]=scroll.scrollTop;switchPage(1)}
function termInfo(x){
 const raw=x.raw,mine=raw.scope==='mine',source=termSource(x,state.rows)
 const changed=source&&raw.sourcePromptVersion&&source.version!==raw.sourcePromptVersion
 const status={'machine-only':'机器校验','approved':'已审核','needs_review':'待复核'}[raw.termStatus]
 const origin=mine&&(raw.hasQuote||source||raw.sourceTitle)?`<details class="pr-term-source"><summary>来源与依据</summary>
  ${source?`<small>来源提示词${changed?'（版本已变化）':''}</small><button data-action7="termSource">${esc(source.title)} ${icon('forward')}</button>`:raw.sourceTitle?`<small>原来源已不可用：${esc(raw.sourceTitle)}</small>`:''}
  ${raw.hasQuote?'<p data-evidence>正在读取依据…</p>':''}</details>`:''
 const meta=[['所属范围',x.source+'词库'],['收录方式',mine&&raw.termOrigin],['校验状态',mine&&status],['收录时间',x.added&&new Date(x.added).toLocaleString('zh-CN')]]
 return `<div class="pr-term-info">${origin}<details><summary>收录信息</summary>
  ${meta.filter(([,v])=>v).map(([k,v])=>`<div><small>${k}</small>${esc(v)}</div>`).join('')}
  ${mine&&raw.hasVersions?'<button data-action7="versions">历史版本</button>':''}</details></div>`
}
function bindEvidence(x){
 const area=detail.querySelector('[data-evidence]')
 if(!area)return
 const section=area.closest('details'),epoch=ctx.epoch()
 section.ontoggle=async()=>{
  if(!section.open)return
  section.ontoggle=null
  try{
   const row=await ctx.api({op:'detail',id:x.id,scope:'mine',cover:false})
   if(!area.isConnected||epoch!==ctx.epoch())return
   if(row.scope!=='mine'||row.id!==x.id||row.version!==x.version||!row.termQuote){area.textContent='依据已变化，请刷新后核对。';return}
   const source=termSource(x,state.rows)
   const same=source&&(!x.raw.sourcePromptVersion||x.raw.sourcePromptVersion===source.version)
   area.innerHTML=`<small>${row.termOrigin==='图片反推'?'画面依据':'收录依据'}</small>${termEvidence(row.termQuote,same?source.text:'')}`
  }catch(e){if(!e.stale&&area.isConnected)area.textContent='暂时无法读取依据，请重新打开详情。'}
 }
}
function inspectItem(x){
  hidePeek();if(!current)positions[kind]=scroll.scrollTop
  if(fresh(x)){x.seen=true;render();if(remote)ctx.api({op:'mark',id:x.id,seen:true}).catch(remote.report)}
 current=x;$('library').hidden=true;detail.hidden=false
  const back=`<button data-action7="back">${icon('back')}返回${sourceReturn?'小词详情':names[kind]}</button>`
 const header=remote?`<div class="pr-detail-head">${back}${star(x)}${x.source==='个人'?'<button data-action7="more" aria-label="更多操作">⋯</button>':''}</div>`:back
 const plan=x.kind===1?planDetail(x):null
  const term=live&&x.kind===0,bodyLabel=names[x.kind]+'正文'
  const note=x.note?.trim()?`<small>${term?'画面作用':kind?'适用场景':'含义'}</small><p>${esc(x.note)}</p>`:
   term&&x.raw.termMetadata?'<button data-action7="completeTerm">补充画面作用</button>':''
 const body=`<section class="pr-plan-body" aria-label="${bodyLabel}">
   <div class="pr-plan-bar"><small>${bodyLabel}</small>
    <button data-action7="copy" data-plan-copy="" aria-label="复制正文">${icon('copy')}${icon('check')}<span role="tooltip">复制正文</span><span role="status">已复制</span></button>
   </div>
   <p>${esc(plan?.body??x.text)}</p></section>`
 detail.innerHTML=`${header}
 ${x.img?`<button class="pr-thumb" data-action7="zoom"><img src="${esc(x.img)}" alt="放大效果图"></button>`:''}
  <h2>${esc(x.title)}${term?`<span class="pr-term-category">${esc(x.category||'未分类')}</span>`:''}</h2>${remote?'':`<small>${x.source} · ${esc(x.category||names[kind])}</small>`}${body}
  ${plan?.terms?`<small>关联小词</small><p>${esc(plan.terms)}</p>`:''}
  ${note}${x.avoid?`<small>避免</small><p>${esc(x.avoid)}</p>`:''}
   ${plan?.sources.length?`<details class="pr-plan-sources"><summary>来源参考（${plan.sources.length}）</summary><ul>${plan.sources.map(s=>`<li>${esc(s)}</li>`).join('')}</ul></details>`:''}
   ${term?termInfo(x):''}
   <div class="pr-actions">${referenceButton(x,true)}${remote?'':`${star(x)}<button data-action7="edit">${icon('edit')}${kind||x.source==='公共'?'另存副本':'编辑'}</button>`}</div>`
  if(term)bindEvidence(x)
   if(!remote&&x.source==='个人')detail.insertAdjacentHTML('beforeend',`<div class="pr-actions pr-manage">${sharing.label?`<button data-action7="share">${icon('share')}${esc(sharing.label(x))}</button>`:''}<button data-action7="remove">移除个人原件</button></div>`)
  detail.scrollTop=0;refreshSelection()
}
$('work').addEventListener('click',e=>{
 const b=e.target.closest('button');if(!b)return
 if(b.id==='clear7')return clearFilters()
 if(b.hasAttribute('data-tab')){
  positions[kind]=scroll.scrollTop;kind=Number(b.dataset.tab);state.kind=kind;render();scroll.scrollTop=positions[kind];return
 }
 const op=b.dataset.action7;if(!op)return
 const x=current||state.rows.find(r=>r.id===b.dataset.id)
 if(remote&&op==='more'&&current?.source==='个人')return showMenu('更多操作',
   (sharing.eligible(x)||sharing.label(x)==='已收录'?choice('share','申请共享'):'')+choice('edit','编辑')+choice('remove','删除'))
  if(op==='termSource'){
   const source=termSource(x,state.rows);if(!source)return toast('来源提示词已不可用')
   sourceReturn={id:x.id,top:detail.scrollTop};kind=2;inspectItem(source);return
  }
  if(op==='back'&&sourceReturn){
   const {id,top}=sourceReturn,term=state.rows.find(row=>row.id===id)
   if(!term)return switchPage(0)
   sourceReturn=null;kind=0;render();inspectItem(term)
   const section=detail.querySelector('.pr-term-source');if(section)section.open=true
   detail.scrollTop=top;return
  }
  if(op==='completeTerm')return editTerm(x)
  if(op==='back')return switchPage(0)
  if(op==='open')return inspectItem(x)
  if(op==='versions'&&x?.raw?.hasVersions)return ctx.versions(x.raw)
  if(op==='share')return sharing.submit(x)
  if(op==='remove')return showMenu('移除个人原件？',`<p>${esc(x.title)}</p><p>只移除个人版本。已提交的副本和公共版本不受影响。</p>`+choice('delete','确认移除')+choice('close','取消'))
 if(op==='zoom')return zoom(x.img)
 if(op==='add')return ctx.add({...x})
  if(op==='copy')return copy(current&&x.kind!==1?x.text:itemCopyText(x),b)
  if(op==='star'){
   if(remote)return ctx.api({op:'mark',id:x.id,star:!x.star}).then(ctx.refresh).catch(remote.report)
  x.star=!x.star;render();if(current)inspectItem(x);toast(x.star?'已收藏':'已取消收藏')
 }
  if(op==='edit'){
   detail.querySelector('.pr-manage')?.remove()
  detail.querySelector('.pr-actions').outerHTML=`<textarea aria-label="编辑正文">${esc(x.text)}</textarea><div class="pr-actions"><button data-action7="apply" class="pr-main">${kind||x.source==='公共'?'保存个人副本':'保存'}</button><button data-action7="cancel">取消</button></div>`
  detail.querySelector('textarea').focus()
 }
 if(op==='cancel')inspectItem(x)
 if(op==='apply'){
   const text=detail.querySelector('textarea').value.trim();if(!text)return toast('正文不能为空')
   if(remote){
    const item={kind:'term',title:x.title,text}
    if(x.source==='个人')Object.assign(item,{id:x.id,version:x.version})
    b.disabled=true
    return ctx.api({op:'save',items:[item]}).then(()=>{switchPage(0);return ctx.refresh()}).catch(remote.report).finally(()=>b.disabled=false)
   }
  let saved=x
   if(kind||x.source==='公共'){
    const copy=collect(state.rows,{kind,title:x.title+' · 副本',text,id:'my'+ ++seq,img:x.img,privateRefs:x.privateRefs,category:x.category,note:x.note,avoid:x.avoid})
    if(copy.existing)return toast('相同正文已在个人词库中')
    saved=copy.row;record(saved,'另存')
   }else{record(x,'编辑',{...x});saved.text=text}
   render();switchPage(0);toast('已保存到个人模拟库')
 }
})
function hidePeek(){clearTimeout(openTimer);peek.hidden=true;hover=null}
function preview(e){
 const b=e.target.closest('[data-peek]');if(!b||scrolling||b===hover)return
 hidePeek();hover=b
 openTimer=setTimeout(()=>{
  const x=state.rows.find(r=>r.id===b.dataset.id)
  if(!x||!b.isConnected||!b.getClientRects().length||floating.dataset.mode==='focus')return
   const a=b.getBoundingClientRect(),p=position(innerWidth,floating.getBoundingClientRect().top,a)
  if(p.height<72)return
  const image=b.dataset.peek==='image'&&innerWidth>=350
  Object.assign(peek.style,{width:p.width+'px',left:p.left+'px',maxHeight:p.height+'px',top:p.top+'px'})
  peek.hidden=false
  if(image){
   peek.innerHTML=`<img src="${esc(x.img)}" alt="${esc(x.title)}">`
   peek.firstChild.style.height=Math.min(216,p.height-26)+'px'
  }else{
   peek.innerHTML=previewText(x)
   const summary=peek.querySelector('p'),available=p.height-(x.kind===0?24:0)
   const {lines,more}=peekLayout(available,summary.scrollHeight)
   if(more){
    summary.style.webkitLineClamp=String(lines)
    if(available>=70)peek.insertAdjacentHTML('beforeend','<small>点击查看完整内容</small>')
   }
  }
  if(p.top<a.top)peek.style.top=a.top-peek.offsetHeight-6+'px'
 },350)
}
list.onpointerover=e=>{if(e.pointerType==='mouse')preview(e)}
list.onpointerout=e=>{if(hover&&!hover.contains(e.relatedTarget))hidePeek()}
list.onfocusin=e=>{if(e.target.matches(':focus-visible'))preview(e)};list.onfocusout=hidePeek
document.addEventListener('pointerdown',hidePeek,true)
 scroll.onscroll=()=>{
  hidePeek();scrolling=true;clearTimeout(idle);idle=setTimeout(()=>scrolling=false,130)
  const start=depth[kind]
  if(!page&&!current&&start<visible.length&&scroll.scrollHeight-scroll.scrollTop-scroll.clientHeight<600){
   depth[kind]=start+pageSize
   list.insertAdjacentHTML('beforeend',visible.slice(start,depth[kind]).map(entry).join(''))
  }
 }
document.addEventListener('keydown',e=>{if(e.key==='Escape')hidePeek()})

function showMenu(title,html){
 hidePeek();menu.innerHTML=`<h2>${title}<button aria-label="关闭" data-menu="close">${icon('close')}</button></h2>${html}`
  if(!menu.open)menu.showModal()
  menu.scrollTop=0
}
function editTerm(x,after){
 if(x?.raw?.scope!=='mine'||!x.raw.termMetadata)return toast('请在服务更新后刷新页面再编辑小词。')
 ctx.openMaterial(ctx,0,x.category,(id,result)=>{
  ctx.approvalFeedback.show('已保存修改',result)
  after?.()
 },x.raw)
}
function checkTerms(){
 const {total,gaps,unavailable}=termReport(state.rows,ctx.categories())
 const body=unavailable?'请在服务更新后刷新页面再检查。':`已检查 ${total} 条个人小词，${gaps.length?`${gaps.length} 条待补充。`:'未发现缺项。'}`
 showMenu('小词信息检查',`<p>${body}</p><small>检查名称、正文、分类和画面作用。来源可选，不自动修改。</small>`+
  (gaps||[]).map(({row,missing})=>choice('termGap:'+row.id,`${esc(row.title||'未命名')}<small>缺少${missing.join('、')}</small>`)).join('')+choice('home','返回账号设置'))
}
const choice=(key,label,checked=false)=>`<button data-menu="${key}">${label}${checked?icon('check'):''}</button>`
$('lib').onclick=()=>showMenu('切换资源库',libs.map((l,i)=>choice('lib'+i,l,lib===i)).join('')+(remote?'<p>切换将清空未保存的草稿和对话。已保存素材保留到服务重启。</p>':'<p>模拟切换将清空本次对话、草稿和反推记录。已收入的素材保留至刷新。</p>'))
if(live)$('lib').onclick=()=>remote.user.admin?showMenu('切换资源库',libs.map((l,i)=>choice('lib'+i,esc(l),lib===i)).join('')+'<p>切换会清空未保存的草稿。</p>'):showMenu('当前资源库',`<p>${esc(libs[lib])}</p>仅管理员可切换资源库`)
function updateLibraryLabel(){
 if(ctx.libraryExpired)return
 $('lib').innerHTML=icon('book')+`<span>${esc(libs[lib])}</span>`+icon('down')
}
if(ctx.independentLibraries)$('lib').onclick=()=>{
 let catalog
 function update({libraries,current}){
  catalog=libraries;lib=libraries.findIndex(l=>l.id===current)
  libs.splice(0,libs.length,...libraries.map(l=>l.name));updateLibraryLabel()
 }
 function restore(previous){
  if(!page&&!current)positions[kind]=scroll.scrollTop
  spaces.set(previous,{kind:sourceReturn?0:kind,positions,sorts,depth:[...depth],expanded,
   category:category.value,query:$('q').value,source:$('source').value,stars:$('stars').ariaPressed==='true'})
  const saved=spaces.get(ctx.libraryId())
  sourceReturn=null;kind=saved?.kind??0;state={kind,rows:[]}
  positions=saved?.positions??[0,0,0];sorts=saved?.sorts??['','',''];expanded=saved?.expanded??false
  category.value=saved?.category??'';$('q').value=saved?.query??'';$('source').value=saved?.source??'';setStars(saved?.stars??false)
  switchPage(0);render();depth.splice(0,3,...(saved?.depth??[pageSize,pageSize,pageSize]))
  update({libraries:catalog,current:ctx.libraryId()});menu.close();$('toast').hidden=true
 }
 async function refresh(){
  await ctx.refresh();scroll.scrollTop=positions[kind]
 }
 async function choose(id){
  document.body.inert=true
  try{
   await auth.changeLibrary(id,{ctx,remote,dock,reverse,restore,refresh,disconnect:ctx.disconnectDrafts,connect,
    editing:()=>detail.querySelector('textarea,input,select,[contenteditable=true]')})
  }catch(e){
   if(ctx.libraryId()!==id||e.stale)throw e
   showMenu('已切库，未能完整加载',`<p>${esc(e.message)}</p><button id="retry7">重新读取素材</button>`)
   $('retry7').onclick=()=>refresh().then(()=>menu.close()).catch(remote.report)
  }finally{document.body.inert=false}
 }
 return auth.openLibraries(ctx,remote,update,choose)
}
if(ctx.independentLibraries){
 ctx.onLibraryExpired=()=>auth.expiredLibrary(ctx,reverse,dock)
 if(ctx.libraryExpired)ctx.onLibraryExpired()
}
function record(row,action,before){state.history.unshift({row,action,before})}
function historyMenu(){
 const body=state.history.map(({row,action},i)=>choice('undo:'+i,`${action} · ${esc(row.title)}　撤销`)).join('')
 showMenu('变更与撤销','<small>仅本次演练的个人变更，不影响投稿和公共版本。</small>'+(body||'<p>暂无个人变更</p>')+choice('home','返回账号设置'))
}
function undo(i){
 const {row,action,before}=state.history[i]
 if(state.history.slice(0,i).some(h=>h.row===row))return showMenu('此项有后续变更','<p>请先撤销这条素材后发生的操作。</p>'+choice('history','返回变更记录'))
 const rows=state.rows
 if(before&&rows.some(x=>x!==row&&x.source==='个人'&&x.kind===row.kind&&x.text===before.text))return showMenu('相同正文已存在',choice('history','返回变更记录'))
 if(action==='移除')rows.unshift(row)
 else if(before)row.text=before.text
 else state.rows=rows.filter(x=>x!==row)
 state.history.splice(i,1);menu.close();switchPage(0);render();toast('已撤销个人变更')
}
$('account').onclick=()=>{
 if(live){
  const {owner,reviewer,unassigned,ownerId}=remote.access()
  const roles=[remote.user.admin?'管理员':'成员',owner?'本库负责人':reviewer?'本库审核人':''].filter(Boolean)
  return showMenu('账号与设置',`<p>${esc(remote.user.name)} · ${roles.join(' · ')}</p>`+choice('mine','我的共享')+
   (sharing.canReview()?choice('review',`共享审核 · ${sharing.pending()} 待审`):'')+
    (remote.user.admin&&(unassigned||ownerId)?choice('assign',unassigned?'指定本库负责人':'转交本库负责人'):'')+
    (remote.memberAdmin?choice('invite','邀请成员'):'')+
   (remote.modelAdmin?choice('modelAdmin','模型与服务'):'')+
     choice('termCheck','小词信息检查')+choice('history','回收站')+choice('privacy','模型与隐私')+choice('theme',document.documentElement.dataset.theme==='light'?'切换深色':'切换浅色')+choice('logout','退出登录'))
 }
 const roles=lib?['管理员','成员','本库审核人']:['管理员 · 本库审核人','成员','成员']
 if(remote){roles[lib?2:0]='本库负责人';if(user===1&&sharing.canReview())roles[1]='本库审核人'}
 showMenu('账号与设置',`<small>模拟账号 · 切换会清空对话、附件及收录草稿</small>
 ${accounts.map((a,i)=>choice('user'+i,a+' · '+roles[i],user===i)).join('')}
  <hr>${sharing.mine?choice('mine',remote?'我的共享':'我的提交')+(remote?'':choice('batch','批量申请共享')):''}
 ${sharing.canReview()?choice('review',`共享审核 · ${sharing.pending()} 待审`):''}
  ${choice('history',remote?'回收站':'变更与撤销')}<hr>${!user?choice('manage','资源库管理'):''}
 ${choice('theme',document.documentElement.dataset.theme==='light'?'切换深色':'切换浅色')}${choice('settings','模型与数据管理')}`)
}
menu.onclick=e=>{
  const key=e.target.closest('button')?.dataset.menu;if(!key)return
  if(live){
    if(key==='termCheck')return checkTerms()
    if(key.startsWith('termGap:'))return editTerm(state.rows.find(row=>row.id===key.slice(8)),checkTerms)
    if(key==='invite'&&remote.memberAdmin)return auth.openInvites(ctx)
    if(key==='modelAdmin')return remote.modelAdmin?.()
    if(key==='privacy'){
     const epoch=ctx.epoch(),source=e.target
     return dock.privacyInfo().then(text=>{
      if(menu.open&&menu.contains(source)&&epoch===ctx.epoch())showMenu('模型与隐私',`<p>${esc(text)}</p>`+choice('home','返回账号设置'))
     }).catch(remote.report)
    }
    if(key==='home')return $('account').click()
    if(key==='logout')return auth.leaveLive(async()=>{await ctx.disconnectDrafts?.();await remote.logout()})
   const {unassigned,ownerId,ownerVersion,members=[]}=remote.access()
   if(remote.user.admin&&(unassigned||ownerId)){
    const verb=unassigned?'指定':'转交',title=verb+'本库负责人',suffix=unassigned?'':':'+ownerVersion
    const candidates=members.filter(m=>m.id!==ownerId)
    if(key==='assign')return showMenu(title,candidates.map(m=>choice('owner:'+esc(m.id+suffix),esc(m.name))).join('')||'<p>暂无其他成员。</p>')
    const [action,id,version]=key.split(':'),member=candidates.find(m=>m.id===id)
    if(['owner','confirmOwner'].includes(action)&&version!==ownerVersion)return showMenu('负责人已变化',choice('assign','重新选择'))
    const from=unassigned?'':`从 ${esc(members.find(m=>m.id===ownerId)?.name||'原负责人')} 转`
    if(action==='owner'&&member)return showMenu(title,`<p>将「${esc(libs[lib])}」${from}交给 ${esc(member.name)} 负责？对方可审核投稿、管理公共规则并授权审核。已有审核授权保留，不开放私人内容。</p>`+choice('confirmOwner:'+esc(id+suffix),'确认'+verb)+choice('assign','返回选择'))
    if(action==='confirmOwner'&&member){
     menu.inert=true
     return ctx.api(unassigned?{op:'assignOwner',member:id}:{op:'transferOwner',member:id,ownerVersion:version}).then(ctx.refresh).then(()=>{menu.close();toast('已'+title)}).catch(remote.report).finally(()=>menu.inert=false)
    }
   }
  if(key.startsWith('lib')&&remote.user.admin&&!ctx.independentLibraries){
    const next=Number(key.slice(3))
    if(next===lib)return menu.close()
    menu.inert=true
    return remote.switchLibrary(next).catch(remote.report).finally(()=>menu.inert=false)
   }
   if(!['mine','review','history','theme','close','share','remove','edit','delete'].includes(key))return
  }
  if(key==='settings')return showMenu('模型与数据管理','<p>小库创作、图片反推均使用本地模拟结果，不调用模型。</p><p>'+(remote?'仅写临时模拟库，重启服务即重置。':'所有改动仅在当前页面生效。')+'正式库的备份与恢复不在演练中开放。</p>'+choice('home','返回账号设置'))
 if(key==='home')return $('account').click()
  if(key==='manage'&&!user)return showMenu('资源库管理','<p>模拟审核授权：我的灵感由甲审核，摄影手记由丙审核。管理员不自动拥有审核权。</p>'+choice('switch','选择演练资源库')+choice('home','返回账号设置'))
  if(key==='switch')return $('lib').click()
  if(key==='mine')return sharing.mine()
  if(key==='batch')return sharing.batch()
  if(key==='review')return sharing.review()
   if(key==='history')return remote?remote.history().catch(remote.report):historyMenu()
  if(key.startsWith('undo:'))return showMenu('撤销这次操作？','<p>只影响这一条个人素材。</p>'+choice('confirm:'+key.slice(5),'确认撤销')+choice('history','返回变更记录'))
  if(key.startsWith('confirm:'))return undo(Number(key.slice(8)))
  menu.close()
  if(remote&&current?.source==='个人'){
   if(key==='share')return sharing.submit(current)
   if(key==='remove')return showMenu('删除个人素材？',`<p>${esc(current.title)}</p><p>只删除个人版本。已提交的副本和公共版本不受影响。</p>`+choice('delete','确认删除')+choice('close','取消'))
    if(key==='edit'){
     if(live&&current.kind===0&&current.raw.termMetadata)return editTerm(current)
     if(current.kind===1){
      if(!live)return dock.newPlan(current.raw)
      const refs=current.raw.refs??[]
      if(!refs.length)return dock.edit(current.raw)
      const legacyTerms=refs.map(id=>state.rows.find(x=>x.kind===0&&x.source==='个人'&&x.id===id))
      if(legacyTerms.some(x=>!x))return toast('旧方案有引用无法核对，请刷新后重试。')
      return dock.edit({...current.raw,legacyTerms})
     }
     detail.querySelector('.pr-detail-head [data-action7="more"]')?.remove()
     if(current.raw.hasVersions)detail.querySelector('.pr-detail-head').insertAdjacentHTML('beforeend','<button data-action7="versions">历史版本</button>')
    if(current.kind===2){detail.querySelector('.pr-actions')?.remove();return reverse.detail(current,detail)}
    detail.querySelector('.pr-actions').outerHTML=`<textarea aria-label="编辑正文">${esc(current.text)}</textarea><div class="pr-actions"><button data-action7="apply" class="pr-main">保存</button><button data-action7="cancel">取消</button></div>`
    return detail.querySelector('textarea').focus()
   }
  }
   if(key==='delete'&&current?.source==='个人'){
    if(remote)return ctx.api({op:'delete',id:current.id,version:current.version}).then(()=>{switchPage(0);return ctx.refresh()}).catch(remote.report)
   record(current,'移除',{...current});state.rows=state.rows.filter(x=>x!==current)
   switchPage(0);render();toast('已移除，可在变更记录中撤销');return
  }
  if(key==='theme'){
   if(!live)toggle()
   else {
    const next=document.documentElement.dataset.theme==='dark'?'light':'dark'
    return ctx.preference('theme',next).then(()=>theme(next)).catch(remote.report)
   }
  }
 if(key.startsWith('lib')||key.startsWith('user')){
  const l=key.startsWith('lib')?Number(key.at(-1)):lib,u=key.startsWith('user')?Number(key.at(-1)):user
  if(l!==lib||u!==user){lib=l;user=u;return init()}
 }
}
function init(){
   if(!live)dock.reset();const preferences=reverse.reset();clearTimeout(notice);$('toast').hidden=true
   if(remote)return loadSpace(preferences)
 const key=user+':'+lib
  if(!spaces.has(key))spaces.set(key,{rows:library(lib,user),kind:0,history:[]})
  state=spaces.get(key);sharing.sync();kind=state.kind;sorts=['','',''];switchPage(0)
 $('lib').innerHTML=icon('book')+libs[lib]+icon('down');$('account').textContent=accounts[user]
 $('category').innerHTML='<option value="">所有分类</option>'+['光影','色彩','材质','构图','未分类'].map(c=>`<option>${c}</option>`).join('')
 clearFilters()
}
async function loadSpace(preferences){
 document.body.inert=true
 state={rows:[],kind:0};kind=0;sorts=['','',''];switchPage(0);clearFilters()
 updateLibraryLabel();$('account').textContent=live?Array.from(accounts[user])[0]:accounts[user]
 $('category').innerHTML='<option value="">所有分类</option>'+[...ctx.categories(),'未分类'].map(c=>`<option>${esc(c)}</option>`).join('')
 try{
  await Promise.all([remote.select(user,lib),preferences])
  if(live)theme((await ctx.preference('theme'))==='dark'?'dark':'light')
 }catch(err){
  if(!err.stale){list.textContent=err.message;showMenu(live?'未能加载词库':'未能加载模拟库',`<p>${esc(err.message)}</p><button id="retry7">重新连接</button>`);$('retry7').onclick=()=>location.reload()}
 }finally{document.body.inert=false}
}
 let connectDrafts
 function connect(){
  if(ctx.libraryExpired)return
  const stop=connectDrafts(ctx,reverse)
  ctx.disconnectDrafts=()=>{ctx.disconnectDrafts=null;return stop?.()}
 }
 await init()
  if(live){connectDrafts=(await import('./sync74.mjs')).connectDrafts;connect()}
 if(live&&ctx.draftScope)auth.linkWeb(ctx,dock)
if(live)document.body.dataset.ready=''
