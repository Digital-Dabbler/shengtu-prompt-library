// Pi 原生树是模型上下文的唯一来源。界面消息只是可显示的版本、原件和批准卡。
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {originals} from './original711.mjs'
import {originalImage,proposalImage} from './photo72.mjs'
import {analyzeIntake,decideAnalysis} from './smart-model.mjs'
import {checkPhoto} from './media.mjs'
import {approve} from './chat78.mjs'
import {finishTurn} from './finish75.mjs'
import {candidate,draftBatch,checkedTerms,selectDraft,attachDraft,releaseDraft,reconcileDrafts,collectSelection} from './term-draft.mjs'

function check(ok,message='会话数据异常，请重新打开'){if(!ok)throw Error(message)}
const uuid=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)
function text(value){
 check(typeof value==='string'&&value.trim(),'内容不能为空')
 return value
}
function photos(images){
 check(Array.isArray(images),'图片列表异常')
 check(images.reduce((size,image)=>size+checkPhoto(image).length,0)<=12*1024**2,'图片过大，请分批发送')
 return images
}
function imageOriginals(rows=[],images=[]){
 check(Array.isArray(rows)&&rows.length===images.length,'图片原件与预览不匹配')
 let size=0
 return rows.map(({name,data})=>{
  check(typeof name==='string'&&name.length<=255&&!/[\\/:\x00-\x1f]/.test(name)&&typeof data==='string'&&data.length>0,'图片原件无效')
  const bytes=Buffer.from(data,'base64');size+=bytes.length
  check(size<=20*1024**2&&bytes.toString('base64')===data,'原图编码异常或超过 20 MB')
  return {name,data}
 })
}
export function validatePi(data,account){
 check(uuid(account)&&data?.account===account&&Array.isArray(data.sessions))
 const ids=new Set()
 for(const s of data.sessions){
  check(uuid(s?.id)&&!ids.has(s.id)&&typeof s.title==='string'&&Array.isArray(s.messages)&&Array.isArray(s.entries))
  ids.add(s.id)
  check(s.workspace&&typeof s.workspace==='object'&&!Array.isArray(s.workspace)&&Object.values(s.workspace).every(x=>typeof x==='string'))
  const tree=new Set(),roles=new Map()
  for(const e of s.entries){
   check(typeof e?.id==='string'&&!tree.has(e.id)&&(e.parentId===null||tree.has(e.parentId)))
   tree.add(e.id)
  }
  for(const m of restoredMessages(s)){
   check(uuid(m?.id)&&!roles.has(m.id));text(m.text)
   if(m.role==='user'){
    check(!m.proposal&&(!m.parentId||roles.has(m.parentId)))
    if(m.images)photos(m.images)
    if(m.imageFiles!==undefined)imageOriginals(m.imageFiles,m.images)
    if(m.files){
     originals(m.files.filter(f=>!f.bookId))
     for(const f of m.files)if(f.bookId)check(uuid(f.bookId)&&typeof f.name==='string'&&/\.xlsx$/i.test(f.name))
    }
   }else check(m.role==='assistant'&&roles.get(m.parentId)==='user'&&(tree.has(m.leaf)||m.recovered&&m.leaf===null))
   roles.set(m.id,m.role)
  }
 }
}
// 恢复成果不是 Pi 回复。持久化时单列，旧版只读原生消息；新版按前一条真实消息还原顺序。
function restoredMessages(s){
  if(s.savedResults===undefined)return s.messages
  check(Array.isArray(s.savedResults))
  const groups=new Map()
  for(const {after,message} of s.savedResults){
   check(uuid(after)&&message?.role==='assistant'&&message.recovered===true,'分析结果记录无效')
   if(!groups.has(after))groups.set(after,[])
   groups.get(after).push(message)
  }
  const messages=s.messages.flatMap(m=>[m,...(groups.get(m.id)??[])])
  check(messages.length===s.messages.length+s.savedResults.length,'分析结果关联异常')
  return messages
}
function load(store,file,account){
 const data=store.read(file,{account,sessions:[]})
 for(const s of data.sessions){
  s.messages=restoredMessages(s)
  delete s.savedResults
 }
 return data
}
function save(store,file,data){
  validatePi(data,data.account)
  const sessions=data.sessions.map(s=>{
   if(!s.messages.some(m=>m.recovered))return s
   const messages=[],savedResults=[]
   for(const message of s.messages){
    if(message.recovered)savedResults.push({after:messages.at(-1).id,message})
    else messages.push(message)
   }
   return {...s,messages,savedResults}
  })
  store.commit({[file]:{...data,sessions}},()=>validatePi(load(store,file,data.account),data.account))
}
function branch(rows,leaf){
  const index=new Map(rows.map(m=>[m.id,m])),path=[]
  for(let m=index.get(leaf);m;m=index.get(m.parentId))path.push(m)
  return path.reverse()
}
function forkSession(sessions,source,target,model){
 check(target?.role==='assistant'&&!target.localReceipt&&!target.recovered,'请选择要分支的正常回复')
 const names=new Set(sessions.map(s=>s.title))
 let title,n=0
 do{
  const suffix=++n===1?' · 分支':` · 分支 ${n}`
  title=[...source.title.replace(/\s+/g,' ')].slice(0,80-suffix.length).join('')+suffix
 }while(names.has(title))
 // 回复只保留创作内容。原提案、批准状态、撤销入口和会话工作文件均不转移。
 const messages=[]
 for(const m of branch(source.messages,target.id)){
  const copy=m.role==='user'?structuredClone(m):{role:m.role,text:m.text,leaf:m.leaf,...m.manual&&{manual:true},additionalSnapshot:m.additionalSnapshot??[]}
  // 旧版用户消息的追加要求可能来自更晚的重试。无快照时仅保留原生树中的有效上下文。
  if(m.role==='user')delete copy.additional
  else if(copy.additionalSnapshot.length)messages.at(-1).additional=[...copy.additionalSnapshot]
  copy.id=randomUUID();copy.parentId=messages.at(-1)?.id
  messages.push(copy)
 }
 // 原生上下文按叶节点回溯，不按时间截断，排除重试和其他分支。
 const entries=branch(source.entries,target.leaf)
 const ids=new Set(entries.map(e=>e.id))
 check(entries.length&&messages.every(m=>m.role==='user'||ids.has(m.leaf)),'无法还原该回复的上下文')
 return {id:randomUUID(),title,customTitle:true,model,updatedAt:Date.now(),messages,entries,workspace:{},
  forkedFrom:{sessionId:source.id,messageId:target.id}}
}
function liveStatus(job){
 if(!job)return {running:false}
 const progress=job.progress&&(job.progress.state==='active'||Date.now()-job.progressAt<4500)?job.progress:null
 return {running:true,...job.analysis?.preview&&{analysis:job.analysis.preview},...progress&&{progress:{...progress}}}
}
function view(session,job,materials,sessions){
 if(!session)return null
 const running=job?.id===session.id
    const messages=session.messages.filter(m=>!running||!job.checkpoints?.has(m.id)).map(({leaf,files,imageFiles,analysisResult,draftLinks,additionalSnapshot,...m})=>({...m,...files&&{files:files.map(({name})=>({name}))}}))
  // 旧恢复卡没有图片。只为本次视图补齐同一历史快照，不改写会话或采用客户端图片。
  for(const m of messages)if(m.proposal?.action==='batch'&&!m.approved&&!m.rejected&&materials.previewLegacy){
   m.proposal={...m.proposal,items:m.proposal.items.map(item=>{
    try{return materials.previewLegacy(item)}catch{return {...item,stalePreview:true}}
   })}
  }
 const error=session.error||(!running&&messages.at(-1)?.role==='user'?'回复已停止或中断，可重新生成':undefined)
  const source=session.forkedFrom&&sessions.find(s=>s.id===session.forkedFrom.sessionId)
   return {id:session.id,title:session.title,messages,...liveStatus(running&&job),error,...source&&{forkedFrom:{...session.forkedFrom,title:source.title}}}
}

