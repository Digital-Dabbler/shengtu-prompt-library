// 仅本机管理，不开放 HTTP 控制接口，不查杀监听端口的其他进程。
import {randomBytes,randomUUID} from 'node:crypto'
import {once} from 'node:events'
import {lstatSync,unlinkSync} from 'node:fs'
import {createServer,createConnection} from 'node:net'
import {join,dirname} from 'node:path'
import {tmpdir,networkInterfaces} from 'node:os'
import {check,put,readJson} from '../server/spaces/site.mjs'
import {site7e,validate7e} from '../server/spaces/site7e.mjs'
import {network7d} from '../server/spaces/network7d.mjs'
import {checkLocation} from '../server/spaces/storage.mjs'
import {identity} from '../server/spaces/identity.mjs'
import {superviseWorker} from './supervisor-d75.mjs'

const local='127.0.0.1',actions=new Set(['status','backup','stop'])
const channel=id=>process.platform==='win32'?`\\\\.\\pipe\\swc-e7-${id}`:join(tmpdir(),`swc-e7-${id}.sock`)
const controlFile=config=>join(config.base,'runtime','control-e7.json')
const stat=path=>lstatSync(path,{throwIfNoEntry:false})
function metadata(file,siteId){
 if(!stat(file))return null
 const info=readJson(file)
 check(info.siteId===siteId&&typeof info.id==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(info.id)&&
  typeof info.secret==='string'&&/^[a-f0-9]{64}$/.test(info.secret),'本机管理记录异常')
 return info
}
export function address7e(config){
 const {bind}=network7d(config)
 if(bind!==local){
  check(config.port===47823,'演练只能使用本机地址')
  check(Object.values(networkInterfaces()).flat().some(ip=>ip.family==='IPv4'&&!ip.internal&&ip.address===bind),'请指定本机实际使用的单个私网地址')
  check(identity(site7e(config).runtime).users().some(user=>user.admin),'请先在本机注册管理员')
 }
 return bind
}
// 只接受单行小消息。管道名和控制凭证每次启动重新生成，既不暴露给网页也不进入备份。
function receive(socket,consume){
 socket.setEncoding('utf8')
 let input='',done=false
 socket.on('data',chunk=>{
  if(done)return
  input+=chunk
  if(input.length>2048)return socket.destroy()
  if(!input.includes('\n'))return
  done=true
  try{consume(JSON.parse(input))}catch{socket.destroy()}
 })
}
export async function control7e(config,action){
 check(actions.has(action),'不支持的控制操作')
 const parent=validate7e(config);checkLocation(dirname(controlFile(config)),{parent:true})
 // 原库丢失或损坏时仍须允许本机安全停机；使用独立父标记而不是依赖完整的库。
 const siteId=readJson(join(parent,'.swc-team7-root.json')).ids[0]
 const info=metadata(controlFile(config),siteId)
 const offline=()=>{check(action!=='backup','站点未运行，不能备份');return {running:false}}
 if(!info)return offline()
 const socket=createConnection(channel(info.id))
 try{
  const result=Promise.withResolvers()
  socket.setTimeout(120000,()=>socket.destroy(Error('控制请求超时，请先核对实际状态')))
  socket.once('error',result.reject)
  socket.once('close',()=>result.reject(Error('本机管理连接已关闭，请核对站点状态')))
  receive(socket,result.resolve)
  socket.once('connect',()=>socket.write(JSON.stringify({action,siteId,secret:info.secret})+'\n'))
  const reply=await result.promise
  check(reply.ok===true,reply.error||'管理请求被拒绝')
  return reply.data
 }catch(e){
  if(['ENOENT','ECONNREFUSED'].includes(e.code))return offline()
  throw e
 }finally{socket.destroy()}
}

export async function supervise7e(config){
 const {siteId}=site7e(config),bind=address7e(config),file=controlFile(config)
 metadata(file,siteId)
 const app=await superviseWorker({id:'team-'+siteId,bind,workerUrl:new URL('./worker-e7.mjs',import.meta.url),
  args(port){return [config.port===0?dirname(config.base):'installed',bind,String(port)]}})
 const info={siteId,id:randomUUID(),secret:randomBytes(32).toString('hex')}
 app.channel=channel(info.id)
 const listener=createServer(socket=>{
  socket.on('error',()=>{});socket.setTimeout(3000,()=>socket.destroy())
  const reply=msg=>socket.end(JSON.stringify(msg)+'\n')
  receive(socket,async msg=>{
   if(!msg||msg.siteId!==siteId||msg.secret!==info.secret||!actions.has(msg.action))return reply({ok:false})
   socket.setTimeout(0)
   try{
    let data
    if(msg.action==='backup')data=await app.manual()
    else if(msg.action==='stop'){
     const result=await app.stop();check(result.reason==='stopped','工作进程意外中断，请核对服务状态')
     data={running:false}
    }else data={running:true,origin:app.origin,recovering:!app.pid}
    reply({ok:true,data})
   }catch(e){reply({ok:false,error:e.message})}
  })
 })
 const done=app.done
 let finished=false
 done.then(()=>{
  finished=true;listener.close()
  try{if(metadata(file,siteId)?.id===info.id)unlinkSync(file)}catch{console.warn('本机控制记录异常，请核对服务状态。')}
 })
 try{
  listener.listen(app.channel);await once(listener,'listening')
  check(!finished,'工作进程已退出')
  metadata(file,siteId);put(file,info)
  return app
 }catch(e){await app.stop();throw e}
}
