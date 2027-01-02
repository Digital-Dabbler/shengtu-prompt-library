// 任务快照按账号、库分开保存；高清原件只在本进程短暂保留。
import {randomUUID,createHash} from 'node:crypto'
import {check} from './site.mjs'
import {finishTurn} from './finish75.mjs'
import {checkPhoto} from './media.mjs'
import {prepareTerms,termKeys,promptTitle} from './smart-terms.mjs'
import {partition75} from '../../prototype7/partition75.mjs'

const pending=j=>['running','queued'].includes(j.state)
const stamp=()=>new Date().toISOString()
const source=j=>({sourceId:j.id,jobId:j.id,group:j.group})
const validGroup=g=>typeof g==='string'&&/^[a-zA-Z0-9-]{1,64}$/.test(g)
// 反推页已保留本地预览，提交和轮询只需要定位、状态与可编辑结果。
const progress=({id,group,index,state,error,title,text})=>({id,group,index,state,error,title,text})
// 只取本次可见的短语，不发送来源、记录编号、个人备注或其他提示词。
function candidatesFor(text,visible){
 const query=text.toLowerCase(),hits=[]
 for(const t of visible){
  if(t.kind!=='term'||!t.text||!t.title||t.text.length>120||t.title.length>24)continue
  const names=[t.title,t.text,...Array.isArray(t.aliases)?t.aliases:[]]
  const score=Math.max(0,...names.map(s=>typeof s==='string'&&s.length>=2&&query.includes(s.toLowerCase())?s.length:0))
  if(score)hits.push({score,title:t.title,text:t.text,browseCategory:t.browseCategory})
 }
 return hits.sort((a,b)=>b.score-a.score).slice(0,12).map(({score,...entry})=>entry)
}
function remember(j,r){
 Object.assign(j,{savedId:r.item.id,savedText:r.item.text,batch:r.batch,reused:r.reused,added:r.added||0,newTerms:r.newTerms||[],undone:false})
 j.duplicates=(j.duplicates||0)+(r.reusedTerms||0)
 return r
}
export function smartIntake(analyze,pool={slots:0,waiting:new Set()}){
 const active=new Map(),originals=new Map()
 let closed=false
 function pump(){
  for(const x of active.values()){
   if(closed)return
   if(x.started)continue
   if(pool.slots>=2){pool.waiting.add(pump);return}
   x.started=true;pool.slots++
   x.work(x.controller.signal).catch(()=>console.warn('智能收录记录写入失败，请核对个人词库。')).finally(()=>{
    for(const id of x.ids)if(active.get(id)===x)active.delete(id)
    pool.slots--
    for(const next of [...pool.waiting]){pool.waiting.delete(next);next();if(pool.slots>=2)break}
   })
  }
 }
 function stop(id){
  const task=active.get(id);active.delete(id)
  if(task&&!task.ids.some(key=>active.get(key)===task))task.controller.abort()
 }
 function dispatch(store,account,run,body){
  const path=`members/${account}/data/smart.json`
  const read=()=>store.read(path,{auto:true,jobs:[]})
  const write=data=>store.commit({[path]:data})
  const data=read(),{action,id,group}=body
  const existing=()=>run({op:'list',cover:false}).items
  const joint=typeof analyze?.batch==='function'
  const settings=()=>({enabled:!!analyze,auto:data.auto,imageAuto:data.imageAuto??data.auto,...joint&&{joint:true}})
  if(action==='settings')return settings()
  if(action==='preference'){
   // 旧记录只存 auto。首次修改文字偏好前固定图片原值，不在读取时写盘。
   if(body.imageAuto!==undefined){
    check(typeof body.imageAuto==='boolean'&&body.auto===undefined);data.imageAuto=body.imageAuto
   }else{
    check(typeof body.auto==='boolean');data.imageAuto??=data.auto!==false;data.auto=body.auto
   }
   write(data);return settings()
  }
  if(action==='manual'){
   const {title,text,browseCategory,visualRole}=body
   const {items,rejected}=prepareTerms([{title,text,browseCategory,visualRole}],existing(),{manual:true})
   check(!rejected,'请检查名称与正文，补充分类和具体画面作用。')
   return items.length?run({op:'smartSave',terms:items,sourceId:randomUUID(),termOrigin:'手动新增'}):{added:0,reused:true}
  }
  // 用现存私人素材校准历史（包括旧版本只写了 sourceId 的图片）。
  const assets=run({op:'smartLinks'}).items
  const prompts=assets.filter(x=>x.kind==='prompt')
  const byId=new Map(prompts.map(x=>[x.id,x])),bySource=new Map(prompts.map(x=>[x.source?.sourceId,x]))
  const created=new Map()
  for(const term of assets){
   const key=term.source?.sourceId
   if(term.kind!=='term'||!key)continue
   if(!created.has(key))created.set(key,[])
   created.get(key).push({id:term.id,title:term.title})
  }
  for(const j of data.jobs){
   j.newTerms=created.get(j.id)||[]
   j.added=j.newTerms.length
   const item=byId.get(j.savedId)||bySource.get(j.id)
    if(item){j.savedId=item.id;j.savedText=item.text;j.title=item.title;j.undone=false}
   else if(j.savedId){delete j.savedId;delete j.savedText;j.undone=true}
   if(pending(j)&&!active.has(j.waitFor||j.id)){
    const cancelled=j.undone||j.batch&&run({op:'history',scope:'mine'}).events.some(e=>e.id===j.batch&&e.changes[0]?.undone)
    j.state=cancelled?'cancelled':'failed';j.error=cancelled?'原收录已撤销。':'服务已重启，未自动重试。'
   }
  }
  if(action==='progress'){
   check(Array.isArray(body.ids)&&body.ids.length>0&&body.ids.length<=30&&body.ids.every(id=>typeof id==='string'))
   const ids=new Set(body.ids)
   return {jobs:data.jobs.filter(j=>j.kind==='image'&&ids.has(j.id)).map(progress)}
  }
  if(action==='list'){
   if(!Array.isArray(body.knownPreviews))return {jobs:data.jobs}
   const known=new Set(body.knownPreviews)
   return {jobs:data.jobs.map(job=>{
    if(!job.preview||!known.has(job.id))return job
    const {preview,...rest}=job
    return rest
   })}
  }
  function detail(job,items=assets){
   const newTerms=items.filter(x=>x.kind==='term'&&x.source?.sourceId===job.id)
    .map(({id,title,text,browseCategory,visualRole})=>({id,title,text,browseCategory,visualRole}))
   return {...job,newTerms,added:newTerms.length}
  }
  function collect(j,text,title,terms,includeMatches=false){
   check(j.kind==='image'&&j.state==='done'&&typeof text==='string'&&text.trim(),'请先完成反推并填写提示词。')
   if(j.savedId)return {item:{id:j.savedId,text:j.savedText},reused:true,added:0}
    // 反推与收录之间可能跨了多次写入；不能拿旧的查重结果直接入库。
    const visible=existing(),checked=prepareTerms(terms,visible)
    const priorKeys=new Set(includeMatches?j.matches:[])
    const reused=new Set(checked.matched)
    if(priorKeys.size)for(const asset of visible){
     if(asset.kind==='term'&&termKeys(asset).some(key=>priorKeys.has(key)))reused.add(asset)
    }
    const result=run({op:'smartSave',...source(j),termOrigin:j.kind==='image'?'图片反推':'文字提词',terms:checked.items,text,title:title?.trim()||j.title,image:j.preview})
    j.reusedTitles=[...reused].map(t=>t.title)
    j.reusedCount=reused.size
    j.duplicates=(j.duplicates||0)+checked.duplicates
   remember(j,result)
    return {...result,duplicates:j.duplicates,reusedCount:j.reusedCount}
  }
  function autoSave(j){
   if(j.save&&!j.savedId){
     collect(j,j.text,j.title,j.auto?j.terms:[],j.auto)
   }
  }
  function start(job,image){
   if(image)originals.set(job.id,image)
   schedule([job]);return job
  }
  function schedule(jobs){
   check(analyze,'模型尚未启用，仍可直接收录。')
   for(const job of jobs){
    job.state=pool.slots<2?'running':'queued';job.at=stamp();delete job.error;delete job.waitFor
   }
   write(data)
   async function work(signal){
    const first=read(),live=jobs.filter(j=>active.get(j.id)===task&&first.jobs.some(r=>r.id===j.id&&pending(r)))
    if(!live.length)return
    for(const job of live)first.jobs.find(r=>r.id===job.id).state='running'
    write(first)
    const visible=live[0].kind==='text'?existing():[]
    const items=live.map(({kind,id,text})=>{
     if(kind==='image')return {id,image:originals.get(id)}
     const candidates=candidatesFor(text,visible)
     return {id,text,...candidates.length&&{candidates}}
    })
    let output,reason='分析未完成，请检查模型配置或稍后重试。'
    try{output=items.length===1?new Map([[items[0].id,await analyze({...items[0],signal})]]):await analyze.batch({items,signal})}
    catch(e){
     if(['所选模型不支持图片，未发送图片。','模型没有返回完整的分析结果。','智能分析超时。','无法启动智能分析，请检查 pi 安装和模型配置。'].includes(e?.message))reason=e.message
    }
    const wait=finishTurn(store,signal);if(wait)await wait
    if(signal.aborted)return
    for(const job of live)if(active.get(job.id)===task)finish(job,output?.get(job.id),reason)
   }
   const task={controller:new AbortController(),ids:jobs.map(j=>j.id),parents:new Map(jobs.map(j=>[j.id,j.batch])),account,work}
   for(const job of jobs)active.set(job.id,task)
   pump()
  }
  function finish(job,output,reason){
    const image=job.kind==='image'
    const latest=read(),row=latest.jobs.find(x=>x.id===job.id)
    if(row?.state!=='running')return
    try{
     check(output&&Array.isArray(output.terms),reason)
     const raw=output.terms.slice(0,100).filter(t=>image||t?.quote&&job.text.includes(t.quote))
     const {items,duplicates,rejected,matched=[]}=prepareTerms(raw,existing())
     row.reusedTitles=matched.map(t=>t.title)
     row.reusedCount=new Set(matched.map(t=>t.text)).size
     const filtered=output.filtered?.total
     row.duplicates=duplicates;row.rejected=rejected+output.terms.length-raw.length+(Number.isSafeInteger(filtered)&&filtered>0?filtered:0)
     row.state='done';row.finishedAt=stamp()
     if(image){
      check(typeof output.prompt==='string'&&output.prompt.trim()&&output.prompt.length<=12000,'没有得到可用的提示词，请重试。')
       row.title=promptTitle(output.title)||row.title
       row.text=output.prompt;row.terms=items;row.matches=matched.flatMap(termKeys)
      autoSave(row)
     }else{
       const result=run({op:'smartSave',parent:job.batch,termOrigin:'文字提词',terms:items,title:job.autoTitle?output.title:undefined,...source(job)})
       row.title=result.item.title;row.added=result.added;row.newTerms=result.newTerms
     }
    }catch(e){row.state='failed';row.error=e.code||e instanceof TypeError?'处理失败，请检查保存结果。':e.message}
    for(const follower of latest.jobs.filter(j=>j.waitFor===row.id&&pending(j)).reverse()){
     delete follower.waitFor
      Object.assign(follower,{state:row.state,error:row.error,title:row.title||follower.title,text:row.text,terms:row.terms,matches:row.matches,duplicates:row.duplicates,rejected:row.rejected,finishedAt:stamp()})
     if(row.state==='done')try{autoSave(follower)}catch{follower.state='failed';follower.error='保存失败，请核对历史。'}
    }
    write(latest)
    if(image&&row.state==='done')originals.delete(job.id)
    if(image&&originals.has(job.id))setTimeout(()=>{if(!active.has(job.id))originals.delete(job.id)},900000).unref()
  }
  const members=data.jobs.filter(j=>j.group===group)
  const waiting=[]
  function textEntry({text,title,image,auto},index,total){
   const job={id:randomUUID(),kind:'text',text,group,index,total,terms:[],state:'done',at:stamp(),auto}
   const saved=run({op:'favorite',title,text,image,...source(job)})
    job.title=saved.item.title;job.autoTitle=!title?.trim();remember(job,saved);data.jobs.unshift(job)
   if(auto===true&&!saved.reused&&analyze){
    if(joint&&total){job.state='queued';waiting.push(job)}
    else return {...saved,job:start(job)}
   }
   write(data);return saved
  }
  if(action==='text'){check(group===undefined);return textEntry(body)}
  if(action==='texts'){
   const {texts,auto}=body
   check(validGroup(group)&&!members.length,'批次已存在，请刷新历史。')
   check(Array.isArray(texts)&&texts.length&&texts.length<=30&&texts.every(t=>typeof t==='string'&&t.trim()&&t.length<=12000),'每批请提交 1 至 30 条有效提示词。')
   check(!auto||analyze,'模型尚未启用。')
    const {previews}=body
    if(previews!==undefined){
     check(Array.isArray(previews)&&previews.length===texts.length,'请逐条核对配图。')
     for(const preview of previews)if(preview!==null)checkPhoto(preview)
    }
    const jobs=texts.map((text,index)=>({id:randomUUID(),kind:'text',text,group,index,total:texts.length,terms:[],state:'done',at:stamp(),auto,autoTitle:true}))
    const entries=jobs.map(j=>({text:j.text,image:previews?.[j.index]??undefined,...source(j)}))
    run({op:'smartFavorites',entries,history(saved){
     for(const job of jobs){
      const result=saved[job.index]
      job.title=result.item.title;remember(job,result);data.jobs.unshift(job)
      if(auto===true&&!result.reused){job.state='queued';waiting.push(job)}
     }
     // 与原任务文件相同的 JSON 表示，重复项没有 batch 等可选字段。
     return JSON.parse(JSON.stringify(data))
    }})
    if(joint){for(const part of partition75(waiting,'text'))schedule(part)}
    else for(const job of waiting)start(job)
   return {jobs:data.jobs.filter(j=>j.group===group)}
  }
  if(action==='reverseMany'){
   const {entries,total}=body
   check(joint&&validGroup(group)&&Array.isArray(entries)&&entries.length>0&&entries.length<=5,'请检查联合反推配置和图片数量。')
   check(new Set(entries.map(x=>x.index)).size===entries.length,'图片序号重复。')
   for(const x of entries){
    check(Number.isInteger(total)&&total<=30&&Number.isInteger(x.index)&&x.index>=0&&x.index<total,'批次信息有误。')
    check(members.every(j=>j.kind==='image'&&!j.closed&&j.index!==x.index&&j.total===total),'批次或图片序号冲突。')
    checkPhoto(x.image,true);checkPhoto(x.preview)
   }
   const jobs=entries.map(({index,image,preview,title})=>reverse({group,index,total,image,preview,title},true))
   if(waiting.length)schedule(waiting);else write(data)
   return {jobs:body.progressOnly===true?jobs.map(progress):jobs}
  }
  if(action==='reverse'){
   const job=reverse(body,false)
   return body.progressOnly===true?progress(job):job
  }
  function reverse(body,defer){
   check(analyze,'模型尚未启用，仍可直接收录。')
   const {index,total}=body
   if(group!==undefined){
    check(validGroup(group)&&Number.isInteger(index)&&Number.isInteger(total)&&index>=0&&index<total&&total<=30,'批次信息有误。')
    check(members.every(j=>j.kind==='image'&&!j.closed&&j.index!==index&&j.total===total),'该批次已结束或图片已提交。')
   }
   const image=checkPhoto(body.image,true),preview=checkPhoto(body.preview)
   const digest=createHash('sha256').update(image).digest('hex')
   const previous=data.jobs.find(x=>x.digest===digest&&(pending(x)||x.state==='done'))
   const save=body.save===true,auto=body.auto===true
   if(previous&&!group&&(!save||previous.savedId||previous.save&&pending(previous)))return previous.savedId&&save?{...previous,batch:null,reused:true}:previous
   const job={id:randomUUID(),kind:'image',digest,title:String(body.title||'').slice(0,120),text:'',preview,terms:[],group,index,total,save,auto,at:stamp()}
   data.jobs.unshift(job)
    if(!previous){
     if(!defer)return start(job,image)
     job.state='queued';originals.set(job.id,image);waiting.push(job);return job
    }
   if(pending(previous)){job.waitFor=previous.waitFor||previous.id;job.state='queued'}
   else{
     Object.assign(job,{title:previous.title||job.title,text:previous.text,terms:previous.terms,matches:previous.matches,state:'done',duplicates:previous.duplicates,rejected:previous.rejected})
    autoSave(job)
   }
    if(!defer)write(data);return job
  }
  function cancel(j){
   j.state='cancelled';stop(j.id)
   if(originals.has(j.id))setTimeout(()=>{if(!active.has(j.id))originals.delete(j.id)},900000).unref()
   for(const x of data.jobs)if(x.waitFor===j.id&&pending(x))x.state='cancelled'
  }
  function retry(j){
   check(['failed','cancelled'].includes(j.state)&&!j.undone,'任务已经开始、撤销或完成。')
   if(j.kind==='image')check(originals.has(j.id),'高清图片已释放，请重新添加图片。')
   else check(run({op:'history',scope:'mine'}).events.some(e=>e.id===j.batch&&e.changes.some(c=>!c.undone)),'原收录已撤销。')
   return start(j,originals.get(j.id))
  }
  if(['groupCancel','groupUndo','groupCollect','groupRetry'].includes(action)){
   check(validGroup(group)&&members.length,'找不到该批次。')
   if(action==='groupCollect'){
    const ids=body.ids
    check(Array.isArray(ids)&&ids.length&&ids.length<=30&&ids.every(key=>members.some(j=>j.id===key&&j.kind==='image'&&j.state==='done')),'请重新选择已完成的图片。')
     const {edits={}}=body
     check(edits&&typeof edits==='object'&&!Array.isArray(edits)&&Object.entries(edits).every(([key,text])=>ids.includes(key)&&typeof text==='string'&&text.trim()&&text.length<=12000),'请核对所选图片和修改后的正文。')
     for(const j of members.filter(j=>ids.includes(j.id)&&!j.savedId).reverse()){
      collect(j,edits[j.id]??j.text,j.title,body.auto===true?j.terms:[],body.auto===true)
     write(data)
    }
   }else if(action==='groupRetry'){
    const failed=members.filter(j=>j.state==='failed'&&!j.undone&&(j.kind==='text'||originals.has(j.id)))
    check(failed.length,'没有可重试的任务，高清图片已释放时请重新添加。')
    for(const j of failed)retry(j)
   }else{
     if(action==='groupUndo'){
      if(data.removedTerms)data.removedTerms=data.removedTerms.filter(x=>!members.some(j=>j.id===x.jobId))
      const batches=members.filter(j=>j.batch&&!j.undone).map(j=>j.batch)
     if(batches.length)run({op:'smartUndo',batches})
    }
    for(const j of members){
     j.closed=true
     if(pending(j))cancel(j)
      if(action==='groupUndo'){
       j.newTerms=[];j.added=0
      if(!j.reused||!byId.has(j.savedId)||byId.get(j.savedId).source?.group===group){
       j.undone=true;delete j.savedId;delete j.savedText
      }else{j.batch=null;j.added=0}
      originals.delete(j.id)
     }
    }
   }
   write(data);return {jobs:members}
  }
  const job=data.jobs.find(x=>x.id===id);check(job,'找不到这条记录。')
  switch(action){
   case 'get':return body.progressOnly===true?progress(job):detail(job)
   case 'cancel':check(pending(job),'任务已结束，请刷新。');cancel(job);write(data);return job
    case 'remove':
     check(!pending(job),'请先取消任务。')
     data.jobs=data.jobs.filter(x=>x.id!==id);write(data);originals.delete(id);return {ok:true}
    case 'removeTerm':
    case 'restoreTerm':{
     const items=run({op:'smartTerm',action,id,termId:body.termId,data}).items
     return detail(job,items)
    }
   case 'retry':return retry(job)
   case 'collect':{
    const {selected}=body
    check(Array.isArray(selected)&&selected.length<=100&&selected.every(i=>Number.isInteger(i)&&job.terms[i]),'请重新选择小词。')
    const result=collect(job,body.text,body.title,job.terms.filter((_,i)=>selected.includes(i)),body.auto===true)
    write(data);return result
   }
   default:throw Error('未知收录操作')
  }
 }
 return {dispatch,setAnalyzer(next){check(!active.size,'有任务正在执行');analyze=next},busy:()=>active.size>0,close(){closed=true;pool.waiting.delete(pump);for(const id of active.keys())stop(id);originals.clear()},
   undo(account,batch){for(const [id,x] of active)if(batch&&x.account===account&&x.parents.get(id)===batch)stop(id)}}
}
