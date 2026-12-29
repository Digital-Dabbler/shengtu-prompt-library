import {compressImage} from '../extension/spaces/prompts.mjs'

const limit=30
const tooLong=texts=>texts.findIndex(t=>t.length>12000)
const pending=j=>j.state==='queued'||j.state==='running'
const ready=j=>j.kind==='image'&&j.state==='done'&&!j.savedId&&!j.undone

function batchId(){
 // 局域网 HTTP 页面可能没有 randomUUID，服务端也接受十六进制批次号。
 if(crypto.randomUUID)return crypto.randomUUID()
 return Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')
}

export function splitTexts(raw){
 return raw.replace(/\r\n?/g,'\n').split(/^[ \t]*---[ \t]*$/m).map(s=>s.trim()).filter(Boolean)
}

// 文字先收录，再提词。提词失败不能抹去已保存的正文。
export function summary(jobs){
 const parts=[]
 function count(label,match){const n=jobs.filter(match).length;if(n)parts.push(`${label} ${n}`)}
 count('已收录',j=>j.savedId&&!j.reused);count('重复',j=>j.savedId&&j.reused)
 count('待收录',ready);count('处理中',pending);count('失败',j=>j.state==='failed')
 count('已取消',j=>j.state==='cancelled'&&!j.undone);count('已撤销',j=>j.undone)
 const added=jobs.reduce((sum,j)=>sum+(j.undone?0:Number(j.added)||0),0)
 if(added)parts.push(`新增 ${added} 个小词`)
 return parts.join('，')||'未收录'
}

