// 仅用于独立测试库。账号由已登录会话绑定，库由调用方绑定；请求不能提供路径或会话快照。
import {randomUUID,createHash} from 'node:crypto'
import {documents,attachmentContext} from './context79.mjs'
import {checkPhoto} from './media.mjs'

const validId=id=>typeof id==='string'&&/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id)
function check(ok,message='会话数据异常，请重新打开'){
 if(!ok)throw Error(message)
}
function textOf(text){
 check(typeof text==='string'&&text.trim()&&text.length<=20000,'请输入内容，最多两万字')
 return text
}
function photos(images){
 check(Array.isArray(images)&&images.length<=30,'每次最多附 30 张图片')
 let size=0
 for(const image of images)size+=checkPhoto(image).length
 check(size<=12*1024**2,'图片过大，请减少或缩小图片')
}
export function validateChat(data,account){
 check(validId(account)&&data?.account===account&&Array.isArray(data.sessions))
 const ids=new Set()
 for(const session of data.sessions){
  check(validId(session?.id)&&!ids.has(session.id)&&typeof session.title==='string'&&Array.isArray(session.messages))
  ids.add(session.id)
  const roles=new Map()
  for(const m of session.messages){
   check(validId(m?.id)&&!roles.has(m.id))
   textOf(m.text)
   if(m.role==='user'){
    check(!m.proposal&&(m.parentId===undefined||roles.has(m.parentId)))
     if(m.images)photos(m.images)
     if(m.files)documents(m.files)
    if(m.materials)check(Array.isArray(m.materials)&&m.materials.length<=10)
   }else check(m.role==='assistant'&&roles.get(m.parentId)==='user')
   roles.set(m.id,m.role)
  }
 }
}

// 只沿父指针上溯；手改和重生成共享同一个提问，不把兄弟版本夹带给模型。
function context(session,user){
 const index=new Map(session.messages.map(m=>[m.id,m])),rows=[]
 const named=new Set(),older=[],question=user.text.toLowerCase()
 for(let m=user;m;m=index.get(m.parentId)){
  if(rows.length>=12){
   for(const file of m.files||[]){
    const key=file.name.toLowerCase()
    if(!named.has(key)&&question.includes(key)&&older.length<8){older.push(file);named.add(key)}
   }
   continue
  }
  for(const file of m.files||[])named.add(file.name.toLowerCase())
  const {proposal,approved,approving,attachmentNote,...row}=m
  rows.unshift(row)
 }
 if(older.length)rows.at(-1).files=[...user.files||[],...older]
 const note=attachmentContext(rows,user.text)
 if(note)user.attachmentNote=note
 else delete user.attachmentNote
 return rows
}
function persist(store,file,data){
 store.commit({[file]:data},()=>validateChat(store.read(file),data.account))
}

// 先占用批准卡，避免写库成功后进程中断导致重放。状态不明时不冒充成功。
export function approve(store,file,data,materials,target,save=persist){
 check(target?.role==='assistant'&&target.proposal&&!target.approved,'没有待确认的建议')
 check(!target.approving,'上次保存结果不确定，请先查看变更记录')
 target.approving=true
 save(store,file,data)
 try{
  materials.approve(target.proposal)
 }catch(error){
  delete target.approving
  save(store,file,data)
  throw error
 }
 target.approved=true
 delete target.approving
 try{save(store,file,data)}catch{throw Error('素材已写入，确认状态记录失败，请查看变更记录')}
}

