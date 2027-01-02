import {mountIntake} from './intake7.mjs'
import {compressImage,imageSize} from '../shared/prompts.mjs'

const empty=()=>({text:'',title:''})
const pending=job=>job?.state==='queued'||job?.state==='running'

// 文件先通过预览校验。只有明确点击反推才重新解码，不把高清图写进普通收录。
async function highQuality(file){
 const bitmap=await createImageBitmap(file).catch(()=>{throw Error('图片无法打开，请重新选择。')})
 try{
  const {width,height}=bitmap;imageSize(width,height)
  const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d')
  if(!ctx)throw Error('无法处理图片，请换一张图片。')
  let scale=Math.min(1,4096/Math.max(width,height))
  for(let attempt=0;attempt<6;attempt++,scale*=.8){
   canvas.width=Math.max(1,Math.round(width*scale));canvas.height=Math.max(1,Math.round(height*scale))
   ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height)
   ctx.drawImage(bitmap,0,0,canvas.width,canvas.height)
   const url=canvas.toDataURL('image/jpeg',.94)
   if(url.startsWith('data:image/jpeg;base64,')&&url.length<=5*1024*1024)return url
  }
  throw Error('图片压缩后仍超过 5 MB，请先缩小图片。')
 }finally{bitmap.close()}
}