export function createPiChat(config){
 const {provider,models,open,run,buildTools,skillsDir}=config
 const jobs=new Set(),enabled=models.length>0
 function cancel(job){
  if(job&&jobs.delete(job)){
   job.controller.abort()
  }
 }
 async function respond(job,session,user,materials,modelId){
  const {store,file,controller}=job,{signal}=controller
  let root,result,proposal,failure,opened,draft,failedCalls=0,failedItems=0
  const errors=[],analysisResults=[],links=[]
  function append(prepared){
   const all=(proposal?.items??[]).concat(prepared)
   check(all.length<=100,'一次批准最多 100 项')
   check(all.reduce((n,p)=>n+(p.media?.length||0)+(p.before?.media?.length||0)+(p.historyImage?.length||0)+(p.currentImage?.length||0),0)<=12*1024**2,'图片变更过多，请分批提交')
   check(all.length===1||!all.some(p=>p.action==='undo'),'撤销须单独提交')
   if(all.length)proposal=materials.approveItems?{action:'batch',items:all}:all[0]
  }
  function report(ready,reasons){
   failedItems+=reasons.length
   errors.push(...reasons)
   return `本次已准备 ${ready.length} 项，未通过 ${reasons.length} 项，尚未执行。`+reasons.join('；')
  }
  try{
   const {runtime,model}=opened=await open(modelId,signal)
   signal.throwIfAborted()
   const path=branch(session.messages,user.id),parent=path.at(-2)
   // 独立付费分析先保存到当前用户的会话；后续模型中断、停止或服务重启都不重新申请授权。
   function checkpoint(analyzed){
    signal.throwIfAborted()
    check(jobs.has(job)&&!job.ended,'本轮已结束')
    const data=load(store,file,job.account),current=data.sessions.find(s=>s.id===session.id)
    check(current,'会话已变化')
    const text=[analyzed.title,analyzed.prompt,analyzed.warning,analyzed.filtered?.total&&`未纳入候选 ${analyzed.filtered.total} 项`,...analyzed.terms.map(t=>t.text)].filter(Boolean).join('\n')
    const saved={role:'assistant',id:randomUUID(),parentId:user.id,recovered:true,leaf:parent?.leaf??null,text:text||'未获得可用内容。',analysisResult:analyzed}
    if(analyzed.terms.length)saved.termDraft=draftBatch(analyzed.terms)
    current.messages.push(saved);save(store,file,data);analysisResults.push(saved)
    ;(job.checkpoints??=new Set()).add(saved.id)
   }
   const files=path.flatMap(m=>m.files||[]).map(f=>f.bookId?{name:f.name,bookPath:store.bookPath(job.account,f.bookId)}:f),images=path.flatMap(m=>m.images||[])
   if(images.length&&!model.input?.includes('image'))throw Object.assign(Error(),{code:'NO_VISION'})
   const visible=path.flatMap(m=>m.materials||[])
   function permit(fn){return arg=>{signal.throwIfAborted();const rows=fn(arg);visible.push(...rows);return rows}}
   // 模型只指定分支图片序号。串行转换，限制快照体积；并行提案在追加时重新核对总数。
   const cache=new Map()
   let conversion=Promise.resolve()
   async function prepare(raw){
    signal.throwIfAborted()
    const {imageIndex,removeImage,...item}=raw
    check(!['media','cover','image','before','imageId','path'].some(k=>Object.hasOwn(item,k)),'图片只能使用当前分支编号')
    if(imageIndex!==undefined||removeImage===true){
     check(['save','edit'].includes(item.action)&&['plan','prompt'].includes(item.kind),'此操作不支持图片')
     if(removeImage===true){
      check(imageIndex===undefined&&item.action==='edit','请只选择移除或替换图片')
      item.media=null
     }else{
      const key=item.kind+':'+imageIndex
      check(Number.isSafeInteger(imageIndex),'图片编号无效')
      if(!cache.has(key)){
       const pending=conversion.then(()=>{signal.throwIfAborted();return proposalImage(images,imageIndex,item.kind)})
       cache.set(key,pending);conversion=pending.catch(()=>{})
      }
      item.media=await cache.get(key)
     }
    }
    signal.throwIfAborted()
    if(item.sourcePromptId!==undefined||item.sourcePromptVersion!==undefined){
     check(item.action==='save'&&item.kind==='term'&&visible.some(m=>m.scope==='mine'&&m.kind==='prompt'&&m.id===item.sourcePromptId&&m.version===item.sourcePromptVersion),'请先查看本人来源提示词')
    }
    const p=(materials.prepareItem??materials.prepare)(item)
    check(['save','undo','restore','preference'].includes(p.action)||visible.some(m=>(m.scope==='mine'||p.action==='star'&&m.scope==='public')&&m.id===p.id&&m.version===p.version),'请先查看对应素材')
    return p
   }
   const analysisById=new Map(session.messages.filter(m=>m.analysisComplete).map(m=>[m.id,m]))
   const sources=path.flatMap(m=>[...(m.analysisIds??[]).map(id=>analysisById.get(id)).filter(a=>a&&a.parentId===m.parentId),m])
    .filter(m=>m.termDraft&&!m.termDraft.proposalId&&!m.termDraft.finished&&!m.termDraft.closed)
   const termDrafts=sources.map(m=>({messageId:m.id,revision:m.termDraft.revision,count:m.termDraft.items.length}))
   function draftTerms(raw){
    signal.throwIfAborted()
    const rows=raw.map(x=>candidate(x,visible))
    draft=draftBatch([...(draft?.items??[]),...rows])
    const check=checkedTerms(draft.items,materials)
    return `已保留 ${draft.items.length} 个候选，仅为草稿，不是入库提案。`+check.errors.join('；')
   }
   function proposeDraft({messageId,revision,indices}){
    signal.throwIfAborted()
    try{
     check(!links.some(link=>link.id===messageId),'本轮已关联该候选，请先核对当前提案')
     const source=sources.find(m=>m.id===messageId)
     check(source,'请选择当前分支可用候选')
     const changes=(indices??source.termDraft.items.map((_,i)=>i+1)).map(n=>({index:n-1}))
     const selected=selectDraft(source,revision,changes,materials,proposal?.items)
     const offset=proposal?.items?.length??0
     append(selected.ready);links.push({id:messageId,selected,offset})
     return report(selected.ready,selected.errors)
    }catch(e){errors.push(e.message);failedCalls++;failedItems+=indices?.length||1;throw e}
   }
   const tools=buildTools({files,images,draftTerms,proposeDraft,original:index=>originalImage(path,index),
    checkDuplicates:materials.checkDuplicates,
    libraryImage:materials.libraryImage&&((id,version)=>{signal.throwIfAborted();return materials.libraryImage(id,version)}),
     analyzeIntake:config.analyze&&(config.imageModel||config.textModel)?async args=>{
      const analyzed=await analyzeIntake(config,job,images,args)
       checkpoint(analyzed)
      return analyzed
     }:undefined,
    query:args=>{signal.throwIfAborted();const page=materials.query(args);visible.push(...page.items);return page},
    vision:model.input?.includes('image')===true,workspace:session.workspace,search:permit(materials.search),pick:permit(materials.pick),async propose(raw){
    signal.throwIfAborted()
    const incoming=Array.isArray(raw)?raw:[raw],prepared=[]
    check(incoming.length&&incoming.length<=100,'一次批准最多 100 项')
     try{
      if(materials.prepareItem&&materials.approveItems&&incoming.every(x=>x?.kind==='term'&&x.action==='save')){
       check(incoming.every(x=>['id','version','imageIndex','media','removeImage','path','cover','image'].every(k=>x[k]===undefined)&&(!x.scope||x.scope==='mine')),'新增小词不允许附带其他操作字段')
       const rows=incoming.map(x=>candidate(x,visible)),base=draft?.items.length??0
       const next=draftBatch([...(draft?.items??[]),...rows])
       const {ready,accepted,errors:issues}=checkedTerms(rows,materials,proposal?.items,rows.map((_,i)=>base+i))
       const offset=proposal?.items?.length??0
       append(ready);draft=next
       if(ready.length)links.push({indices:accepted.map(i=>base+i),offset})
       return report(ready,issues)
      }
      for(const item of incoming)prepared.push(await prepare(item))
      append(prepared)
      return '已生成建议，等待本人批准，尚未写入'
      }catch(e){errors.push(`本次 ${incoming.length} 项均未加入：${e.message}`);failedCalls++;failedItems+=incoming.length;throw e}
   }})
   root=mkdtempSync(join(tmpdir(),'xiaoku711-'))
   const currentImageIndices=user.images?.map((_,i)=>images.length-user.images.length+i+1)
   const prompt=JSON.stringify({text:user.text,...termDrafts.length&&{termDrafts},materials:user.materials,files:files.map(f=>f.name),images:images.length,currentImageIndices,manualParent:parent?.manual?parent.text:undefined,additional:user.additional})
   result=await run({root,sessionId:session.id,entries:session.entries,parentLeaf:parent?.leaf??null,prompt,
    images:(user.images||[]).map(url=>({type:'image',mimeType:'image/jpeg',data:url.split(',')[1]})),
    tools,skillsDir,signal,runtime,model,onReady:controls=>{if(!job.ended&&!signal.aborted)job.controls=controls},
    onProgress:({kind,state})=>{
     if(job.ended||signal.aborted||!jobs.has(job))return
     if(!['skill','document','sheet','files','image','library','search','details','similar','duplicate','proposal','notes','draft'].includes(kind)||!['active','done','failed'].includes(state))return
     job.progress={kind,state};job.progressAt=Date.now()
    }})
   text(result.text)
   }catch(e){
    job.failedCalls=e?.calls
   failure=({PI_BUDGET:'已达本轮模型调用上限，未自动重试',NO_VISION:'当前模型不支持图片，请切换模型'})[e?.code]||'小库未能回复，请检查独立模型配置后重试'
  }finally{
   job.ended=true;job.controls=undefined
   try{await opened?.runtime?.dispose?.()}catch{console.warn('独立模型关闭失败')}
   if(root)try{rmSync(root,{recursive:true,force:true})}catch{console.warn('小库临时目录未能清理')}
  }
  const wait=finishTurn(store,signal)
  if(wait)try{await wait}catch(e){jobs.delete(job);throw e}
  if(!jobs.delete(job))return
  const data=load(store,file,job.account),current=data.sessions.find(s=>s.id===session.id)
  if(!current)return
  if(failure){
   current.error=failure
   if(Number.isInteger(job.failedCalls))current.messages.find(m=>m.id===user.id).failedCalls=job.failedCalls
   if(analysisResults.length)current.messages.find(m=>m.id===analysisResults.at(-1).id).calls=job.failedCalls
   if(draft){
    const parent=current.messages.find(m=>m.id===user.parentId)
    current.messages.push({role:'assistant',id:randomUUID(),parentId:user.id,text:'本轮回答中断，已保留候选草稿。',recovered:true,leaf:parent?.leaf??null,calls:job.failedCalls,termDraft:draft})
   }
  }else{
    current.entries=result.entries;current.workspace=session.workspace
    for(const m of current.messages)if(job.checkpoints?.has(m.id))m.analysisComplete=true
    const message={role:'assistant',id:randomUUID(),parentId:user.id,text:result.text,leaf:result.leaf,calls:result.calls,additionalSnapshot:job.additional,...proposal&&{proposal},...draft&&{termDraft:draft}}
    for(const link of links)attachDraft(link.id?current.messages.find(m=>m.id===link.id):message,message,link.selected??{next:draft,indices:link.indices},link.offset)
    const missed=Math.max(0,(result.failedProposals??0)-failedCalls)
    if(analysisResults.length){message.analysisCount=analysisResults.length;message.analysisIds=analysisResults.map(a=>a.id)}
    if(missed)errors.push('部分工具参数未通过校验，未产生对应提案')
    if(proposal||errors.length)message.operation={prepared:proposal?.items?.length??(proposal?1:0),failed:failedItems,failedRequests:missed,reason:errors.join('；').slice(0,1000)}
    current.messages.push(message)
  }
  save(store,file,data)
 }
 function dispatch(store,account,materials,body,{uploads,library}={}){
  check(uuid(account))
  const {action,sessionId,messageId}=body
  const active=()=>[...jobs].find(j=>j.store===store&&j.account===account)
  if(action==='progress'){
   check(uuid(sessionId),'找不到这段会话')
   const job=active()
   return {sessionId,...liveStatus(job?.id===sessionId&&job.library===library&&job)}
  }
  const file=`members/${account}/data/pi711.json`,data=load(store,file,account),{sessions}=data
  let s=sessionId==null?sessions[0]:sessions.find(row=>row.id===sessionId)
  const modelId=()=>models.includes(s?.model)?s.model:models.find(m=>m===`qwen-token-plan-individual-cn/${s?.model}`)??models[0]
  const privacy=()=>{
   const model=modelId(),platform=model?.includes('/')?model.split('/')[0]:provider
   const endpoint=platform==='custom'?config.customOrigin:undefined
   return {native:true,version:endpoint?`4:${endpoint}:${config.configRevision??''}`:4,termRole:true,provider:platform,models,model,endpoint}
  }
  if(action==='privacy')return {enabled,privacy:privacy()}
  if(sessionId!=null||!['list','new','send'].includes(action))check(sessionId&&s,'找不到这段会话')
  if(action==='new'||(action==='send'&&sessionId==null)){
   s={id:randomUUID(),title:'新会话',updatedAt:Date.now(),model:modelId(),messages:[],entries:[],workspace:{}}
   sessions.unshift(s)
  }
  if(s)reconcileDrafts(s,materials)
  const target=s?.messages.find(m=>m.id===messageId)
  let approvedBatch
  if(['send','retry','steer'].includes(action)){
   check(enabled,'尚未配置小库独立模型')
   const p=privacy()
   check(body.notice===JSON.stringify([p.provider,p.model,p.version,'term-role']),'模型或隐私说明已变化，请刷新页面并重新确认')
  }
  if(action==='decideAnalysis'){
   const job=active();check(job?.id===s.id,'分析请求已过期')
   decideAnalysis(job,body.requestId,body.accepted)
  }else if(action==='stop'){
   if(active()?.id===s.id)cancel(active())
  }else if(action==='steer'){
   const job=active();check(job?.id===s.id&&job.controls,'当前尚不能追加，请稍后再试')
   const add=text(body.text),user=s.messages.find(m=>m.id===job.user)
    ;(user.additional??=[]).push(add)
    save(store,file,data)
    job.additional.push(add)
   Promise.resolve(job.controls.steer(add)).catch(()=>cancel(job))
  }else if(action!=='list'){
   check(!active(),'请先停止正在进行的对话')
    if(action==='collectTerms'){
     check(target?.role==='assistant'&&materials.approveItems,'找不到可用候选')
     const selected=collectSelection(target,body,materials)
     if(!selected)save(store,file,data)
     else{
      const {ready}=selected
      const receipt={id:randomUUID(),role:'assistant',parentId:target.parentId,leaf:target.leaf,localReceipt:true,directTerms:true,
       text:'小词收录记录',proposal:{action:'batch',items:ready},operation:{prepared:ready.length,failed:0},...target.recovered&&{recovered:true}}
      attachDraft(target,receipt,selected);s.messages.push(receipt)
       // approve 先持久化在途提案。仅执行明确拒绝时撤回内部卡；结果未知时保持占用，禁止重放。
       const persist=(store,file,data)=>{
        if(!receipt.approving&&!receipt.approved){
         s.messages.pop();releaseDraft(s,receipt)
         target.termDraft.notice='本次未收录，请核对后重试。'
        }
        save(store,file,data)
       }
       approve(store,file,data,{approve(){
        const result=materials.approveItems(receipt.proposal.items)
        receipt.selected=ready.map((_,i)=>i)
        target.termDraft.closed=true
        releaseDraft(s,receipt)
        if(result.undoable)approvedBatch=receipt.approvedBatch=result.batch
       }},receipt,persist)
     }
     reconcileDrafts(s,materials)
    }else if(action==='prepareTerms'){
     check(!target?.termDraft?.finished,'这次收录已结束，请到词库单独修改。')
     check(target?.role==='assistant'&&materials.approveItems,'找不到可用候选')
     const selected=selectDraft(target,body.revision,body.items,materials)
     const {ready,errors}=selected
     const receipt={id:randomUUID(),role:'assistant',parentId:target.parentId,leaf:target.leaf,additionalSnapshot:target.additionalSnapshot??[],text:'已按所选候选复核，尚未写入。',operation:{prepared:ready.length,failed:errors.length,reason:errors.join('；').slice(0,1000)},proposal:{action:'batch',items:ready},...target.recovered&&{recovered:true}}
     attachDraft(target,receipt,selected)
     if(!ready.length){delete receipt.proposal;receipt.text='所选候选未通过核验，请回到候选卡修改。'}
     s.messages.push({...receipt,localReceipt:true})
     save(store,file,data)
    }else if(['approve','reject','undoApproved'].includes(action)&&target?.proposal?.action==='batch'){
    check(target.role==='assistant'&&!target.approving&&!target.rejected&&!target.undone,'没有可处理的建议')
    if(action==='undoApproved'){
     check(target.approved&&uuid(target.approvedBatch),'本次操作不能撤销')
      materials.undoBatch(target.approvedBatch)
      target.undone=true
       reconcileDrafts(s,materials)
     save(store,file,data)
    }else if(action==='reject'){
     check(!target.approved,'建议已经执行')
      target.rejected=true
      releaseDraft(s,target)
     save(store,file,data)
    }else{
       const {items}=target.proposal,{selected}=body
      check(Array.isArray(selected)&&selected.length&&selected.length<=items.length&&new Set(selected).size===selected.length&&selected.every(i=>Number.isInteger(i)&&i>=0&&i<items.length),'请重新选择待批准的项目')
      // 常驻旧侧栏不会展示新字段，不能让用户在看不到图片或来源的情况下批准。
       const chosen=items.filter((_,i)=>selected.includes(i)).map(item=>materials.previewLegacy?materials.previewLegacy(item):item)
       if(target.draftLinks?.length||target.operation?.failed||target.operation?.failedRequests||target.localReceipt){
        check(body.previewVersion===4,'请先保留草稿并刷新页面或侧栏，查看完整候选和失败范围后再确认')
       }else if(chosen.some(p=>p.media!==undefined||p.historyImage!==undefined||p.sourcePromptId||['star','preference'].includes(p.action))){
       check(body.previewVersion===3,'请刷新侧栏，查看完整变更后再确认')
      }
     approve(store,file,data,{approve(){
       const result=materials.approveItems(chosen)
       target.selected=selected
       releaseDraft(s,target)
      if(result.undoable)approvedBatch=target.approvedBatch=result.batch
     }},target,save)
    }
   }else if(action==='approve')approve(store,file,data,materials,target,save)
   else{
    let user,deleted
     if(action==='fork'){
      s=forkSession(sessions,s,target,modelId());sessions.unshift(s)
     }else if(action==='deleteSession'){
     deleted=s;sessions.splice(sessions.indexOf(s),1);s=sessions[0]
    }else if(action==='rename'){
     check(body.previous===s.title,'标题已经变化，请重新打开会话再修改')
     const title=typeof body.title==='string'?body.title.trim():''
     check(title&&[...title].length<=80&&!/[\u0000-\u001f\u007f]/.test(title),'请输入 1 至 80 个字的单行标题')
     s.title=title;s.customTitle=true
    }else if(action==='switchModel'){
     check(models.includes(body.model),'该模型未授权');s.model=body.model
     }else if(action==='edit'){
      check(target?.role==='assistant'&&!target.localReceipt&&!target.recovered,'只能修改助手版本')
      s.messages.push({role:'assistant',id:randomUUID(),parentId:target.parentId,text:text(body.text),leaf:target.leaf,manual:true,additionalSnapshot:target.additionalSnapshot??[]})
    }else if(action==='send'){
     const {ids=[],images=[],parentId=s.messages.findLast(m=>m.role==='assistant'&&!m.localReceipt&&!m.recovered)?.id}=body
     check(parentId===undefined||s.messages.some(m=>m.id===parentId&&m.role==='assistant'&&!m.localReceipt&&!m.recovered),'请选择已有回复')
     check(Array.isArray(ids)&&ids.length<=10&&ids.every(uuid))
     user={id:randomUUID(),role:'user',text:text(body.text),parentId,materials:materials.pick(ids),images:photos(images)}
     user.imageFiles=imageOriginals(body.imageFiles,images)
     if(!s.messages.length&&!s.customTitle)s.title=[...user.text.trim().replace(/\s+/g,' ')].slice(0,32).join('')
     s.messages.push(user)
    }else if(action==='retry'){
      check(target&&!target.localReceipt,'找不到要重试的消息');user=target.role==='user'?target:s.messages.find(m=>m.id===target.parentId)
    }else check(action==='new','不支持该操作')
    if(user){s.updatedAt=Date.now();delete s.error;sessions.unshift(...sessions.splice(sessions.indexOf(s),1))}
    const imported=new Map()
    try{
     if(action==='send'){
      const incoming=body.files??[]
      check(Array.isArray(incoming),'附件列表无效')
      const plain=originals(incoming.filter(f=>!f?.uploadId));let i=0
      user.files=incoming.map(f=>{
       if(!f.uploadId)return plain[i++]
       check(uploads&&uuid(f.uploadId)&&!imported.has(f.uploadId),'附件编号无效或重复')
       const {name,path}=uploads.take(account,library,f.uploadId)
       check(f.name===name,'附件名称不匹配')
       const bookId=store.importBook(account,path)
       imported.set(f.uploadId,bookId);return {name,bookId}
      })
     }
     save(store,file,data)
    }catch(error){
     for(const id of imported.values())try{store.dropBook(account,id)}catch{console.warn('原件清理失败')}
     throw error
    }
    for(const id of imported.keys())try{uploads.remove(account,library,id)}catch{console.warn('暂存等待过期清理')}
     if(deleted){
      const unused=new Set(deleted.messages.flatMap(m=>m.files||[]).map(f=>f.bookId).filter(Boolean))
      if(unused.size)for(const other of sessions)for(const m of other.messages)for(const f of m.files??[])unused.delete(f.bookId)
      for(const bookId of unused)store.dropBook(account,bookId)
     }
    if(user){
       const job={store,file,account,library,id:s.id,user:user.id,additional:[...user.additional??[]],controller:new AbortController()}
     jobs.add(job)
     respond(job,structuredClone(s),user,materials,modelId()).catch(()=>console.warn('小库回复保存失败'))
    }
   }
  }
   if(s&&['approve','undoApproved','reject'].includes(action))reconcileDrafts(s,materials)
   return {enabled,privacy:privacy(),canRename:true,canPollProgress:true,...approvedBatch&&{approvedBatch},session:view(s,active(),materials,sessions),sessions:sessions.map(({id,title,updatedAt,entries})=>{
   const stamp=updatedAt||Date.parse(entries?.at(-1)?.timestamp)
   return {id,title,...Number.isFinite(stamp)&&stamp>0&&{updatedAt:stamp}}
  })}
 }
 return {dispatch,busy:store=>store?[...jobs].some(job=>job.store===store):jobs.size>0,close(){for(const job of jobs)cancel(job)}}
}