export function createChat(model){
 const enabled=typeof model==='function',jobs=new Set()
 function cancel(job){
  if(job&&jobs.delete(job)){
   clearTimeout(job.timer)
   job.controller.abort()
  }
 }
 function start(store,account,file,session,user,materials,messages,batchConfirmed){
  const job={store,account,id:session.id,controller:new AbortController()}
  const visible=messages.flatMap(m=>m.materials??[])
  jobs.add(job)
  function finish(result,error){
   if(!jobs.delete(job))return
   clearTimeout(job.timer)
   if(error)job.controller.abort()
   // 完成时重读，不能把异步等待前的整份历史覆盖回去。
   try{
    const data=store.read(file),current=data.sessions.find(s=>s.id===job.id)
    if(!current)return
    if(error)current.error=error
    else {
     const reply={id:randomUUID(),role:'assistant',text:result.text,parentId:user.id}
     if(result.proposal){
      try{
       const p=materials.prepare(result.proposal)
       check(p.action==='save'||visible.some(m=>m.scope==='mine'&&m.id===p.id&&m.version===p.version))
       reply.proposal=p
      }catch{current.error='建议无效或素材已变化，未生成确认卡；回复仍可使用'}
     }
     current.messages.push(reply)
    }
    persist(store,file,data)
   }catch{
    // 事务失败已回滚；不能让后台拒绝导致整个测试服务退出。
    console.warn('未能写入小库回复，请检查测试库后重试')
   }
  }
  const timeout=batchConfirmed?Math.min(1800000,180000+60000*Math.ceil(messages.reduce((n,m)=>n+(m.images?.length||0),0)/model.privacy.imageLimit)):180000
  job.timer=setTimeout(()=>finish(null,'等待回复超时，请重试'),timeout)
  job.timer.unref?.()
  const search=query=>{
   check(jobs.has(job),'本次对话已结束')
   const rows=materials.search(query)
   visible.push(...rows)
   return rows
  }
  Promise.resolve().then(async()=>{
   if(!jobs.has(job))return
   const result=await model({messages,signal:job.controller.signal,search,batchConfirmed})
   textOf(result?.text)
   finish(result)
  }).catch(e=>finish(null,e?.code==='NO_VISION'?'当前模型不支持图片，请改用看图模型。':'小库未能回复，请检查模型配置后重试'))
 }
 const pending=new WeakMap()
 function confirm(store,account,body,messages){
  const images=messages.reduce((n,m)=>n+(m.images?.length||0),0),limit=model.privacy?.imageLimit||30
  if(images<=limit)return false
  if(!pending.has(store))pending.set(store,new Map())
  const tickets=pending.get(store),old=tickets.get(account)
  const signature=createHash('sha256').update(JSON.stringify([body.action,body.sessionId,body.messageId,limit,messages.map(({id,...m})=>m)])).digest('hex')
  tickets.delete(account)
  if(old&&old.until>Date.now()&&old.signature===signature&&body.batchToken===old.token)return true
  const token=randomUUID(),groups=Math.ceil(images/limit)
  tickets.set(account,{signature,token,until:Date.now()+300000})
  return {confirmBatch:{token,images,groups,maxCalls:groups+2}}
 }
 function dispatch(store,account,materials,body){
  check(validId(account))
  const file=`members/${account}/data/chat.json`
  const {action,sessionId,messageId}=body
  const privacy=model?.privacy
  if(action==='privacy')return {enabled,privacy}
  if(privacy&&(action==='send'||action==='retry')){
   check(body.notice===JSON.stringify([privacy.provider,privacy.model,privacy.version]),'模型或隐私说明已变化，请刷新会话后再发送。')
  }
  const data=store.read(file,{account,sessions:[]})
  const {sessions}=data
  const active=()=>[...jobs].find(j=>j.store===store&&j.account===account)
  let session=sessionId==null?sessions[0]:sessions.find(s=>s.id===sessionId)
  if(sessionId!=null||!['list','send','new'].includes(action))check(sessionId&&session,'找不到这段会话')
  if(action==='new'||(action==='send'&&sessionId==null)){
   session={id:randomUUID(),title:'新会话',messages:[]}
   sessions.unshift(session)
  }
  if(action==='new'){
   persist(store,file,data)
   cancel(active())
  }else if(action==='stop'){
   if(active()?.id===session.id)cancel(active())
  }else if(action!=='list'){
   check(!active(),'请先停止正在进行的对话')
   const {messages}=session
   const target=messages.find(m=>m.id===messageId)
   let user
   if(action==='approve'){
    approve(store,file,data,materials,target)
   }else if(action==='edit'){
    check(target?.role==='assistant','只能修改小库回复')
    messages.push({id:randomUUID(),role:'assistant',parentId:target.parentId,text:textOf(body.text)})
   }else{
    check(enabled,'尚未配置小库模型')
    if(action==='send'){
     const {ids=[],images=[],parentId=messages.findLast(m=>m.role==='assistant')?.id}=body
     check(parentId===undefined||messages.some(m=>m.id===parentId),'找不到指定版本')
     check(Array.isArray(ids)&&ids.length<=10&&ids.every(validId),'请最多选择十条素材')
     photos(images)
     user={id:randomUUID(),role:'user',text:textOf(body.text)}
     if(parentId)user.parentId=parentId
      if(images.length)user.images=images
      if(body.files!==undefined)user.files=documents(body.files)
     if(ids.length)user.materials=materials.pick(ids)
     if(!messages.length)session.title=[...user.text.trim().replace(/\s+/gu,' ')].slice(0,32).join('')
     messages.push(user)
    }else{
     check(action==='retry'&&target,'找不到要重试的消息')
     user=target.role==='user'?target:messages.find(m=>m.id===target.parentId)
    }
   }
   if(action!=='approve'){
    const input=user&&context(session,user)
    const batch=user&&confirm(store,account,body,input)
    if(batch&&batch!==true)return batch
    delete session.error
    sessions.unshift(...sessions.splice(sessions.indexOf(session),1))
    persist(store,file,data)
    if(user)start(store,account,file,session,user,materials,input,batch)
   }
  }
  const selected=session?{...session,running:active()?.id===session.id}:null
  // 中途停止、进程退出或回复写入失败：已落盘的问题仍可重试，不保留假运行状态。
  if(selected&&!selected.running&&selected.messages.at(-1)?.role==='user'){
   selected.error??='上次回复已停止或中断，可重新生成'
  }
  return {enabled,...privacy&&{privacy},sessions:sessions.map(({id,title})=>({id,title})),session:selected}
 }
 return {dispatch,busy:()=>jobs.size>0,close(){for(const job of jobs)cancel(job)}}
}