export function createSmart(root,ctx,createBatch,createCollect,createPics){
 // 复用个人提示词的详情编辑。已有的页面粘贴监听动态转发给下面的 root.onpaste。
 const {detail}=mountIntake(root,ctx)
 const {esc,icon,toast}=ctx
 const api=(action,fields={},options)=>ctx.api({op:'smart',action,...fields},options)
 const button=(action,label,cls='',disabled=false,id='')=>`<button type="button" data-action="${action}" data-id="${esc(id)}" class="${cls}"${disabled?' disabled':''}>${label}</button>`
 let generation=0,screen,draft,enabled,auto,imageAuto,error,current,focusNext=false
 const edits=new Map(),watches=new Map()
 let history=[]
 let collector,host,joint=false,batchProgress=false
 const libraries=new Map()
 const scope=()=>ctx.libraryId&&JSON.stringify([ctx.accountId(),ctx.libraryId()])
 let library
 let historyTop=0,homeTop=0,fromHistory=false
 let managing=false
 const chosen=new Set()
 const selectable=()=>history.filter(j=>!pending(j))
 function endManage(){managing=false;chosen.clear()}
 const feedback=jobs=>collector?.feedback?.(jobs)
 async function setAuto(value){
  const valid=activeCheck()
  await api('preference',{auto:value})
  if(valid())auto=value
 }
 async function setImageAuto(value){
  const valid=activeCheck()
  if(batchProgress)await api('preference',{imageAuto:value})
  else toast('当前服务版本较旧，图片选项仅在本页生效。')
  if(valid())imageAuto=value
 }
 function startCollector(){
  host=root.ownerDocument.createElement('div')
  collector=createCollect(host,ctx,{api,highQuality,activeCheck,watch,finished,createPics,setAuto,joint:()=>joint,
   imageAuto:()=>imageAuto,setImageAuto,batchProgress,
   observe:jobs=>{history=[...jobs,...history.filter(old=>!jobs.some(j=>j.group===old.group))];batch.observe(history)},enabled:()=>enabled,auto:()=>auto,
   view:job=>job.group?run(active=>loadHistory(active,job.group)):resume(job.id),
   history:()=>run(loadHistory)})
 }
 const batch=createBatch?.(root,ctx,{api,button,run,activeCheck,highQuality,watch,showJob,render,feedback,inlineHistory:!!createCollect,
  editedText:id=>edits.get(id)?.text,
  home(files){
   if(files?.includes(draft.file)&&!draft.text.trim())draft=empty()
   focusNext=true;render('home')
   },auto:()=>auto,imageAuto:()=>imageAuto,enabled:()=>enabled,screen:()=>screen,
  history:()=>history,setHistory:jobs=>{history=jobs}})
 function activeCheck(){
  const ticket=generation,epoch=ctx.epoch()
  return ()=>ticket===generation&&epoch===ctx.epoch()
 }
 async function run(task){
  if(root.inert)return
  const active=activeCheck();root.inert=true;error=''
  try{await task(active)}catch(e){
   if(active()&&!e.stale){error=e.message;render()}
  }finally{if(active()){
   root.inert=false
   if(focusNext&&screen==='home')root.querySelector('textarea[name=text]')?.focus()
   focusNext=false
  }}
 }
 function nextDraft(){draft=empty();focusNext=true;render('home')}
 function canSwitchLibrary(){
  if(root.inert)return '请等当前收录操作完成后再切换资源库。'
  if(draft?.file||draft?.text.trim()||draft?.title.trim()||edits.size||screen==='batch')return '请先处理收录页的草稿或修改，再切换资源库。'
  return collector?.canSwitchLibrary?.()||''
 }
 function switchLibrary(){
  const pictures=collector?.submittedPictures?.()
  if(pictures?.length)libraries.set(library,pictures)
  return loadLibrary()
 }
 function reset(){libraries.clear();return loadLibrary()}
 async function loadLibrary(){
  library=scope()
  generation++;focusNext=false;root.inert=false;root.classList.remove('rv-over')
  for(const id of watches.keys())stop(id)
  batch?.reset()
  collector?.dispose();collector=host=null;joint=false
  if(createCollect)root.replaceChildren()
   history=[]
  historyTop=homeTop=0;fromHistory=false;endManage()
   current=null;edits.clear();draft=empty();enabled=auto=imageAuto=batchProgress=false;error=''
  if(!createCollect)render('home')
  const active=activeCheck()
  try{
   const settings=await api('settings');if(!active())return
    enabled=settings.enabled===true;auto=enabled&&settings.auto!==false;joint=settings.joint===true
    batchProgress=typeof settings.imageAuto==='boolean'
    imageAuto=(settings.imageAuto??settings.auto)!==false
    if(!createCollect&&screen==='home')render()
  }catch(e){if(active()&&!e.stale){error='暂时无法读取模型设置，仍可普通收录。';if(!createCollect)render()}}
  if(createCollect&&active()){
   startCollector();render('home');if(error)toast(error)
   const pictures=libraries.get(library)
   libraries.delete(library)
   if(pictures)await collector.restorePictures(pictures)
  }
 }
 const titleField=(x,label)=>`<input name="title" aria-label="${label}" maxlength="120" placeholder="${label}" value="${esc(x.title)}">`
 const textField=(x,label)=>`<label class="rv-field">${label}<textarea name="text" rows="5">\n${esc(x.text)}</textarea></label>`
 const photo=src=>button('zoom',`<img src="${esc(src)}" alt="图片预览">`,'rv-photo')
 function actions(){
  const image=!!draft.preview,text=!!draft.text.trim()
  return (image?button('infer','图片反推','',!enabled):'')+
   button('collect',icon('inbox')+(image&&!text?'反推并收录':'收录'),'rv-primary',!text&&(!image||!enabled))
 }
 function home(){
  return textField(draft,'提示词')+titleField(draft,'名称（选填，默认使用正文开头）')+
   `<input type="file" hidden accept="image/png,image/jpeg,image/webp"${batch&&!draft.preview?' multiple':''}>`+
   (draft.preview?photo(draft.preview)+`<div class="rv-bar"><small>只保存预览图</small>${button('file','换图')}${batch?button('append','继续加图'):''}${button('remove','移除图片')}</div>`:
    button('file',icon('image')+'<strong>添加图片（可选）</strong><small>点击、拖入或粘贴图片</small>','rv-drop'))+
   `<label class="sm-auto"><input type="checkbox" name="auto"${auto?' checked':''}${enabled?'':' disabled'}>收录时自动提取小词</label>
    <p class="rv-note">${enabled?'文字提取会发送正文，图片反推会发送高清图，均可能产生费用。保存反推已有小词不另收费。':'尚未授权使用模型，仍可普通收录。'}</p>`+
   `<div class="rv-actions" data-submit title="有正文时可按 Ctrl + Enter 收录">${actions()}</div>`+
   (batch?button('batch','批量粘贴','sm-manual')+batch.progress():'')
 }
 const jobKind=job=>job.kind==='text'?'文字提词':'图片反推'
 const status={queued:'正在排队',running:'正在处理',done:'已完成',failed:'未完成',cancelled:'已取消'}
 function records(){
  const pictures=new Map((ctx.rows?.()||[]).filter(x=>x.img).map(x=>[x.id,x.img]))
  const record=job=>{
   const src=job.preview||pictures.get(job.savedId)
   const img=src?`<img src="${esc(src)}" alt="" loading="lazy">`:`<b class="sm-type" aria-label="文字">${icon('edit')}</b>`
   const date=new Date(job.at),today=new Date()
   const pad=n=>String(n).padStart(2,'0')
   const day=date.toDateString()===today.toDateString()?'今天':`${date.getFullYear()===today.getFullYear()?'':date.getFullYear()+'/'}${date.getMonth()+1}/${date.getDate()}`
   const time=job.at&&Number.isFinite(+date)?`${day} ${pad(date.getHours())}:${pad(date.getMinutes())}`:''
   const state=job.undone?'已撤销':job.state==='failed'?(job.savedId?'已收录，提词失败':'失败'):
    job.state!=='done'?status[job.state]:job.reused?'重复':job.savedId?'已收录':job.kind==='image'?'待收录':'已完成'
   const added=job.savedId&&job.state==='done'&&!job.undone&&job.added>0?`新增 ${Number(job.added)} 个小词`:''
   const checked=chosen.has(job.id),title=job.title||jobKind(job)
   const meta=[time,added].filter(Boolean).join(' · ')
   const pick=managing?`<i class="sm-check" aria-hidden="true">${checked?icon('check'):''}</i>`:''
   return `<button type="button" class="rv-record sm-history-row" data-action="${managing?'pick':'resume'}" data-id="${esc(job.id)}" ${managing?`aria-pressed="${checked}"${pending(job)?' disabled':''}`:''}>${pick}${img}<span><strong title="${esc(title)}">${esc(title)}</strong><small>${meta}</small></span><small class="sm-state" data-state="${esc(job.state)}">${esc(state)}</small></button>`
  }
  return (batch?batch.records(history,record):history.map(record).join(''))||'<p class="rv-empty">还没有图片反推或提词记录</p>'
 }
 function resume(id){
  return run(async active=>{
   const job=await api('get',{id});if(!active())return
   fromHistory=screen==='history';showJob(job)
  })
 }
 function forget(ids){
  collector?.forget?.(ids)
  for(const id of ids){stop(id);edits.delete(id);chosen.delete(id)}
  history=history.filter(j=>!ids.includes(j.id))
  batch?.observe(history)
 }
 async function deleteSelected(active){
  const ids=selectable().filter(j=>chosen.has(j.id)).map(j=>j.id)
  if(!ids.length||!await ctx.confirm(`删除 ${ids.length} 条任务记录？`,'仅删除个人任务历史，不影响已收录的提示词和小词。未收录的结果将无法找回。','删除记录')||!active())return
  const done=[]
  try{
   for(const id of ids){
    await api('remove',{id});if(!active())return
    done.push(id)
   }
  }catch(e){
   if(!active()||e.stale)return
   forget(done);error=`已确认删除 ${done.length} 条。${e.message}，请重新打开历史核对。`;render();return
  }
  forget(done);endManage();render();toast(`已删除 ${done.length} 条任务记录`)
 }
 async function loadHistory(active,group){
   const jobs=batch?.listHistory?await batch.listHistory():(await api('list')).jobs;if(!active())return
   history=jobs;batch?.observe(jobs);render('history')
   if(group&&jobs.some(j=>j.group===group))root.querySelector(`[data-history-group="${group}"]`)?.scrollIntoView({block:'start'})
  for(const job of jobs)if(pending(job)&&!job.group)watch(job.id)
 }
 function stop(id){clearTimeout(watches.get(id));watches.delete(id)}
 // 后台不重绘收录页，防止轮询打断正在输入的原稿；每个任务最多一个有效计时器。
 function watch(id){
  stop(id)
  const active=activeCheck()
  const valid=()=>active()&&watches.get(id)===timer
  const timer=setTimeout(async()=>{
   if(!valid())return
   try{
     const job=await api('get',{id});if(!valid())return
     const handled=feedback([job])
    if(pending(job))return watch(id)
    stop(id)
    if(screen==='result'&&current.id===id)showJob(job)
    else if(screen==='history'){history=history.map(row=>row.id===id?job:row);render()}
     else if(!handled&&!canNotify(job)&&!duplicate(job))toast(`${jobKind(job)}${status[job.state]}，可在历史中查看。`)
     if(handled){await ctx.refresh();return}
    await finished(job)
   }catch(e){
    if(!active()||e.stale)return
     if(valid()){
      stop(id);const progressError='未能更新任务状态，请从历史重新查看。'
      if(!feedback([{id,progressError}]))toast(progressError)
     }
    else if(!watches.has(id))toast('请刷新查看最新收录。')
   }
  },1500)
  watches.set(id,timer)
 }
 const canNotify=job=>job.state==='done'&&(job.kind==='text'||job.savedId&&job.batch)
 const duplicate=job=>job.kind==='image'&&job.state==='done'&&job.reused&&!job.batch
 async function finished(job){
  if(canNotify(job))ctx.smartDone(job)
  else if(duplicate(job))toast('提示词已存在，未重复添加。')
  else return
  await ctx.refresh()
 }
 function showJob(job){
  if(screen!=='result'||current?.id!==job.id)promptOpen=false
  current=job
  if(pending(job))watch(job.id)
  if(job.savedId||collector&&job.undone)edits.delete(job.id)
  else if(!(collector&&fromHistory)&&job.kind==='image'&&job.state==='done'&&!edits.has(job.id)){
    edits.set(job.id,{text:job.text,title:job.title,selected:(job.terms||[]).map(()=>imageAuto)})
  }
  render('result')
 }
 let promptOpen=false
 const promptText=()=>current.text?.trim()?current.text:current.savedText||''
 function checking(){return collector&&screen==='result'&&current?.savedId&&current.state==='done'&&!current.undone}
 function checkPage(){
  const {title,preview,savedId,newTerms=[]}=current
  const src=preview||ctx.rows?.().find(r=>r.id===savedId)?.img
  const thumb=src?`<span tabindex="0" class="ck-thumb"><img alt="参考图" src="${esc(src)}"><img aria-hidden="true" alt="" src="${esc(src)}"></span>`:''
  const groups=new Map()
  for(const term of newTerms){
   const category=term.browseCategory||'未分类'
   if(!groups.has(category))groups.set(category,[])
   groups.get(category).push(term)
  }
  const row=t=>`<li><span tabindex="0" class="ck-name"><span class="ck-word">${esc(t.title)}</span><span role="tooltip">${esc(t.text||'')}${t.visualRole?`<small>${esc(t.visualRole)}</small>`:''}</span></span></li>`
  const blocks=[...groups].map(([category,items])=>`<section class="ck-section"><h3>${esc(category)}</h3><ul class="ck-list">${items.map(row).join('')}</ul></section>`).join('')
  const prompt=promptText()
  const toggle=prompt?`<button type="button" class="ck-link" data-action="togglePrompt" aria-expanded="${promptOpen}" aria-controls="ck-prompt">${promptOpen?'收起提示词':'查看完整提示词'}${icon('down')}</button>`:''
  const original=current.text&&current.savedText&&current.text!==current.savedText?(current.kind==='image'?'原始反推结果':'原始提交内容'):''
  return `<div class="ck-review"><div class="ck-title">${thumb}<h2>${esc(title||'收录记录')}</h2></div>
   <div class="ck-overview"><span aria-live="polite">新增 <b>${newTerms.length}</b> 个小词</span>${toggle}</div>
   <div id="ck-prompt"${promptOpen?'':' hidden'}>${promptOpen?`${original?`<small>${original}</small>`:''}<p>${esc(prompt)}</p>${button('copyPrompt',icon('copy')+'复制','ck-link')}`:''}</div></div>
   ${blocks||'<p class="rv-note">本次没有新增小词，已收录的提示词可以照常使用。</p>'}`
 }
 function result(){
  if(checking())return checkPage()
   if(collector&&fromHistory){
    const text=promptText(),label=current.undone?'已撤销':current.state==='done'&&!current.savedId?'未收录':status[current.state]
    return (current.preview?photo(current.preview):'')+`<h3>${esc(current.title||jobKind(current))}</h3><p class="rv-note">${esc(label)}${current.error?' · '+esc(current.error):''}</p>`+
     (text?`<div class="ck-history-text"><p>${esc(text)}</p>${button('copyPrompt',icon('copy')+'复制')}</div>`:'')
   }
  const {preview,terms=[]}=current,x=edits.get(current.id)
  const remove=button('delete','删除记录')
  if(collector&&current.undone)return (preview?photo(preview):'')+`<h3>${esc(current.title||jobKind(current))} · 已撤销</h3>`+remove
  const termsAdded=current.newTerms||[]
  const additions=termsAdded.length?`<details><summary>本次新增的小词（${termsAdded.length}）</summary>${termsAdded.map(t=>`<div class="rv-bar"><span>${esc(t.title)}</span></div>`).join('')}</details>`:''
  const saved=current.savedId?`<label class="rv-field">已收录的提示词<textarea readonly rows="5">\n${esc(current.savedText??current.text)}</textarea></label>
    <div class="rv-actions">${button('copy',icon('copy')+'复制')}</div>`:''
  if(!x){
   const running=pending(current),ok=current.state==='done'
   const actions=running?button('cancel','取消任务'):remove+(ok?'':button('retry','重试','rv-primary',!enabled))
   const note=running?'<div class="rv-lines"><i></i><i></i></div><p class="rv-note">可以返回收录，稍后在历史中查看。</p>':
    ok?`<p>新增 ${Number(current.added)||0} 个小词</p>`:`<p>${esc(current.error||'')}</p><small>重试会再次调用模型，可能产生费用。</small>`
    return (preview?photo(preview):'')+`<h3>${esc(current.title||jobKind(current))} · ${status[current.state]}</h3>${note}${saved}${additions}<div class="rv-actions">${actions}</div>`
  }
   if(collector)return photo(preview)+textField(x,'提示词（可修改）')+
     `<label class="sm-auto"><input type="checkbox" name="imageAuto"${imageAuto?' checked':''}>保存已有小词（不另收费）</label><div class="rv-actions">${button('copy','复制')}${button('save','收录','rv-primary')}</div>`+remove
   const choices=terms.map((t,i)=>`<label class="rv-term"><input type="checkbox" name="selected" value="${i}"${x.selected[i]?' checked':''}><span>${esc(t.title)}<small>${esc(t.text)}</small></span></label>`).join('')
  return (preview?photo(preview):'')+textField(x,'提示词（可修改）')+titleField(x,'名称（选填）')+
   (terms.length?`<label class="sm-auto"><input type="checkbox" name="all"${x.selected.every(Boolean)?' checked':''}>同时收录全部小词</label>
    <details><summary>选择小词 <span data-count>${x.selected.filter(Boolean).length}</span> / ${terms.length}</summary>${choices}</details>`:'')+
   `<div class="rv-actions">${button('copy',icon('copy')+'复制')}${button('save',icon('inbox')+'收录','rv-primary')}</div>`+remove
 }
 async function saveResult(active){
  const {id}=current,{text,title,selected}=edits.get(id)
  if(!text.trim())throw Error('请先填写提示词。')
   const saved=await api('collect',{id,text,title,...(collector?{auto:imageAuto}:{}),selected:selected.flatMap((yes,i)=>(collector?imageAuto:yes)?[i]:[])})
  if(!active())return
  if(!saved.batch)toast('已收录过，未重复添加。')
  edits.delete(id);current=null
  if(saved.batch&&draft.source===id&&!draft.text.trim()&&draft.title===draft.sourceTitle)nextDraft()
  else {focusNext=true;render('home')}
  await ctx.refresh()
 }
 function render(next=screen){
  if(next!=='history')endManage()
  if(collector&&screen==='home'&&next!=='home'){homeTop=root.scrollTop;historyTop=0}
  if(collector&&screen==='history')historyTop=root.scrollTop
  if(next!==screen)root.scrollTop=0
  screen=next
  if(collector&&screen==='home'){
   root.replaceChildren(host);collector.open()
   root.scrollTop=homeTop
   if(error){toast(error);error=''}
   return
  }
  const heading={home:'收录提示词',batch:'批量收录',history:'任务历史',result:current&&jobKind(current)}[screen]
  const backHistory=collector&&fromHistory&&['result','batch'].includes(screen)
  const backLabel=backHistory?'返回历史':'返回收录'
  const back=screen==='home'?'':`<button type="button" data-action="${backHistory?'history':'home'}" class="sm-back" title="${backLabel}" aria-label="${backLabel}">${icon('back')}</button>`
  const list=screen==='history'
  const available=list&&managing?new Set(selectable().map(j=>j.id)):new Set()
  if(managing)for(const id of chosen)if(!available.has(id))chosen.delete(id)
  const controls=list&&managing?`<div class="sm-manage">${button('selectAll',chosen.size===available.size&&chosen.size?'取消全选':'全选','',!available.size)}<small role="status">已选 ${chosen.size} 条</small>${button('deleteSelected','删除','sm-danger',!chosen.size)}</div>`:''
  const content={history:records,result,home,batch:()=>batch.content()}[screen]()
  const right=list?button('manage',managing?'完成':'管理','sm-manage-toggle',!history.length&&!managing):
   !checking()&&!backHistory&&['home','result','batch'].includes(screen)?button('history',icon('history')+'历史'):''
  const bar=back+`<h2>${checking()?'收录详情':heading}</h2>`+right
  root.innerHTML=`<div class="rv-wrap in7 sm7"><div class="sm-nav"><div class="rv-bar">${bar}</div>${controls}</div>${error?`<p role="alert">${esc(error)}</p>`:''}${content}</div>`
  if(screen==='result'&&edits.has(current.id))syncSelection(edits.get(current.id).selected)
  if(collector&&screen==='history')root.scrollTop=historyTop
  if(error)root.scrollTop=0
 }
 async function reverse(active,save){
  if(!enabled||!draft.file)return
   if(save&&(!await ctx.confirm('反推并收录？','会把高清图片发送给模型，可能产生费用。完成后自动收录提示词'+(imageAuto?'和小词。':'。'))||!active()))return
  const image=await highQuality(draft.file);if(!active())return
   const job=await api('reverse',{image,preview:draft.preview,title:draft.title,...(save?{save:true,auto:imageAuto}:{})})
  if(!active())return
  if(!save){draft.source=job.id;draft.sourceTitle=draft.title;return showJob(job)}
  if(pending(job)){
   nextDraft();watch(job.id);toast(`${status[job.state]}，反推完成后自动收录，可在历史中查看。`)
  }else if(job.savedId||duplicate(job)){
   nextDraft()
   if(canNotify(job)||duplicate(job))await finished(job)
   else {toast('已收录过，未重复添加。');await ctx.refresh()}
  }else showJob(job)
 }
 async function collect(active){
  const {text,title,preview:image}=draft
  if(!text.trim()&&image)return reverse(active,true)
  if(!text.trim())throw Error('请先填写提示词。')
  const result=enabled?await api('text',{text,title,image,auto}):await ctx.api({op:'favorite',text,title,image})
  if(!active())return
  if(result.warning)error=result.warning
  if(result.reused){toast('已收录过，原有标题、配图和收藏状态不变。');render()}
  else nextDraft()
  if(pending(result.job)){watch(result.job.id);toast(`小词提取${status[result.job.state]}，可在历史中查看。`)}
  if(result.job?.state==='done')return finished(result.job)
  await ctx.refresh()
 }
 root.onclick=e=>{
  const target=e.target.closest('[data-action]');if(!target||target.disabled||root.inert)return
  const {action,id}=target.dataset;error=''
   if(collector&&screen==='history'&&!['home','manage','pick','selectAll','deleteSelected','resume'].includes(action))return
   if(collector&&screen==='result'&&(fromHistory||checking())&&!['home','history','copyPrompt','togglePrompt','zoom'].includes(action))return
   if(action==='batchGroup'||screen==='batch'&&!['home','history'].includes(action))return batch.click(action,id,target)
  switch(action){
   case 'manage':if(managing)endManage();else managing=true;return render()
   case 'pick':
    if(!managing||!history.some(j=>j.id===id&&!pending(j)))return
    if(chosen.has(id))chosen.delete(id);else chosen.add(id)
    render();root.querySelector(`[data-action="pick"][data-id="${id}"]`)?.focus({preventScroll:true});return
   case 'selectAll':{
    if(!managing)return
    const jobs=selectable(),all=jobs.every(j=>chosen.has(j.id));chosen.clear()
    if(!all)for(const j of jobs)chosen.add(j.id)
    return render()
   }
   case 'deleteSelected':if(managing)return run(deleteSelected);return
   case 'batch':return batch.open()
   case 'history':return run(loadHistory)
   case 'resume':return resume(id)
   case 'cancel':case 'retry':return run(async active=>{
    if(action==='retry'&&!enabled)return
    const job=await api(action,{id:current.id});if(!active())return
     stop(current.id);showJob(job)
     if(feedback([job])){await ctx.refresh();return}
    await finished(job)
   })
    case 'delete':return run(async active=>{
    if(!await ctx.confirm('删除任务记录？','已收录的内容不受影响。')||!active())return
    const {id}=current
    await api('remove',{id});if(!active())return
    forget([id]);current=null;render('history')
    await loadHistory(active)
   })
   case 'zoom':return ctx.zoom(screen==='result'?current.preview:draft.preview)
   case 'append':case 'file':{
    const picker=root.querySelector('[type=file]')
    picker.multiple=!!batch&&(action==='append'||!draft.file);picker.value='';return picker.click()
   }
   case 'remove':draft={title:draft.title,text:draft.text};return render()
   case 'infer':return run(active=>reverse(active,false))
   case 'copy':return ctx.copy(current.savedId?(current.savedText??current.text):edits.get(current.id).text,target)
   case 'copyPrompt':return ctx.copy(promptText(),target)
   case 'togglePrompt':{
    const top=root.scrollTop
    promptOpen=!promptOpen;render();root.scrollTop=top
    root.querySelector('[data-action="togglePrompt"]')?.focus({preventScroll:true});return
   }
   case 'save':return run(saveResult)
   case 'home':return render('home')
   case 'collect':return run(collect)
  }
 }
 root.onkeydown=e=>{
  if(screen!=='home'||root.inert||!e.ctrlKey||e.key!=='Enter'||e.isComposing||e.repeat||!draft.text.trim())return
  if(!['text','title'].includes(e.target.name))return
  e.preventDefault();return run(collect)
 }
 root.oninput=e=>{
  if(screen==='batch')return batch.input(e.target)
  const {name,value}=e.target
  const x=screen==='result'?edits.get(current.id):draft
  const toggle=screen==='home'&&name==='text'&&!!x.text.trim()!==!!value.trim()
  if(['title','text'].includes(name))x[name]=value
  if(toggle){
   const bar=root.querySelector('[data-submit]');if(bar)bar.innerHTML=actions()
  }
 }
 async function upload(files,replace=false){
  if(screen!=='home'||!files?.length||root.inert)return
  if(batch&&!replace&&(draft.file||files.length>1)){
   const active=activeCheck(),images=draft.file?[draft.file,...files]:[...files]
   if(draft.text.trim()&&!await ctx.confirm('切换到批量收录？','正文保留在单条草稿中，不会绑定到这些图片。'))return
   if(active()&&screen==='home')return batch.open(images)
   return
  }
  return run(async active=>{
   if(files.length!==1)throw Error('一次只能添加一张图片。')
   const file=files[0],preview=await compressImage(file)
   if(active()){draft={title:draft.title,text:draft.text,file,preview};render()}
  })
 }
 function syncSelection(selected){
  const all=root.querySelector('[name=all]');if(!all)return
  const n=selected.filter(Boolean).length
  all.checked=n===selected.length;all.indeterminate=n>0&&!all.checked
  root.querySelector('[data-count]').textContent=n
  for(const field of root.querySelectorAll('[name=selected]'))field.checked=selected[field.value]
 }
 root.onchange=e=>{
   if(screen==='batch'||collector&&screen==='history')return batch.change(e.target)
  const {name,value,type,files,checked}=e.target
  if(type==='file')return upload(files,!!draft.file&&!e.target.multiple)
   if(name==='imageAuto'||name==='auto'&&enabled)return run(async active=>{
    await (name==='imageAuto'?setImageAuto:setAuto)(checked);if(active())render()
  })
  if(name==='all'||name==='selected'){
   const {selected}=edits.get(current.id)
   if(name==='all')selected.fill(checked);else selected[value]=checked
   syncSelection(selected)
  }
 }
 root.ondragover=e=>{e.preventDefault();if(['home','batch'].includes(screen))root.classList.add('rv-over')}
 root.ondrop=e=>{e.preventDefault();root.classList.remove('rv-over');return screen==='batch'?batch.drop(e):upload(e.dataTransfer.files)}
 root.onpaste=e=>{
  if(screen==='batch')return batch.paste(e)
  if(screen!=='home'||!e.clipboardData.files.length)return
  if(e.target.name==='text'&&e.clipboardData.getData('text/plain'))return
  e.preventDefault();return upload(e.clipboardData.files)
 }
  if(createCollect){
   root.onpointerover=root.onfocusin=e=>{
    if(!checking())return
    const name=e.target.closest('.ck-name');if(!name)return
    const space=root.getBoundingClientRect().bottom-name.getBoundingClientRect().bottom
    name.classList.toggle('ck-up',space<name.lastElementChild.offsetHeight+8)
   }
   // 首页独立接收输入；旧详情页的事件不能再次消费同一份粘贴或拖放。
   for(const name of ['onclick','oninput','onchange','onkeydown','ondragover','ondrop','onpaste']){
    const handler=root[name]
    root[name]=event=>{
     if(host?.contains(event.target))return
     if(screen!=='home')return handler(event)
     if(['onpaste','ondrop','ondragover'].includes(name))return host?.[name]?.(event)
    }
   }
  }
  function recoveryDrafts(){
   if(library!==scope())return []
   return collector?.recoveryDrafts?.()??[]
  }
  return {reset,detail,canSwitchLibrary,switchLibrary,recoveryDrafts,ingest:item=>collector?.ingest(item)}
}