export function createBatch(root,ctx,h){
 const {esc,toast}=ctx
 const {api,button,render,run,history,screen}=h
 const uploads=new Map(),selected=new Set(),preferences=new Map()
 let mode,photos,raw,auto,group,groupAuto,timer,recover
 function reset(){
  clearTimeout(timer);timer=null;uploads.clear();selected.clear();preferences.clear()
  mode='text';photos=[];recover=[];raw='';group=null;auto=undefined
 }
 function open(files){
  group=null;mode=files?.length?'image':'text';auto??=h.auto();render('batch')
  if(files?.length)return append(files)
 }
 function append(files){
  if(!files?.length||group)return
  if(photos.length+files.length>limit)return toast('每批最多 30 张图片，请分批添加。')
  const incoming=Array.from(files)
  return run(async active=>{
   const items=[]
   for(const file of incoming){
    const preview=await (h.compressImage||compressImage)(file);if(!active())return
    items.push({file,preview})
   }
   photos.push(...items);mode='image';render()
  })
 }
 const option=label=>`<label class="sm-auto"><input type="checkbox" name="bulkAuto"${(group?groupAuto:auto)?' checked':''}>${label}</label>`
 function segments(texts){
  const n=texts.length
  if(n>limit)return `<p role="alert">识别到 ${n} 条，每批最多 30 条，请分批提交。</p>`
  const index=tooLong(texts)
  if(index>=0)return `<p role="alert">第 ${index+1} 条超过 12000 字符，请缩短后再收录。</p>`
  return `<small>识别到 ${n} 条，最多 30 条</small><ol class="bu-segments">${texts.map(text=>`<li>${esc(text)}</li>`).join('')}</ol>`
 }
 function textForm(){
  const texts=splitTexts(raw),n=texts.length
  return `<label class="rv-field">每两条之间用独立一行的 --- 分隔<textarea name="bulkText" rows="6">\n${esc(raw)}</textarea></label>
   <div data-segments>${segments(texts)}</div>`+(h.enabled()?option('自动提取小词'):'')+
   `<div class="rv-actions">${button('segments','查看分段')}${button('texts','批量收录','rv-primary',!n||n>limit||tooLong(texts)>=0)}</div>`
 }
 function imageForm(){
  const n=photos.length,off=!n||!h.enabled()
  const tiles=photos.map(({preview},i)=>`<div>${button('bulkZoom',`<img src="${esc(preview)}" alt="放大第 ${i+1} 张图片">`,'rv-photo',false,i)}${button('bulkRemove',`移除第 ${i+1} 张`,'',false,i)}</div>`).join('')
  const retry=recover.length?button('bulkRecover',`找回提交失败的 ${recover.length} 张图片`,'',n>0):''
  return `${retry}<input type="file" accept="image/png,image/jpeg,image/webp" multiple hidden>
   <div class="rv-bar"><small>已选 ${n} 张，最多 30 张</small>${button('bulkClear','清空','',!n)}</div>
   <div class="bu-photos">${tiles}</div>`+button('bulkFile',n?'继续追加图片':'点击、拖入或粘贴图片','rv-drop',n>=limit)+
   (h.enabled()?option('收录时同时保存小词'):'<p class="rv-note">尚未授权使用模型，暂时不能反推。</p>')+
   `<div class="rv-actions">${button('bulkInfer','批量反推','',off)}${button('bulkSave','反推并收录','rv-primary',off)}</div>`
 }
 function content(){
  if(group)return groupPage()
  return `<div class="bu-tabs">${button('bulkText','批量粘贴','',mode==='text')}${button('bulkImages','多张图片','',mode==='image')}</div>`+
   (mode==='text'?textForm():imageForm())
 }
 function input({name,value}){
  if(name!=='bulkText')return
  raw=value
  const out=root.querySelector('[data-segments]'),submit=root.querySelector('[data-action="texts"]')
  const texts=splitTexts(raw),n=texts.length
  if(out)out.innerHTML=segments(texts)
  if(submit)submit.disabled=!n||n>limit||tooLong(texts)>=0
 }
 function change({type,files,name,value,checked,dataset}){
  if(type==='file')return append(files)
  const id=dataset?.group||group
  if(name==='bulkAuto'){
   if(dataset?.group)preferences.set(id,checked)
   else if(group)groupAuto=checked
   else auto=checked
  }
  if(name==='bulkPick'||name==='bulkAll'){
   for(const j of rows(id).filter(ready))if(name==='bulkAll'||j.id===value){
    if(checked)selected.add(j.id);else selected.delete(j.id)
   }
   render()
  }
 }
 function paste(e){
  if(group||!e.clipboardData.files.length||e.target.name==='bulkText'&&e.clipboardData.getData('text/plain'))return
  e.preventDefault();return append(e.clipboardData.files)
 }
 function drop(e){e.preventDefault();root.classList.remove('rv-over');return append(e.dataTransfer.files)}

 async function submit(action){
  const images=action!=='texts',save=action==='bulkSave',texts=splitTexts(raw)
  const n=images?photos.length:texts.length,words=auto===true
  if(!n||n>limit||(images?!h.enabled():tooLong(texts)>=0))return
  const title=images?`${save?'反推并收录':'仅反推'} ${n} 张图片？`:`收录 ${n} 条提示词？`
  const note=images&&!save?'只分析，不自动收录。':words?'同时收录小词。':'不收录小词。'
  const times=images||words?n:0
  let sending
  await run(async active=>{
   const confirmed=await ctx.confirm(title,`${note}预计调用模型最多 ${times} 次${times?'，可能产生费用':''}。`)
   if(!active())return
   if(!confirmed)return toast('未确认，本批未提交，已保留原稿。')
   const id=batchId()
   if(images){
    const items=photos;photos=[];uploads.set(id,items.length);auto=undefined;h.home(items.map(x=>x.file))
    toast(`正在上传 ${n} 张图片，可在历史中查看进度。`)
    // 不让父页面等待高清图上传，下一份草稿可立即开始输入。
    sending=sendImages(id,items,save,words,active)
   }else{
    const {jobs}=await api('texts',{group:id,texts,auto:words});if(!active())return
    raw='';auto=undefined;h.home();merge(id,jobs)
    toast(summary(jobs)+'，可在历史中查看。');await ctx.refresh()
   }
  })
  return sending
 }
 async function sendImages(id,items,save,words,active){
  const jobs=[],errors=[]
  for(const [index,{file,preview}] of items.entries()){
   if(!active()||!uploads.has(id))return
   try{
    const image=await h.highQuality(file);if(!active()||!uploads.has(id))return
    const job=await api('reverse',{image,preview,title:'',group:id,index,total:items.length,save,auto:words})
    if(!active()||!uploads.has(id))return
    jobs.push(job)
   }catch(e){
    if(!active()||e.stale||!uploads.has(id))return
    const reason=/[\u4e00-\u9fff]/.test(e.message)?e.message:'请检查网络连接或图片格式'
    errors.push({number:index+1,reason:reason.replace(/。$/,'')})
   }
   uploads.set(id,items.length-index-1)
   if(jobs.length){
    const latest=new Map(history().filter(j=>j.group===id).map(j=>[j.id,j]))
    merge(id,jobs.map(j=>latest.get(j.id)||j))
   }
  }
  uploads.delete(id)
  updateProgress()
  if(errors.length){
   // 不将失败项自动混入新草稿，也不因网络中断自动重试收费操作。
   recover=errors.map(e=>items[e.number-1])
   if(screen()==='batch'&&!group&&mode==='image')render()
   const first=errors.length>1?'首个错误：':''
   toast(`第 ${errors.map(e=>e.number).join('、')} 张提交失败：${first}${errors[0].reason}。请先核对历史，可在多张图片中找回。`)
  }
  else toast(summary(history().filter(j=>j.group===id))+'，可在历史中查看。')
  if(save)try{await ctx.refresh()}catch(e){if(active()&&!e.stale)toast('请刷新查看最新收录。')}
 }
 function merge(id,jobs){
  const old=history(),position=old.findIndex(j=>j.group===id)
  const next=old.filter(j=>j.group!==id)
  next.splice(Math.max(0,position),0,...jobs.filter(j=>j.group===id))
  h.setHistory(next);observe(next)
  if(screen()==='history'||screen()==='batch'&&group===id)render()
 }
 function progressText(){
  const left=[...uploads.values()].reduce((a,b)=>a+b,0)
  const n=history().filter(j=>j.group&&pending(j)).length
  return [left&&`正在上传 ${left} 张`,n&&`处理中 ${n} 项`,(left||n)&&'可在历史中查看'].filter(Boolean).join('，')
 }
 function progress(){return `<small data-bulk-progress role="status">${progressText()}</small>`}
 function updateProgress(){
  const node=root.querySelector('[data-bulk-progress]');if(node)node.textContent=progressText()
 }
 // 所有批次共享一个定时器。只重绘历史或批次详情，不碰下一份草稿。
 function observe(jobs){
  clearTimeout(timer);timer=null;updateProgress()
  h.feedback?.(jobs)
  const waiting=new Set(jobs.filter(j=>j.group&&pending(j)).map(j=>j.group))
  if(!waiting.size)return
  const active=h.activeCheck()
  const tick=setTimeout(async()=>{
   if(!active()||tick!==timer)return
   try{
    // 任务预览按编号固定。只补服务端仍返回的记录，限制请求体大小。
    const previews=new Map()
    for(const j of history()){
     if(j.preview)previews.set(j.id,j.preview)
     if(previews.size>=10000)break
    }
    const {jobs:latest}=await api('list',previews.size?{knownPreviews:[...previews.keys()]}:{});if(!active()||tick!==timer)return
    for(const j of latest)if(!j.preview&&previews.has(j.id))j.preview=previews.get(j.id)
    h.setHistory(latest);observe(latest)
    if(screen()==='history'||screen()==='batch'&&group)render()
    let changed=false
    for(const id of waiting){
     const list=latest.filter(j=>j.group===id)
     if(list.length&&!list.some(pending)&&!uploads.has(id)){
      if(!h.feedback?.(list))toast(`${heading(list)}：${summary(list)}`)
      changed=true
     }
    }
    if(changed)await ctx.refresh()
   }catch(e){if(active()&&!e.stale&&tick===timer){
    const progressError='进度更新失败，请重新打开历史查看。'
    if(!h.feedback?.([...waiting].map(group=>({group,progressError}))))toast(progressError)
   }}
  },1500)
  timer=tick
 }
 const rows=(id=group)=>history().filter(j=>j.group===id).sort((a,b)=>a.index-b.index)
 function heading(list){
  const text=list[0].kind==='text'
  return `${text?'批量提示词':'图片反推'} · ${list.length} ${text?'条':'张'}`
 }
 function records(jobs,single){
  const expanded=new Set(Array.from(root.querySelectorAll?.('details[data-operations][open]')||[],el=>el.dataset.operations))
  const groups=new Map(),entries=[]
  for(const j of jobs){
   if(!j.group){entries.push(j);continue}
   if(!groups.has(j.group)){const list=[];groups.set(j.group,list);entries.push(list)}
   groups.get(j.group).push(j)
  }
  return entries.map(list=>{
   if(!Array.isArray(list))return single(list)
   const {at,group:id,preview}=list[0]
   if(h.inlineHistory){
    const records=list.sort((a,b)=>a.index-b.index).map(j=>{
     if(!ready(j))return single(j)
     const pick=`<input type="checkbox" name="bulkPick" data-group="${esc(id)}" value="${esc(j.id)}" aria-label="选择 ${esc(j.title||'图片')}"${selected.has(j.id)?' checked':''}>`
     return `<div class="bu-pick">${pick}${single(j)}</div>`
    }).join('')
    const controls=groupControls(list,id)
    const menu=controls?`<details data-operations="${esc(id)}"${expanded.has(id)?' open':''}><summary>本批操作</summary>${controls}</details>`:''
    return `<section data-history-group="${esc(id)}">${records}${menu}</section>`
   }
   const image=preview?`<img src="${esc(preview)}" loading="lazy" alt="">`:''
   const time=at?new Date(at).toLocaleString('zh-CN'):''
   return button('batchGroup',`${image}<span><strong>${heading(list)}</strong><small>${time}</small><small>${summary(list)}</small></span>`,'rv-record bu-record',false,id)
  }).join('')
 }
 function row(j){
  const pick=ready(j)?`<input type="checkbox" name="bulkPick" value="${esc(j.id)}" aria-label="选择 ${esc(j.title)}"${selected.has(j.id)?' checked':''}>`:''
  const photo=j.preview?button('bulkPhoto',`<img src="${esc(j.preview)}" alt="放大预览">`,'bu-mini',false,j.id):''
  const view=j.state==='done'&&!j.undone?button('bulkView','查看','',false,j.id):''
  const info=j.text?`<small>${esc(j.text)}</small>`:''
  return `<div class="bu-row">${pick}${photo}<span><strong>${esc(j.title||j.text?.slice(0,24)||'提示词')}</strong>${info}<small>${summary([j])}</small>${j.error?`<small>${esc(j.error)}</small>`:''}</span>${view}</div>`
 }
 function groupPage(){
  const list=rows()
  if(!list.length)return '<p class="rv-note">这批记录已不存在，请返回历史。</p>'
  return `<h3>${heading(list)}</h3><p class="rv-note">${summary(list)}</p>${groupControls(list,group)}${list.map(row).join('')}`
 }
 function groupControls(list,id){
  const items=list.filter(ready),n=items.filter(j=>selected.has(j.id)).length
  const attr=h.inlineHistory?` data-group="${esc(id)}"`:''
  const words=h.inlineHistory?preferences.get(id)??h.auto():groupAuto
  const controls=items.length?`<div class="bu-options"><label class="sm-auto"><input type="checkbox" name="bulkAll"${attr}${n===items.length?' checked':''}>全选待收录结果（${n}/${items.length}）</label><label class="sm-auto"><input type="checkbox" name="bulkAuto"${attr}${words?' checked':''}>提取小词</label></div>`:''
  const actions=[items.length&&button('groupCollect',`收录所选 ${n} 项`,'rv-primary',!n,id),
   (uploads.has(id)||list.some(pending))&&button('groupCancel','取消剩余任务','',false,id),
   list.some(j=>j.state==='failed'&&!j.undone)&&button('groupRetry','重试失败项','',!h.enabled(),id),
   list.some(j=>!j.undone&&(j.batch||j.savedId||pending(j)))&&button('groupUndo','撤销本批','',false,id)]
  return actions.some(Boolean)?controls+`<div class="rv-actions">${actions.filter(Boolean).join('')}</div>`:''
 }
 function operate(action,id){
  const list=rows(id),fields={group:id}
  if(!id||!list.length)return
  const question={groupRetry:['重试失败项？',`最多再次调用模型 ${list.filter(j=>j.state==='failed').length} 次，可能产生费用。`],
   groupCancel:['取消剩余任务？','已收录的内容不受影响。已经开始的调用可能仍会计费。'],
   groupUndo:['撤销本批收录？','停止剩余任务，只撤销本批新增内容，不删除原有素材。已产生的费用不会退回。']}[action]
  if(action==='groupCollect'){
   const chosen=list.filter(j=>ready(j)&&selected.has(j.id))
   fields.ids=chosen.map(j=>j.id)
   if(!fields.ids.length)return
   if(h.inlineHistory){
    const changed=chosen.map(j=>[j.id,h.editedText?.(j.id)]).filter(([,text])=>text!==undefined)
    if(changed.length)fields.edits=Object.fromEntries(changed)
   }
   fields.auto=h.inlineHistory?preferences.get(id)??h.auto():groupAuto
  }
  return run(async active=>{
   if(question&&(!await ctx.confirm(...question)||!active()))return
   if(action==='groupCancel'||action==='groupUndo')uploads.delete(id)
   const {jobs}=await api(action,fields);if(!active())return
   for(const j of list)selected.delete(j.id)
   merge(id,jobs)
   if(!h.feedback?.(jobs))toast(action==='groupUndo'?'已撤销本批收录。':summary(jobs))
   await ctx.refresh()
  })
 }
 function click(action,id){
  switch(action){
   case 'batchGroup':group=id;selected.clear();groupAuto=h.auto();return render('batch')
   case 'bulkPhoto':return ctx.zoom(rows().find(j=>j.id===id).preview)
   case 'bulkView':return run(async active=>{const job=await api('get',{id});if(active())h.showJob(job)})
   case 'groupCollect':case 'groupRetry':case 'groupUndo':case 'groupCancel':return operate(action,h.inlineHistory?id:group)
   case 'bulkText':mode='text';return render()
   case 'bulkImages':mode='image';return render()
   case 'segments':return root.querySelector('[data-segments]')?.scrollIntoView({block:'nearest'})
   case 'bulkFile':return root.querySelector('[type=file]').click()
   case 'bulkClear':photos=[];return render()
   case 'bulkRecover':if(!photos.length){photos=recover;recover=[];render()}return
   case 'bulkRemove':photos.splice(Number(id),1);return render()
   case 'bulkZoom':return ctx.zoom(photos[id].preview)
   case 'texts':case 'bulkInfer':case 'bulkSave':return submit(action)
  }
 }
 return {reset,open,content,input,change,paste,drop,click,observe,records,progress}
}
