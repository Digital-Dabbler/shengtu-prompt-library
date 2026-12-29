// Pi 原生树是模型上下文的唯一来源。界面消息只是可显示的版本、原件和批准卡。
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {originals} from './original711.mjs'
import {originalImage} from './photo72.mjs'
import {checkPhoto} from './media.mjs'
import {approve} from './chat78.mjs'
import {finishTurn} from './finish75.mjs'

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
  for(const m of s.messages){
   check(uuid(m?.id)&&!roles.has(m.id));text(m.text)
   if(m.role==='user'){
    check(!m.proposal&&(!m.parentId||roles.has(m.parentId)))
    if(m.images)photos(m.images)
    if(m.imageFiles!==undefined)imageOriginals(m.imageFiles,m.images)
    if(m.files){
     originals(m.files.filter(f=>!f.bookId))
     for(const f of m.files)if(f.bookId)check(uuid(f.bookId)&&typeof f.name==='string'&&/\.xlsx$/i.test(f.name))
    }
   }else check(m.role==='assistant'&&roles.get(m.parentId)==='user'&&tree.has(m.leaf))
   roles.set(m.id,m.role)
  }
 }
}
function save(store,file,data){
 validatePi(data,data.account)
 store.commit({[file]:data},()=>validatePi(store.read(file),data.account))
}
function branch(session,user){
 const index=new Map(session.messages.map(m=>[m.id,m])),path=[]
 for(let m=user;m;m=index.get(m.parentId))path.unshift(m)
 return path
}
function view(session,job){
 if(!session)return null
 const running=job?.id===session.id
 const progress=running&&job.progress&&(job.progress.state==='active'||Date.now()-job.progressAt<4500)?job.progress:null
 const messages=session.messages.map(({leaf,files,imageFiles,...m})=>({...m,...files&&{files:files.map(({name})=>({name}))}}))
 const error=session.error||(!running&&messages.at(-1)?.role==='user'?'回复已停止或中断，可重新生成':undefined)
 return {id:session.id,title:session.title,messages,running,error,...progress&&{progress:{...progress}}}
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
  let root,result,proposal,failure,opened
  try{
   const {runtime,model}=opened=await open(modelId,signal)
   signal.throwIfAborted()
   const path=branch(session,user),parent=path.at(-2)
   const files=path.flatMap(m=>m.files||[]).map(f=>f.bookId?{name:f.name,bookPath:store.bookPath(job.account,f.bookId)}:f),images=path.flatMap(m=>m.images||[])
   if(images.length&&!model.input?.includes('image'))throw Object.assign(Error(),{code:'NO_VISION'})
   const visible=path.flatMap(m=>m.materials||[])
   function permit(fn){return arg=>{signal.throwIfAborted();const rows=fn(arg);visible.push(...rows);return rows}}
   const tools=buildTools({files,images,original:index=>originalImage(path,index),
    query:args=>{signal.throwIfAborted();const page=materials.query(args);visible.push(...page.items);return page},
    vision:model.input?.includes('image')===true,workspace:session.workspace,search:permit(materials.search),pick:permit(materials.pick),propose(raw){
    signal.throwIfAborted()
    const incoming=Array.isArray(raw)?raw:[raw],items=proposal?.items??[]
    check(incoming.length&&incoming.length+items.length<=100,'一次批准最多 100 项')
    const prepared=incoming.map(item=>{
     const p=(materials.prepareItem??materials.prepare)(item)
     check(['save','undo','restore'].includes(p.action)||visible.some(m=>m.scope==='mine'&&m.id===p.id&&m.version===p.version),'请先查看本人素材')
     return p
    })
    const all=items.concat(prepared)
    check(all.length===1||!all.some(p=>p.action==='undo'),'撤销须单独提交')
    proposal=materials.approveItems?{action:'batch',items:all}:prepared[0]
    return '已生成建议，等待本人批准，尚未写入'
   }})
   root=mkdtempSync(join(tmpdir(),'xiaoku711-'))
   const prompt=JSON.stringify({text:user.text,materials:user.materials,files:files.map(f=>f.name),images:images.length,manualParent:parent?.manual?parent.text:undefined,additional:user.additional})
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
   failure=({PI_BUDGET:'已达本轮模型调用上限，未自动重试',NO_VISION:'当前模型不支持图片，请切换模型'})[e?.code]||'小库未能回复，请检查独立模型配置后重试'
  }finally{
   job.ended=true;job.controls=undefined
   try{await opened?.runtime?.dispose?.()}catch{console.warn('独立模型关闭失败')}
   if(root)try{rmSync(root,{recursive:true,force:true})}catch{console.warn('小库临时目录未能清理')}
  }
  const wait=finishTurn(store);if(wait)await wait
  if(!jobs.delete(job))return
  const data=store.read(file),current=data.sessions.find(s=>s.id===session.id)
  if(!current)return
  if(failure)current.error=failure
  else{
   current.entries=result.entries;current.workspace=session.workspace
   current.messages.push({role:'assistant',id:randomUUID(),parentId:user.id,text:result.text,leaf:result.leaf,calls:result.calls,...proposal&&{proposal}})
  }
  save(store,file,data)
 }
 function dispatch(store,account,materials,body,{uploads,library}={}){
  check(uuid(account))
  const file=`members/${account}/data/pi711.json`,data=store.read(file,{account,sessions:[]})
  const {action,sessionId,messageId}=body,{sessions}=data
  let s=sessionId==null?sessions[0]:sessions.find(row=>row.id===sessionId)
  const active=()=>[...jobs].find(j=>j.store===store&&j.account===account)
  const modelId=()=>models.includes(s?.model)?s.model:models.find(m=>m===`qwen-token-plan-individual-cn/${s?.model}`)??models[0]
  const privacy=()=>{
   const model=modelId(),platform=model?.includes('/')?model.split('/')[0]:provider
   const endpoint=platform==='custom'?config.customOrigin:undefined
   return {native:true,version:endpoint?`2:${endpoint}:${config.configRevision??''}`:2,provider:platform,models,model,endpoint}
  }
  if(action==='privacy')return {enabled,privacy:privacy()}
  if(sessionId!=null||!['list','new','send'].includes(action))check(sessionId&&s,'找不到这段会话')
  if(action==='new'||(action==='send'&&sessionId==null)){
   s={id:randomUUID(),title:'新会话',updatedAt:Date.now(),model:modelId(),messages:[],entries:[],workspace:{}}
   sessions.unshift(s)
  }
  const target=s?.messages.find(m=>m.id===messageId)
  let approvedBatch
  if(['send','retry','steer'].includes(action)){
   check(enabled,'尚未配置小库独立模型')
   const p=privacy()
   check(body.notice===JSON.stringify([p.provider,p.model,p.version]),'模型或隐私说明已变化，请重新确认')
  }
  if(action==='stop'){
   if(active()?.id===s.id)cancel(active())
  }else if(action==='steer'){
   const job=active();check(job?.id===s.id&&job.controls,'当前尚不能追加，请稍后再试')
   const add=text(body.text),user=s.messages.find(m=>m.id===job.user)
   ;(user.additional??=[]).push(add)
   save(store,file,data)
   Promise.resolve(job.controls.steer(add)).catch(()=>cancel(job))
  }else if(action!=='list'){
   check(!active(),'请先停止正在进行的对话')
   if(['approve','reject','undoApproved'].includes(action)&&target?.proposal?.action==='batch'){
    check(target.role==='assistant'&&!target.approving&&!target.rejected&&!target.undone,'没有可处理的建议')
    if(action==='undoApproved'){
     check(target.approved&&uuid(target.approvedBatch),'本次操作不能撤销')
     materials.undoBatch(target.approvedBatch)
     target.undone=true
     save(store,file,data)
    }else if(action==='reject'){
     check(!target.approved,'建议已经执行')
     target.rejected=true
     save(store,file,data)
    }else{
     const {items}=target.proposal,{selected}=body
     check(Array.isArray(selected)&&selected.length&&selected.length<=items.length&&new Set(selected).size===selected.length&&selected.every(i=>Number.isInteger(i)&&i>=0&&i<items.length),'请重新选择待批准的项目')
     approve(store,file,data,{approve(){
      const result=materials.approveItems(items.filter((_,i)=>selected.includes(i)))
      target.selected=selected
      if(result.undoable)approvedBatch=target.approvedBatch=result.batch
     }},target,save)
    }
   }else if(action==='approve')approve(store,file,data,materials,target,save)
   else{
    let user,deleted
    if(action==='deleteSession'){
     deleted=s;sessions.splice(sessions.indexOf(s),1);s=sessions[0]
    }else if(action==='rename'){
     check(body.previous===s.title,'标题已经变化，请重新打开会话再修改')
     const title=typeof body.title==='string'?body.title.trim():''
     check(title&&[...title].length<=80&&!/[\u0000-\u001f\u007f]/.test(title),'请输入 1 至 80 个字的单行标题')
     s.title=title;s.customTitle=true
    }else if(action==='switchModel'){
     check(models.includes(body.model),'该模型未授权');s.model=body.model
    }else if(action==='edit'){
     check(target?.role==='assistant','只能修改助手版本')
     s.messages.push({role:'assistant',id:randomUUID(),parentId:target.parentId,text:text(body.text),leaf:target.leaf,manual:true})
    }else if(action==='send'){
     const {ids=[],images=[],parentId=s.messages.findLast(m=>m.role==='assistant')?.id}=body
     check(parentId===undefined||s.messages.some(m=>m.id===parentId&&m.role==='assistant'),'请选择已有回复')
     check(Array.isArray(ids)&&ids.length<=10&&ids.every(uuid))
     user={id:randomUUID(),role:'user',text:text(body.text),parentId,materials:materials.pick(ids),images:photos(images)}
     user.imageFiles=imageOriginals(body.imageFiles,images)
     if(!s.messages.length&&!s.customTitle)s.title=[...user.text.trim().replace(/\s+/g,' ')].slice(0,32).join('')
     s.messages.push(user)
    }else if(action==='retry'){
     check(target,'找不到要重试的消息');user=target.role==='user'?target:s.messages.find(m=>m.id===target.parentId)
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
    if(deleted)for(const f of deleted.messages.flatMap(m=>m.files||[]))if(f.bookId)store.dropBook(account,f.bookId)
    if(user){
     const job={store,file,account,id:s.id,user:user.id,controller:new AbortController()}
     jobs.add(job)
     respond(job,structuredClone(s),user,materials,modelId()).catch(()=>console.warn('小库回复保存失败'))
    }
   }
  }
  return {enabled,privacy:privacy(),canRename:true,...approvedBatch&&{approvedBatch},session:view(s,active()),sessions:sessions.map(({id,title,updatedAt,entries})=>{
   const stamp=updatedAt||Date.parse(entries?.at(-1)?.timestamp)
   return {id,title,...Number.isFinite(stamp)&&stamp>0&&{updatedAt:stamp}}
  })}
 }
 return {dispatch,busy:()=>jobs.size>0,close(){for(const job of jobs)cancel(job)}}
}
