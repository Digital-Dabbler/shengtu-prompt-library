import {partition75} from './partition75.mjs'
import {compressImage} from '../shared/prompts.mjs'

const limit=30
const groupId=()=>crypto.randomUUID?.()??Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('')
const info='开启后，文字收录会将正文和最多 12 个相关小词的名称、正文、分类发送给模型，可能产生费用。关闭后不调用模型。不影响图片收录。'

export function createCollect(root,ctx,h){
 const {esc,icon,toast}=ctx,valid=h.activeCheck()
 let disposed=false,images=false,busy=false,error='',compose='',showInfo=false
 const active=()=>!disposed&&valid()
 const cards=[],photos=[]
 const count=()=>cards.length+Number(!!compose.trim())
 function cost(){
  const rows=images?photos:promptRows()
  const times=h.enabled()&&(images||h.auto())?partition75(rows,images?'image':'text',!!h.joint?.()).length:0
  return {large:times>2||times&&rows.length>10,note:times?`预计调用模型 ${times} 次，可能产生费用。`:''}
 }
 const btn=(action,label,i='',attrs='')=>`<button type="button" data-c74="${action}" data-i="${i}" ${attrs}>${label}</button>`
 root.innerHTML='<div class="rv-wrap sm7 c74"><div data-feedback role="status" aria-atomic="true"></div><div data-form></div><div data-pics hidden></div></div>'
 const form=root.querySelector('[data-form]'),results=root.querySelector('[data-pics]')
 const notice=root.querySelector('[data-feedback]')
 // 只跟踪最近一次提交，历史任务仍由原有轮询负责。不要把正文和配图留在通知中。
 let receipt,previous='',timer
 const pending=j=>j.state==='queued'||j.state==='running'
 // 一份回执只有一个计时器；进度轮询不可反复推迟隐藏，也不碰下一次收录。
 function expire(){
  const target=receipt
  if(!target||target.working||target.progressError||target.jobs.some(j=>!j.undone&&(pending(j)||j.state==='failed'))){
   clearTimeout(timer);timer=undefined;return
  }
  if(timer!==undefined)return
  timer=setTimeout(()=>{
   timer=undefined
   if(!active()||target!==receipt)return
   if(notice.isConnected!==false&&notice.matches?.(':hover, :focus-within'))return expire()
   receipt=null;drawFeedback()
  },6000)
  timer.unref?.()
 }
 function forget(ids){
  const removed=new Set(typeof ids==='string'?[ids]:ids)
  pics?.forget?.(removed)
  if(!receipt?.jobs.some(j=>removed.has(j.id)))return
  receipt=null;drawFeedback()
 }
 const snapshot=({id,group,batch,savedId,state,added,reusedCount,rejected,error,undone})=>
  ({id,group,batch,savedId,state,added,reusedCount,rejected,error,undone})
 function report(jobs,auto,retained){
  clearTimeout(timer);timer=undefined
  receipt={jobs:jobs.map(snapshot),auto,retained}
  drawFeedback()
 }
 function drawFeedback(){
  if(!notice||!active())return
  expire()
  if(!receipt){notice.inert=false;notice.innerHTML=previous='';return}
  const {jobs,auto,retained,progressError,working}=receipt
  const saved=jobs.filter(j=>!j.undone),n=saved.length,first=saved[0]
  const failed=saved.filter(j=>j.state==='failed'),waiting=saved.filter(pending).length
  const sum=key=>saved.reduce((a,j)=>a+(Number(j[key])||0),0)
  const lines=[],actions=[]
  if(!n)lines.push(jobs.length?'已撤销收录。':'已收录过，原有名称和配图不变，草稿已保留。')
  else{
   lines.push(`已保存 ${n} 条提示词`)
   if(progressError)lines.push(progressError)
   else if(waiting)lines.push(`正在提取小词 ${n-waiting} / ${n}`)
   else if(failed.length){
    lines.push(`提示词已保存，${n>1?failed.length+' 条':''}小词提取失败。`)
    lines.push([...new Set(failed.map(j=>j.error||'模型未返回结果，请检查配置。'))].join('；'))
    if(h.enabled())actions.push(btn('retry','重试'))
   }else if(saved.some(j=>j.state==='cancelled'))lines.push('小词提取已取消。')
   else if(auto)lines.push(`小词提取${sum('rejected')?'':'完成'}，新增 ${sum('added')} 个，复用 ${sum('reusedCount')} 个${sum('rejected')?'，未通过校验 '+sum('rejected')+' 个':''}。`)
   if(retained)lines.push('未新增的草稿已保留。')
   if(first.id)actions.push(btn('view',failed.length?'查看原因':'查看'))
   if(!waiting&&saved.some(j=>j.batch))actions.push(btn('undo','撤销'))
  }
  const html=lines.map(line=>`<span>${esc(line)}</span>`).join('')+actions.join('')
  notice.inert=!!working
  if(html!==previous)notice.innerHTML=previous=html
 }
 function feedback(updates){
  if(!active()||!receipt)return false
  let matched=false
  for(const [index,current] of receipt.jobs.entries()){
   const next=updates.find(j=>j.id&&j.id===current.id||j.progressError&&j.group&&j.group===current.group)
   if(!next)continue
   matched=true
   if(current.undone)continue
   receipt.progressError=next.progressError
   if(!next.progressError)receipt.jobs[index]=snapshot({...current,...next})
  }
  if(matched)drawFeedback()
  return matched
 }
 async function act(action){
  const original=receipt,valid=()=>active()&&receipt===original
  if(!original||original.working)return
  const saved=original.jobs.filter(j=>!j.undone),first=saved[0]
  if(!first)return
  const {id,batch,group}=first
  original.working=true;drawFeedback()
  try{
   if(action==='view')return await h.view(first)
   if(saved.some(pending))return
   if(action==='retry'){
    const n=saved.filter(j=>j.state==='failed').length
    if(!n||!h.enabled()||!await ctx.confirm('重试提取小词？',`仅重试失败的 ${n} 条，会再次调用模型，可能产生费用。`)||!valid())return
    if(group){
     const {jobs}=await h.api('groupRetry',{group});if(!active())return
     feedback(jobs);h.observe(jobs)
    }else{
     const job=await h.api('retry',{id});if(!active())return
     feedback([job]);if(pending(job))h.watch(id)
    }
    return
   }
   if(!batch||!await ctx.confirm('撤销本次收录？','撤销本次新增的提示词和小词，不影响原有素材。已产生的费用不会退回。')||!valid())return
   if(group){
    const {jobs}=await h.api('groupUndo',{group});if(!active())return
    feedback(jobs);h.observe(jobs)
   }else{
    await ctx.api({op:'undo',scope:'mine',batch});if(!active())return
    first.undone=true
   }
   if(valid())drawFeedback()
   await ctx.refresh()
  }catch(e){if(valid()&&!e.stale)toast(e.message)}
  finally{if(valid()){original.working=false;drawFeedback()}}
 }
 const pics=h.createPics?.(results,ctx,h)
 const focus=()=>form.querySelector?.('[name=compose]')?.focus()
 const zoom=(preview,i)=>btn('zoom',`<img src="${esc(preview)}" alt="放大第 ${i+1} 张图片">`,i,'class="c74-zoom"')
 function attachment({preview},i){
  const action=(key,glyph,label)=>btn(key,icon(glyph),i,`aria-label="${label}" title="${label}"`)
  const content=preview?`${zoom(preview,i)}<img class="c74-preview" alt="" src="${esc(preview)}" draggable="false">
   <span class="c74-tools">${action('file','image','替换配图')}${action('detach','close','移除配图')}</span>`:action('file','image','添加配图')
  return `<span data-attach="${i}">${content}</span>`
 }
 function imageForm(){
  const tiles=photos.map(({preview},i)=>`<article>${zoom(preview,i)}<div>${btn('file','替换',i)}${btn('remove','移除',i)}</div></article>`).join('')
  const add=photos.length?btn('file','＋','','class="c74-add" aria-label="继续添加图片"'):
   btn('file',icon('image')+'<strong>添加图片</strong><small>可多选、拖入或粘贴</small>','','class="rv-drop"')
  const off=!h.enabled()||!pics
  return `<div class="c74-grid">${tiles}${photos.length<limit?add:''}</div>
   ${off?'<p class="rv-note">图片反推暂不可用，请检查模型授权。</p>':''}
   <small>${cost().note}</small><div class="rv-actions">${btn('infer','反推','',`class="rv-primary"${off||!photos.length?' disabled':''}`)}</div>`
 }
 function textForm(){
  const n=count()
  const rows=cards.map((row,i)=>`<article data-card="${i}"><textarea name="card" data-i="${i}" aria-label="第 ${i+1} 条提示词" rows="3">\n${esc(row.text)}</textarea>
   <div class="rv-bar"><small>第 ${i+1} 条</small>${btn('remove','移除',i)}${attachment(row,i)}</div></article>`).join('')
   const auto=`<div class="c74-option"><label><input type="checkbox" name="auto"${h.auto()?' checked':''}${h.enabled()?'':' disabled'}>提取小词（可能收费）</label>
   ${btn('info','ⓘ','',`aria-label="提取小词说明" aria-expanded="${showInfo}" title="${info}"`)}</div>`
  return `${rows}<article data-card="compose"><textarea name="compose" aria-label="输入或粘贴提示词" rows="${cards.length?2:5}" placeholder="输入提示词，或直接粘贴。每次粘贴新增一条。">\n${esc(compose)}</textarea>
   <div class="rv-bar">${attachment({},'compose')}</div></article>
   ${auto}<small data-cost>${cost().note}</small>
   ${showInfo?`<p class="rv-note">${info}</p>`:''}${h.enabled()?'':'<p class="rv-note">尚未授权使用模型，仍可普通收录。</p>'}
   <div class="rv-actions c74-submit" role="group" aria-label="收录" aria-describedby="collect-key" tabindex="${n?-1:0}">
    ${btn('collect',icon('inbox')+`收录<span data-submit-count>${n?n+' 条':''}</span>`,'',`class="rv-primary" aria-keyshortcuts="Control+Enter" aria-describedby="collect-key"${n?'':' disabled'}`)}
    <span role="tooltip" id="collect-key">Ctrl + Enter 收录</span>
   </div>`
 }
 function open(){
  if(!active())return
  const n=images?photos.length:count()
  const tab=(action,label,on,size)=>btn(action,`${label}<span data-count="${action}" aria-live="polite">${size||''}</span>`,'',`aria-pressed="${on}"`)
  results.hidden=!images
  if(images)pics?.refresh?.()
  form.innerHTML=`<div class="c74-nav">${tab('texts','提示词',!images,count())}${tab('images','图片',images,photos.length)}${btn('clear','清空','',n?'':'hidden')}${btn('history',icon('history')+'历史')}</div>
   <input type="file" accept="image/png,image/jpeg,image/webp" hidden${images?' multiple':''}>
   ${error?`<p role="alert">${esc(error)}</p>`:''}${images?imageForm():textForm()}`
 }
 async function run(fn){
  if(!active()||busy)return false
  busy=form.inert=true;form.ariaBusy='true';error=''
  try{return await fn()}catch(e){if(active()&&!e.stale)error=e.message;return false}
  finally{if(active()){
   busy=form.inert=false;form.ariaBusy='false';open()
   if(error)form.querySelector?.('[role=alert]')?.scrollIntoView({block:'nearest'})
  }}
 }
 function promptRows(){return compose.trim()?[...cards,{text:compose}]:cards}
 function append(text){
  if(typeof text!=='string'||!text.trim())return false
  if(count()>=limit){toast('最多添加 30 条提示词，请先收录。');return false}
  if(compose.trim())cards.push({text:compose})
  compose='';cards.push({text});images=false;error='';open();focus();return true
 }
 async function confirm(title,note){
  const ok=await ctx.confirm(title,note)
  if(!ok&&active())toast('已取消，草稿保留。')
  return ok&&active()
 }
 async function collect(){
  const rows=promptRows(),n=rows.length,auto=h.enabled()&&h.auto()
  if(!n)return
  if(n>limit)throw Error('一次最多收录 30 条提示词。')
  const index=rows.findIndex(x=>!x.text.trim()||x.text.length>12000)
  if(index>=0)throw Error(`请检查第 ${index+1} 条：正文不能为空，最多 12000 字符。`)
  if(n>1){
   const {large,note}=cost()
   if(large&&!await confirm(`收录 ${n} 条提示词？`,'将发送正文和相关小词给模型。'+note))return
   const {jobs}=await h.api('texts',{group:groupId(),texts:rows.map(x=>x.text),previews:rows.map(x=>x.preview??null),auto})
   if(!active())return
   const added=jobs.filter(j=>j.savedId&&!j.reused),saved=new Set(added.map(j=>j.index))
   cards.splice(0,cards.length,...rows.filter((_,i)=>!saved.has(i)));compose=''
   report(added,auto,cards.length)
   h.observe(jobs)
  }else{
   const {text,preview:image}=rows[0]
   const result=h.enabled()?await h.api('text',{text,image,auto},{quiet:auto}):await ctx.api({op:'favorite',text,image})
   if(!active())return
   if(!result.reused){cards.length=0;compose=''}
   error=result.warning||''
   const {job}=result
   if(auto)report(result.reused?[]:[{batch:result.batch,savedId:result.item?.id,...job}],!!job,false)
   else{receipt=null;drawFeedback()}
   if(job&&pending(job))h.watch(job.id)
  }
  await ctx.refresh()
 }
 async function submit(){await run(collect);if(active()&&!busy&&!count())focus()}
 async function infer(){
  if(!h.enabled()||!photos.length||!pics)return
  const {large,note}=cost()
  if(large&&!await confirm(`反推 ${photos.length} 张图片？`,note+'将发送高清图，不自动收录。'))return
  if(pics.start(photos.slice()))photos.length=0
 }
 // 选图先生成全部预览再写草稿；配图只留预览，反推才保留原文件。
 function upload(files,i,asImages=images){
  if(!files?.length)return false
  const incoming=Array.from(files),add=asImages&&(i===undefined||i==='')
  return run(async()=>{
   if(add&&photos.length+incoming.length>limit)throw Error('最多添加 30 张图片，请分次反推。')
   if(!add&&i!=='compose'&&!(asImages?photos:cards)[i])throw Error('请重新选择要配图的卡片。')
   if(!add&&incoming.length!==1)throw Error('此处只能选择一张。多张图片请到图片页添加。')
   if(!asImages&&i==='compose'&&cards.length>=limit)throw Error('最多添加 30 条提示词，请先收录。')
   const items=[]
   for(const file of incoming){
    if(!['image/jpeg','image/png','image/webp'].includes(file?.type))throw Error('请选择 PNG、JPEG 或 WebP 图片。')
    const preview=await (h.compressImage||compressImage)(file)
    if(!active())return false
    items.push({file,preview})
   }
   if(asImages){
    if(add)photos.push(...items);else photos[i]=items[0]
    images=true
   }else if(i==='compose'){
    cards.push({text:compose,preview:items[0].preview});compose=''
   }else cards[i].preview=items[0].preview
   return true
  })
 }
 async function ingest(draft){
  if(!active()||busy)return false
  if(draft?.kind==='text')return append(draft.text)
  return draft?.kind==='image'&&!!draft.file&&upload([draft.file],undefined,true)
 }
 root.onclick=e=>{
  const target=e.target.closest('[data-c74]');if(!target||target.disabled||!active()||busy)return
  const {c74,i}=target.dataset;error=''
  switch(c74){
   case 'view':case 'retry':case 'undo':return act(c74)
   case 'texts':case 'images':images=c74==='images';break
   case 'history':return h.history()
   case 'info':showInfo=!showInfo;break
   case 'remove':(images?photos:cards).splice(i,1);break
   case 'detach':delete cards[i].preview;break
   case 'zoom':return ctx.zoom((images?photos:cards)[i].preview)
   case 'file':{
    const picker=form.querySelector('[type=file]')
    picker.dataset.i=i;picker.multiple=images&&!i;picker.value='';return picker.click()
   }
   case 'infer':return run(infer)
   case 'clear':return run(async()=>{
    if(!(images?photos.length:count()))return
   if(!await confirm('清空当前草稿？','另一页草稿和已提交的任务不受影响。'))return
    if(images)photos.length=0;else{cards.length=0;compose=''}
   })
   case 'collect':return submit()
  }
  open()
 }
 root.oninput=({target})=>{
  if(busy||images||!active())return
  if(target.name==='card')cards[target.dataset.i].text=target.value
  if(target.name==='compose')compose=target.value
  const hint=form.querySelector?.('[data-cost]');if(hint)hint.textContent=cost().note
  const n=count(),out=form.querySelector?.('[data-count=texts]')
  if(out){
   out.textContent=n||''
   form.querySelector('[data-submit-count]').textContent=n?n+' 条':''
   form.querySelector('[data-c74=clear]').hidden=!n
   form.querySelector('[data-c74=collect]').disabled=!n
   form.querySelector('.c74-submit').tabIndex=n?-1:0
  }
 }
 root.onkeydown=e=>{
  if(images||busy||!active()||!['compose','card'].includes(e.target.name)||!e.ctrlKey||e.key!=='Enter'||e.repeat||e.isComposing)return
  e.preventDefault();return submit()
 }
 root.onchange=e=>{
  const {target}=e;e.stopPropagation?.()
  if(target.type==='file')return upload(target.files,target.dataset?.i)
  if(target.name==='auto'&&h.enabled())return run(()=>h.setAuto(target.checked))
 }
 function destination(target){
  if(images)return
  return target.dataset?.i||target.closest?.('[data-card]')?.dataset.card||'compose'
 }
  let dropCard
  function markDrop(card){
   if(card===dropCard)return
   dropCard?.classList.remove('c74-target');dropCard=card
   dropCard?.classList.add('c74-target')
  }
  root.ondragover=e=>{
   e.preventDefault();e.stopPropagation?.();root.classList.add('c74-over')
   if(!images)markDrop(e.target.closest?.('[data-card]')||form.querySelector?.('[data-card=compose]'))
  }
  root.ondragleave=e=>{if(!root.contains(e.relatedTarget)){root.classList.remove('c74-over');markDrop(null)}}
 root.ondrop=e=>{
   e.preventDefault();e.stopPropagation?.();root.classList.remove('c74-over');markDrop(null)
  if(!results.contains?.(e.target))return upload(e.dataTransfer.files,destination(e.target))
 }
 root.onpaste=e=>{
  e.stopPropagation()
  if(!active()||busy||results.contains?.(e.target))return
   const text=e.clipboardData.getData('text/plain'),files=e.clipboardData.files
   // 粘贴事件发给键盘焦点；只有图片才优先使用鼠标当前指向的配图位。
   if(!images&&files.length&&Array.from(files).some(file=>file.type?.startsWith('image/'))){
    const hovered=form.querySelector?.('[data-attach]:hover')
    if(hovered){e.preventDefault();return upload(files,hovered.dataset.attach)}
   }
  if(!images&&text){
   if(e.target.name==='card')return
   e.preventDefault();return append(text)
  }
  if(files.length){e.preventDefault();return upload(files,destination(e.target))}
 }
 function dispose(){
  clearTimeout(timer);receipt=null
  disposed=true;pics?.dispose();cards.length=photos.length=0;compose='';root.innerHTML=''
  root.onclick=root.oninput=root.onkeydown=root.onchange=root.onpaste=null
  root.ondragover=root.ondragleave=root.ondrop=null
 }
 function canSwitchLibrary(){
  if(busy||receipt?.working)return '请等当前收录操作完成后再切换资源库。'
  if(count())return '收录页有提示词草稿，请先收录或清空，再切换资源库。'
  if(photos.length)return '收录页有未提交的图片，请先反推或移除，再切换资源库。'
  return pics?.canSwitchLibrary?.()||''
 }
 function restorePictures(rows){images=true;open();return pics.restore(rows)}
 function recoveryDrafts(){
  const rows=promptRows().filter(x=>x.text.trim()).map(({text},i)=>({title:`收录草稿 ${i+1}`,text}))
  return rows.concat(pics?.recoveryDrafts?.()??[])
 }
 return {open,dispose,ingest,feedback,forget,canSwitchLibrary,recoveryDrafts,submittedPictures:()=>pics?.submitted(),restorePictures}
}
