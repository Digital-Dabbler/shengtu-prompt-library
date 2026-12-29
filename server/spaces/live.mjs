// 站点、模型和网络均由启动方显式提供。7E 不从请求或旧数据推断运行模式。
import {createServer} from 'node:http'
import {network7d} from './network7d.mjs'
import {once} from 'node:events'
import {readFileSync} from 'node:fs'
import {join} from 'node:path'
import {asset} from '../../prototype7/model.mjs'
import {site,settings,acquire,readJson,check,put} from './site.mjs'
import {identity} from './identity.mjs'
import {invitations} from './invite7e.mjs'
import {createHandoff} from './handoff7d.mjs'
import {changes74} from './changes74.mjs'
import {openDurable} from './durable.mjs'
import {connect,categoryNames} from './service.mjs'
import {smartIntake} from './smart.mjs'
import {createChat} from './chat78.mjs'
import {createUploads} from './upload713.mjs'
import {materials} from './material78.mjs'

const actions=new Set('list mark panel detail history undo trash versions restoreVersion save delete favorite metadata prompts image preference readPreference access submissions'.split(' '))
const sharing=new Set('assignOwner transferOwner delegate rule report decide undoPublish share retry withdraw'.split(' '))
function serve(path,res,siteId,bootstrap){
 const page=path==='/'? 'panel.html':asset(path)
 let file
 if(page&&page!=='index.html')file='../../prototype7/'+page
  else if(/^\/(?:(?:markdown713|model-admin712|attachments79|partition75|sync74|client7|workspace7|live7|plans7)\.mjs|(?:chat78|pics74|collect74|bulk7|smart7|intake7|creative7|sharing7)\.(?:mjs|css))$/.test(path))file='../../prototype7'+path
 else if(/^\/extension\/spaces\/(?:reverse|adjust|samples|prompts|studio|compose|workshop|plan-editor|protect|suggest)\.mjs$/.test(path))file='../..'+path
 if(!file)return false
 let text=readFileSync(new URL(file,import.meta.url),'utf8')
  if(page==='panel.html')text=text.replace('7A 模拟侧栏','7C.1 测试侧栏').replace('<body>','<link rel="stylesheet" href="intake7.css"><link rel="stylesheet" href="smart7.css"><link rel="stylesheet" href="bulk7.css"><link rel="stylesheet" href="creative7.css"><link rel="stylesheet" href="sharing7.css"><body data-integrated data-live>')
   if(page==='panel.html')text=text.replace('<body data-integrated','<link rel="stylesheet" href="collect74.css"><link rel="stylesheet" href="pics74.css"><link rel="stylesheet" href="chat78.css"><body data-integrated')
   if(page==='panel.html'&&siteId)text=text.replace('小库 · 7C.1 测试侧栏','生图词库').replace('<body data-integrated',`<body data-site="${siteId}"${bootstrap?' data-bootstrap':''} data-integrated`)
  const type={html:'text/html',mjs:'text/javascript',css:'text/css',svg:'image/svg+xml'}[file.split('.').at(-1)]
 res.writeHead(200,{'Content-Type':type+'; charset=utf-8'});res.end(text);return true
}
async function payload(req,native){
 check(req.headers['content-type']?.split(';')[0]==='application/json','需要正确的请求格式')
 const chunks=[];let size=0
 const max=req.url==='/api'?(native?68:28):1
 for await(const chunk of req){size+=chunk.length;check(size<=max*1024*1024,'内容过大，请分批提交');chunks.push(chunk)}
 const data=JSON.parse(Buffer.concat(chunks).toString());check(data&&typeof data==='object'&&!Array.isArray(data))
  const chunk=native&&data.op==='uploadBook'&&size<=2*1024**2
  check(chunk||size<=1024*1024||data.op==='parseFile'&&!native||data.op==='chat'&&data.action==='send'&&size<=(native?68:20)*1024**2||data.op==='smart'&&size<=24*1024**2&&(data.action==='texts'||data.action==='reverseMany'||data.action==='reverse'&&size<=8*1024*1024||data.action==='groupCollect'&&size<=2*1024*1024),'内容过大，请分批提交');return data
}
// 新库初始化早于首个账号；重启时也能补齐中断的创建，不接管旧站点的空缺。
function defaultOwners(env,admin){
 if(!env.defaultAdminOwner||!admin?.admin)return
 for(const library of env.libraries){
  const file=join(library.root,'.c71-owner.json')
  if(readJson(file).owner===null)put(file,{owner:admin.id})
 }
}
function operate(store,library,user,auth,body){
 const file=join(library.root,'.c71-owner.json'),{owner}=readJson(file)
 const {op,member}=body
 const policy=store.read('submissions/policy.json',{delegate:null})
 if(op==='assignOwner'||op==='transferOwner'){
  check(user.admin,'只有管理员可以指定或转交负责人')
  if(op==='assignOwner')check(owner===null,'本库已有负责人')
  else check(owner&&member!==owner&&library.ownerVersion===body.ownerVersion,'负责人已变化，请重新选择')
  check(auth.users().some(u=>u.id===member),'没有该测试成员')
  check(member!==policy.delegate,'请先由当前负责人收回该成员的审核授权，再转交')
  put(file,{owner:member});library.ownerVersion=crypto.randomUUID();return {ok:true}
 }
 if(op==='delegate'){
  check(user.id===owner&&member!==owner&&auth.users().some(u=>u.id===member),'请由本库负责人选择其他成员')
  check(body.enabled?policy.delegate===null:policy.delegate===member,'授权已变化，请刷新后重试')
 }
 const call=connect(store,user.id,owner,'person',member,{integrated:true})
  const result=call(body)
  if(op==='history'&&body.scope==='public'){
   const names=new Map(auth.users().map(u=>[u.id,u.name]))
   for(const event of result.events)event.actor=names.get(event.actor)||'原成员'
  }
 if(op==='access'||op==='report'){
  if(user.admin&&owner===null)result.unassigned=true
  if(user.admin&&owner)Object.assign(result,{ownerId:owner,ownerVersion:library.ownerVersion})
  if(user.admin||owner===user.id){
   result.members=auth.users().map(({id,name})=>({id,name}));result.delegateId=policy.delegate
  }
 }
 return result
}
export async function startLive(config=settings(process.env)){
 return serveLibrary(config,site(config),createChat(config.chatModel),false)
}
export async function serveLibrary(config,env,chat,native,admin){
  const network=network7d(config),lan=network.bind!=='127.0.0.1'
  const releaseMode=config.release===true
  if(releaseMode)check(native&&typeof env.siteId==='string'&&/^[0-9a-f-]{36}$/.test(env.siteId),'正式站点标记不完整')
 const release=acquire(env)
 try{
  const auth=identity(env.runtime)
  for(const library of env.libraries)library.ownerVersion=crypto.randomUUID()
  const users=auth.users(),initialAdmin=users.find(u=>u.admin)
  // 只有 7C.11 及后续站点预建清单；早期演练库首次打开才创建清单。
  if(env.defaultAdminOwner!==undefined)for(const library of env.libraries){
   const {owner}=readJson(join(library.root,'.c71-owner.json'))
   check(owner===null||users.some(u=>u.id===owner),'账号文件缺失或负责人与账号不符，已停止启动。')
   if(!initialAdmin){
    const {files,books={}}=readJson(join(library.root,'.spaces.json'))
    check(!Object.keys(files).length&&!Object.keys(books).length,'账号文件缺失但库中已有资料，已停止启动。')
   }
  }
  const invites=releaseMode?invitations(env):null
  let registered=!!initialAdmin,adminId=initialAdmin?.id
  if(initialAdmin){env.sealAdmin?.(initialAdmin);defaultOwners(env,initialAdmin)}
  const handoff=releaseMode?null:createHandoff({native,lan,auth})
  if(lan)check(auth.users().some(u=>u.admin),'请先在本机注册管理员，再启用局域网')
  const uploads=native?createUploads(env.runtime):null
  let smart=smartIntake(config.analyze)
  for(const library of env.libraries)if(library!==env.current)openDurable(library.root)
   let store=openDurable(env.current.root),active=0,parsing=0
  const server=createServer(async(req,res)=>{
   res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff')
   const parent=releaseMode?'chrome-extension://liaichnoocimilefilmcambpdhllcjhd':native&&(!lan||config.testPanel74===true)?'chrome-extension://apmnhonahaoeelojhkjbbgijkfaaegba':"'none'"
   res.setHeader('Content-Security-Policy',`default-src 'self'; img-src 'self' blob: data:; style-src 'self' 'unsafe-inline'; object-src 'none'; base-uri 'none'; frame-ancestors ${parent}; form-action 'self'`)
    const json=(status,result)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(result))}
    if(server.draining)return json(503,{error:'服务正在停止'})
   const path=req.url
   if(!network.accept(req,server.address().port))return json(403,{error:'请通过当前词库服务地址访问'})
   if(path==='/register'&&lan&&!releaseMode)return json(403,{error:'仅允许在本机注册测试账号'})
   const token=req.headers.authorization?.match(/^Bearer (.+)$/)?.[1]
   const operation=path==='/api'||path==='/api/capture';if(operation)active++
   try{
    if(releaseMode&&operation&&!auth.verify(token,false))return json(401,{error:'请重新登录'})
    const get=req.method==='GET'
    if(get&&serve(path,res,releaseMode&&env.siteId,!registered&&!lan))return
    const transfer=path==='/handoff'||path==='/redeem'
    if(!(get&&path==='/session'||req.method==='POST'&&(operation||transfer||['/login','/register','/logout','/switch'].includes(path))))return json(404,{error:'没有此入口'})
    if(transfer&&!handoff)return json(403,{error:'仅本机新版服务支持免登录打开网页'})
    const body=get?{}:await payload(req,native)
    if(path==='/redeem'){
     check(Object.keys(body).length===1&&typeof body.ticket==='string','需要网页登录票据')
     const result=handoff.redeem(body,env.current.id)
     return result?json(200,result):json(401,{error:'票据已失效，请从侧栏重新打开'})
    }
    if(path==='/register'||path==='/login'){
     if(path==='/register'&&releaseMode){
      if(registered){
       if(!invites.accept(body.invite,req.socket.remoteAddress))return json(403,{error:'邀请码无效或注册已关闭。多次输错请等一分钟再试。'})
       return json(200,await auth.register(body.name,body.password,adminId))
      }
      if(lan||Object.hasOwn(body,'invite')||auth.users().length)return json(403,{error:'请先在服务器本机创建管理员'})
     }
     if(path==='/register'&&registered)check(auth.users().some(u=>u.admin),'账号记录缺失，已停止注册，请核对备份')
     const login=await auth[path.slice(1)](body.name,body.password)
     if(path==='/register'){
      registered=true;adminId=login.user.id
      if(login.user.admin)env.sealAdmin?.(login.user)
      defaultOwners(env,login.user)
     }
     return json(200,login)
    }
    const checking=native&&path==='/api'&&body?.op==='changes'
    const user=auth.verify(token,!checking)
    if(!user)return json(401,{error:'请重新登录'})
    if(path==='/logout'){auth.logout(token);return json(200,{ok:true})}
    if(path==='/switch'){
     if(!user.admin)return json(403,{error:'仅管理员可以切库'})
       check(!active&&!smart.busy()&&!chat.busy(),'有操作正在进行，请稍后再切换')
     const target=env.libraries.find(x=>x.id===body.library);check(target,'没有此测试库')
     const next=openDurable(target.root)
     env.select(target.id);store=next;handoff?.clear();return json(200,{ok:true})
    }
    const current=env.current.id,run=input=>operate(store,env.current,user,auth,input)
    if(get)return json(200,{user,current,...native&&{changes74:true},...releaseMode&&user.admin&&{memberAdmin:true},...admin&&!lan&&user.admin&&{modelAdmin:true},libraries:env.libraries.map(({id,name})=>({id,name})),categoryNames,access:run({op:'access'})})
    if(req.headers['x-library']!==current)return json(412,{error:'资源库已切换，请重新加载'})
    if(checking)return json(200,changes74(store,user.id,run({op:'access'})))
    if(path==='/handoff'){
     check(!Object.keys(body).length,'请使用空对象申请网页登录票据')
     return json(200,handoff.issue(token,current))
    }
    if(path==='/api/capture'){
     const {rawText,sourceHost=''}=body
     check(typeof sourceHost==='string'&&sourceHost.length<=253&&(!sourceHost||sourceHost.split('.').every(part=>/^[a-z0-9-]{1,63}$/i.test(part))),'来源只接受域名')
     const result=run({op:'favorite',text:rawText,webHost:sourceHost})
     return json(200,{ok:true,id:result.item.id,reused:result.reused})
    }
     if(releaseMode&&body.op==='invite'){
      if(!user.admin||user.id!==adminId)return json(403,{error:'仅管理员可管理团队邀请'})
      return json(200,invites.manage(body))
     }
     if(body.op==='modelAdmin'){
      if(lan||!admin||!user.admin)return json(403,{error:'仅本机模式管理员可管理模型'})
      if(body.action!=='get')check(!smart.busy()&&!chat.busy(),'正在处理任务，请结束后再调整或测试模型')
      return json(200,await admin.dispatch(body,settings=>{
       chat.close();chat=admin.makeChat(settings)
       smart.setAnalyzer(settings.models.length||settings.imageModel||settings.textModel?settings.analyze:null)
      }))
     }
     if(body.op==='parseFile'){
      check(!native,'新版仅在会话内按需读取原件')
      check(parsing<2,'正在读取其他文档，请稍后再试。')
      parsing++
      try{
       const {parseFile}=await import('./files79.mjs')
       return json(200,await parseFile({name:body.name,data:body.data}))
      }finally{parsing--}
     }
     if(body.op==='uploadBook'&&native)return json(200,uploads.dispatch(user.id,current,body))
     if(body.op==='chat'){
      const library=env.current, origin=store
      const internal=connect(origin,user.id,null,'person',undefined,{integrated:true,smart:true})
      const tools=materials(input=>{
       check(store===origin&&env.current.id===library.id,'资源库已切换，请重新加载')
       return input.op==='smartSave'?internal(input):operate(origin,library,user,auth,input)
      })
      return json(200,chat.dispatch(origin,user.id,tools,body,{uploads,library:current}))
     }
      if(body.op==='smart'){
      const internal=connect(store,user.id,null,'person',undefined,{integrated:true,smart:true})
      return json(200,smart.dispatch(store,user.id,internal,body))
     }
     if(!actions.has(body.op)&&!sharing.has(body.op))return json(403,{error:'测试版未开放此操作'})
    const {webHost,quick,...input}=body
     const result=run(input)
     if(body.op==='undo'&&body.scope!=='public')smart.undo(user.id,body.batch)
     return json(200,result)
   }catch(e){json(409,{error:e.code||e instanceof SyntaxError||e instanceof TypeError?'数据异常，请核对后重试':e.message})}
   finally{if(operation)active--}
  })
  server.busy=()=>!!(active||parsing||chat.busy()||smart.busy())
  server.listen(config.port,network.bind);await once(server,'listening');server.once('close',()=>{chat.close();smart.close();release()});return server
 }catch(e){release();throw e}
}
if(import.meta.main){
 const server=await startLive()
 console.log(`7C.1 独立测试库，仅本机访问 http://127.0.0.1:${server.address().port}/`)
 for(const signal of ['SIGINT','SIGTERM'])process.once(signal,()=>server.close())
}
