import {partition75} from './partition75.mjs'
// 同页保留正在上传的文件和未收录的修改；切换账号或库后销毁。
const states={upload:'上传中',queued:'排队中',running:'反推中',failed:'失败',cancelled:'已取消'}
const pending=r=>['queued','running'].includes(r.state)
const working=r=>pending(r)||r.state==='upload'
const ready=r=>r.state==='done'
const groupId=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('')

export function createPics(root,ctx,h){
 const {esc,toast}=ctx,epoch=ctx.epoch()
 let disposed=false,serial=0,rows=[],saving=false,changing=false,asking=false,info=false,error=''
 const active=()=>!disposed&&ctx.epoch()===epoch
 const api=(action,fields)=>ctx.api({op:'smart',action,...fields})
 const imageAuto=h.imageAuto??h.auto
 const busy=()=>saving||rows.some(r=>working(r)||r.sending||r.stopping)
 function mount(next){
  if(root)root.onclick=root.onchange=root.oninput=null
  root=next
  if(!root||!active())return
  root.onclick=click;root.onchange=change;root.oninput=({target})=>{
   if(target.name!=='p74Text'||!active())return
   const r=find(target.dataset.key);if(r&&!r.saving)r.text=target.value
  }
  root.innerHTML='';render()
 }
 function dispose(){
  disposed=true;clearTimeout(timer)
  rows=[];mount(null)
 }
 function start(images){
  if(!active()||!images?.length||!h.enabled())return false
  if(rows.length+images.length>30){toast('最多保留 30 张图片，请先收录或结束查看。');return false}
  if(images.some(x=>rows.some(r=>r.file===x.file))){toast('图片已提交，请勿重复反推。');return false}
  const group=groupId(),total=images.length
  const batch=images.map(({file,preview,title=''},index)=>({file,preview,title,index,total,group,key:String(serial++),state:'upload'}))
  rows.push(...batch);render()
  // 只逐张解码和上传，不等前一张反推完成。
  submit(batch);return true
 }
 async function submit(batch){
  if(h.joint?.()&&batch.length>1){
   for(const part of partition75(batch,'image')){
    const decoded=[]
    for(const row of part){
     if(!active())return
     if(row.state!=='upload')continue
     try{decoded.push({row,image:await h.highQuality(row.file)})}
     catch(e){if(row.state==='upload'){row.state='failed';row.error=e.message;render()}}
    }
    for(const pack of partition75(decoded,'image')){
     if(!active())return
     const live=pack.filter(x=>x.row.state==='upload')
     if(!live.length)continue
     const {group,total}=live[0].row
     const entries=live.map(({image,row})=>{row.sending=true;return {image,index:row.index,preview:row.preview,title:row.title}})
     try{
      const {jobs}=await api('reverseMany',{group,total,entries,progressOnly:true})
      if(!active())return
      for(const {row} of live){
       const job=jobs.find(j=>j.index===row.index&&j.group===group)
       if(!job)continue
       row.sending=false
       if(row.state==='cancelled'&&pending(job)){row.id=job.id;await cancelOne(row)}
       else update(row,job)
      }
     }catch(e){if(!active()||e.stale)return;for(const {row} of live)if(row.sending)row.error=e.message}
     for(const {row} of live)if(row.sending){row.sending=false;row.state='failed';row.error='提交未确认，请先核对历史。'+(row.error||'')}
     render()
    }
   }
   return
  }
  for(const r of batch){
   if(!active())return
   if(r.state!=='upload')continue
   try{
    const image=await h.highQuality(r.file)
    if(!active())return
    if(r.state!=='upload')continue
    const {group,index,total,preview,title}=r
    r.sending=true
     const job=await api('reverse',{image,preview,title,group,index,total,save:false,auto:imageAuto(),progressOnly:true})
    if(!active())return
    r.sending=false
    if(r.state==='cancelled'&&pending(job)){r.id=job.id;await cancelOne(r)}
    else update(r,job)
   }catch(e){if(active()&&!e.stale){
    r.state='failed';r.error=r.sending?'提交未确认，请先核对历史。'+e.message:e.message;r.sending=false;render()
   }}
  }
 }
 function update(r,job,draw=true){
  r.id=job.id;r.state=job.state;r.error=job.error;r.title=job.title||r.title;r.misses=0
  if(ready(r)){r.original=r.text=job.text;r.picked??=true;r.open=rows.length===1}
  if(pending(r))watch(r)
  if(draw)render()
 }
 // 每轮只查询仍在等待的图片。取消、移除或重试后，旧请求不再匹配该行。
 let timer
 function watch(r){
  r.waiting=true
  timer??=setTimeout(poll,r.error?5000:1500)
 }
 async function poll(single){
  if(!single)timer=undefined
  const batch=single?[single]:rows.filter(r=>r.waiting&&pending(r)&&!r.stopping)
  if(!active()||!batch.length)return
  if(batch.length>1&&!h.batchProgress)return Promise.all(batch.map(r=>poll(r)))
  const ticket={}
  for(const r of batch){r.waiting=false;r.poll=ticket}
  let jobs=[]
  try{
   jobs=batch.length===1?[await api('get',{id:batch[0].id,progressOnly:true})]:
    (await api('progress',{ids:batch.map(r=>r.id)})).jobs
  }catch(e){if(e.stale)return}
  if(!active())return
  let changed=false
  for(const r of batch){
   if(r.poll!==ticket)continue
   const job=Array.isArray(jobs)&&jobs.find(j=>j?.id===r.id)
   if(job&&job.state===r.state&&!r.error){watch(r);continue}
   changed=true
   if(job){update(r,job,false);continue}
   r.misses=(r.misses||0)+1
   r.error=r.misses>=3?'进度更新已暂停，请检查连接后手动更新。':'进度更新失败，正在重新连接。'
   if(r.misses<3)watch(r)
  }
  if(changed)render()
 }
 async function cancelOne(r){
  r.waiting=false;r.poll=null
  if(!r.id){r.state='cancelled';return render()}
  r.stopping=true;render()
  try{
   const job=await api('cancel',{id:r.id})
   if(active()){r.stopping=false;update(r,job)}
  }catch(e){
   if(!active()||e.stale)return
   r.stopping=false;r.state='running';r.error='未确认取消，正在核对进度。';watch(r);render()
  }
 }
 async function confirmAction(r){
  if(asking||r&&r.state!=='failed')return
  const list=rows.filter(x=>working(x)&&!x.stopping)
  if(!r&&!list.length)return
  asking=true
  try{
   const ok=r?await ctx.confirm('重试这张图片？','可能再次调用模型并产生费用。'):
    await ctx.confirm('取消剩余任务？','保留已完成的结果，已开始的任务可能仍会计费。')
   if(!active())return
   if(!ok)return toast(r?'已放弃重试。':'任务继续执行。')
   if(!r){
    await Promise.all(list.filter(working).map(cancelOne))
    if(active())toast('已请求取消剩余任务，请查看各图状态。')
   }else if(!r.id){r.error='';r.state='upload';render();await submit([r])}
   else{
    const job=await api('retry',{id:r.id})
    if(active())update(r,job)
   }
  }catch(e){if(active()&&!e.stale)error=e.message}
  finally{asking=false;render()}
 }
 const picked=()=>rows.filter(r=>ready(r)&&r.picked)
 const settled=r=>!working(r)&&!r.sending&&!r.stopping
 async function finish(){
  if(asking||saving)return
  const batch=rows.filter(settled)
  if(!batch.length)return
  asking=true
  try{
   const ok=await ctx.confirm(`结束查看这 ${batch.length} 张图片？`,'不收录，也不删除历史。未保存的编辑和上传失败的图片不会保留，进行中的任务不受影响。')
   if(ok&&active())rows=rows.filter(r=>!batch.includes(r))
  }catch(e){if(active()&&!e.stale)error=e.message}
  finally{asking=false;render()}
 }
 async function save(){
  const selected=picked()
  if(!selected.length||saving||changing||asking)return
  const empty=selected.find(r=>!r.text.trim())
  if(empty){empty.open=true;error='请先填写提示词。';return render()}
   const auto=imageAuto(),groups=new Set(selected.map(r=>r.group))
   error='';saving=true;for(const r of selected)r.saving=true
   render()
   let count=0,reused=0
   // 服务端逐项写入，已收录的任务会跳过写入；编号相同不代表手改正文已保存。
   function receipt(r,job){
    if(job?.id!==r.id||job.group!==r.group||!ready(job)||job.undone)return false
    if(!job.savedId){r.verify=false;r.error='尚未收录，可重试。';return true}
    if(typeof job.savedText!=='string')return false
    if(job.savedText.trim()!==r.text.trim()){
     r.verify=true;r.error='库内正文与当前编辑不一致。请复制手改内容，到库内核对修改。'
    }else{
     rows=rows.filter(x=>x!==r);count++;if(job.reused)reused++
    }
    return true
   }
   function unconfirmed(r){
    r.verify=true;r.error='收录未确认，请核对历史。再次收录前会先检查状态。'
   }
   async function verify(r){
    unconfirmed(r)
    try{
     const job=await api('get',{id:r.id})
     if(active())receipt(r,job)
    }catch(e){if(e.stale)throw e}
   }
   try{
    for(const group of groups){
     const members=selected.filter(r=>r.group===group)
     for(const r of members)if(r.verify&&rows.includes(r)){
      await verify(r);if(!active())return
     }
     const items=members.filter(r=>rows.includes(r)&&!r.verify)
     if(!items.length)continue
     const ids=items.map(r=>r.id),edits=Object.fromEntries(items.map(r=>[r.id,r.text]))
     let result
     try{result=await api('groupCollect',{group,ids,edits,auto})}
     catch(e){if(!active()||e.stale)return;error=e.message}
     if(!active())return
     const jobs=Array.isArray(result?.jobs)?result.jobs:[]
     for(const r of items){
      const matches=jobs.filter(j=>j?.id===r.id)
      if(!matches.length)await verify(r)
      else if(matches.length!==1||!receipt(r,matches[0]))unconfirmed(r)
      if(!active())return
     }
     if(!result)break
    }
   }catch(e){if(active()&&!e.stale)error=e.message}
   finally{
    saving=false;for(const r of selected)r.saving=false
   render()
   if(active()&&count){
    toast(`已收录 ${count-reused} 条`+(reused?`，重复 ${reused} 条`:''))
    try{await ctx.refresh()}catch{if(active())toast('请刷新查看最新收录。')}
   }
  }
 }
 const find=key=>rows.find(r=>r.key===key)
 function click({target}){
  const button=target.closest('[data-p74]');if(!active()||!button||button.disabled)return
  const {p74,key}=button.dataset,r=find(key)
  error=''
  if(p74==='save')return save()
  if(p74==='finish')return finish()
  if(p74==='cancel')return confirmAction()
  if(p74==='info'){info=!info;return render()}
  if(!r)return
  if(p74==='sync'&&r.misses>=3&&!r.stopping){r.misses=0;r.error='正在更新进度。';render();return poll(r)}
  if(p74==='zoom')return ctx.zoom(r.preview)
  if(p74==='retry')return confirmAction(r)
  if(p74==='copy')return ctx.copy(r.text,button)
  if(p74==='open'&&ready(r)){
   r.open=!r.open;render()
   root.querySelector(`[data-p74=open][data-key="${r.key}"]`)?.focus({preventScroll:true})
  }
 }
 async function change({target:{name,value,checked}}){
  if(!active()||saving)return
  if(name==='p74Auto'&&!changing){
   changing=true;render()
    try{await h.setImageAuto(checked)}catch(e){if(active()&&!e.stale)error=e.message}
   finally{changing=false;render()}
  }else if(name==='p74All'||name==='p74Pick'){
   for(const r of rows)if(ready(r)&&(name==='p74All'||r.key===value))r.picked=checked
   render()
  }
 }
 const off=x=>x?' disabled':''
 const check=x=>x?' checked':''
 const btn=(action,label,r,disabled=false)=>`<button type="button" data-p74="${action}" data-key="${r?.key??''}"${off(disabled)}>${label}</button>`
 function row(r){
  const title=esc(r.title||r.text?.slice(0,28)||`图片 ${r.index+1}`),multi=rows.length>1
   const pick=ready(r)&&(multi||!r.picked)?`<input type="checkbox" name="p74Pick" value="${r.key}" aria-label="选择${title}"${check(r.picked)}${off(saving)}>`:''
  const editor=ready(r)&&r.open?`<textarea name="p74Text" data-key="${r.key}" aria-label="提示词" rows="5" maxlength="12000"${r.saving?' readonly':''}>\n${esc(r.text)}</textarea>${btn('copy','复制提示词',r)}`:''
  const action=r.state==='failed'?btn('retry','重试',r,!h.enabled()||asking):r.misses>=3?btn('sync','更新进度',r,r.stopping):''
  const state=r.stopping||r.sending&&r.state==='cancelled'?'取消中':states[r.state]
  const img=`<img src="${esc(r.preview)}" alt="${ready(r)?'':'放大预览'}">`
  const content=ready(r)?`<button type="button" data-p74="open" data-key="${r.key}" aria-expanded="${r.open}">${img}<span><strong>${title}</strong></span></button>${btn('zoom','放大',r)}`:
   `${btn('zoom',img,r)}<span><strong>${title}</strong><small role="status">${state}</small></span>${action}`
  return `<div class="p74line">${pick}${content}</div>${r.error?`<p role="alert">${esc(r.error)}</p>`:''}${editor}`
 }
 function controls(){
  const n=rows.filter(ready).length,count=picked().length,multi=rows.length>1
  const all=n&&multi?`<label><input type="checkbox" name="p74All"${check(count===n)}${off(saving)}>全选（${count}/${n}）</label>`:''
   const hint='只保存反推已有的小词，不再调用模型，不影响文字提取。'
  root.querySelector('.p74head').innerHTML=all+(rows.some(working)?btn('cancel','取消剩余任务',null,asking):'')
  return `<div class="p74line">${rows.some(settled)?btn('finish','结束查看',null,asking||saving):''}`+
    (n?`<label><input type="checkbox" name="p74Auto"${check(imageAuto())}${off(changing||saving)}>保存已有小词（不另收费）</label><button type="button" data-p74="info" aria-expanded="${info}" aria-label="保存已有小词说明" title="${hint}">ⓘ</button>${btn('save',saving?'收录中':multi?`收录所选 ${count} 条`:'收录',null,!count||saving||changing||asking)}`:'')+
   `</div>${n&&info?`<small>${hint}</small>`:''}`+
   (error?`<p role="alert">${esc(error)}</p>`:'')
 }
 function render(){
  if(!root||!active())return
  if(!rows.length){root.innerHTML='';return}
  // 仅替换变化的行。其他图片返回时保留输入法、光标和滚动位置。
  if(!root.querySelector('.p74'))root.innerHTML='<section class="p74" aria-label="反推结果"><div class="p74head p74line"></div><div class="p74list"></div><div class="p74tools"></div></section>'
  const list=root.querySelector('.p74list')
  for(const node of [...list.children])if(!find(node.dataset.key))node.remove()
  for(const r of rows){
   let node=list.querySelector(`[data-key="${r.key}"]`)
   if(!node){node=root.ownerDocument.createElement('article');node.dataset.key=r.key;list.append(node)}
   const stamp=[r.state,r.open,r.picked,r.saving,r.stopping,r.sending,r.error,rows.length===1,saving,asking].join('|')
   if(node.dataset.stamp!==stamp){node.innerHTML=row(r);node.dataset.stamp=stamp}
  }
  root.querySelector('.p74tools').innerHTML=controls()
  const all=root.querySelector('[name=p74All]');if(all)all.indeterminate=!all.checked&&picked().length>0
 }
 mount(root)
  function forget(ids){
   const stale=rows.filter(r=>ids.has(r.id))
   if(!stale.length)return
   for(const r of stale){r.poll=null;r.state='removed'}
   rows=rows.filter(r=>!ids.has(r.id));render()
  }
 function canSwitchLibrary(){
  if(saving||changing||asking||rows.some(r=>r.sending||r.stopping||r.state==='upload'))return '请等图片上传或当前操作完成后再切换资源库。'
  if(rows.some(r=>!r.id))return '仍有图片未成功提交，请先重试或结束查看，再切换资源库。'
  if(rows.some(r=>r.verify||ready(r)&&r.text!==r.original))return '反推结果有未确认的修改，请先核对并收录或结束查看，再切换资源库。'
  return ''
 }
 // 只保留已提交任务的定位信息和预览，不保留原图、授权或旧进度。回来时只读核实。
 function submitted(){return rows.map(({id,index,group,preview,picked})=>({id,index,group,preview,picked}))}
 function restore(saved){
  rows=saved.map(item=>({...item,key:String(serial++),state:'queued',waiting:true}))
  render();return poll()
 }
 function recoveryDrafts(){
  return rows.flatMap((r,i)=>ready(r)&&r.text!==r.original&&r.text?.trim()?[{title:`图片反推手改 ${i+1}`,text:r.text}]:[])
 }
 return {start,mount,dispose,busy,refresh:render,forget,canSwitchLibrary,submitted,restore,recoveryDrafts}
}
