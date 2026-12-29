// 独立 PowerShell 中运行 node scripts/supervisor-d75.mjs init 或 start 六位编号。
// 仅限 7D.5 本地演练；不注册系统服务、不代替正式启动脚本。
import {fork} from 'node:child_process'
import {EventEmitter,once} from 'node:events'
import {lstatSync,mkdtempSync,readFileSync,writeFileSync} from 'node:fs'
import {createServer} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createInterface} from 'node:readline'
import {check} from '../server/spaces/site.mjs'
import {init711} from '../server/spaces/site711.mjs'
import {checkLocation} from '../server/spaces/storage.mjs'

export function prepare75(){
 const dir=mkdtempSync(join(tmpdir(),'swc-pi711-'))
 init711({base:join(dir,'swc-pi711'),port:0})
 writeFileSync(join(dir,'.d75'),'offline-75',{flag:'wx',flush:true,mode:0o600})
 return dir.slice(-6)
}
export function config75(id){
 check(typeof id==='string'&&/^\w{6}$/.test(id),'需要六位 7D.5 演练编号')
 const dir=join(tmpdir(),'swc-pi711-'+id),marker=join(dir,'.d75')
 checkLocation(dir,{parent:true})
 const stamp=lstatSync(marker,{throwIfNoEntry:false})
 check(stamp?.isFile()&&stamp.nlink===1&&readFileSync(marker,'utf8')==='offline-75'&&
  !lstatSync(join(dir,'.d74'),{throwIfNoEntry:false}),'不是独立的 7D.5 模拟站点')
 return {base:join(dir,'swc-pi711'),port:0}
}

// 进程退出时由系统释放；涵盖子进程恢复的空窗，不传送命令或站点数据。
async function guard(id){
 const name='swc-d75-'+id.toLowerCase()
 const socket=process.platform==='win32'?'\\\\.\\pipe\\'+name:join(tmpdir(),name+'.sock')
 const lock=createServer(client=>client.destroy())
 lock.listen(socket)
 try{await once(lock,'listening')}
 catch(e){throw Error(e.code==='EADDRINUSE'?'该演练站点正在运行':'不能独占演练站点，请核对本机权限')}
 return lock
}

export async function supervise75(id){
 config75(id)
 return superviseWorker({id,workerUrl:new URL('./worker-d75.mjs',import.meta.url),args(port){
  config75(id)
  return [id,String(port)]
 }})
}

// 正式候选与演练共用进程监护，不共用站点、工作进程入口或外部控制通道。
export async function superviseWorker({id,workerUrl,args,bind='127.0.0.1'}){
 const lock=await guard(id),app=new EventEmitter(),first=Promise.withResolvers(),end=Promise.withResolvers()
 let worker,port=0,restarts=0,ready=false,stopping=false,finished=false,timer,manual
 function finish(reason){
  if(finished)return
  finished=true;clearTimeout(timer)
  lock.close(()=>end.resolve({reason,restarts}))
 }
 function launch(){
  let error='工作进程启动失败，请检查站点完整性和占用情况。'
  try{
   worker=fork(workerUrl,args(port),{
    // Windows 默认会在父进程退出时强杀子进程。独立进程组允许工作进程在 IPC 断开后收尾。
    execArgv:[],stdio:['ignore','ignore','inherit','ipc'],windowsHide:true,detached:process.platform==='win32'
   })
  }catch{first.reject(Error(error));finish('failed');return}
  worker.on('message',msg=>{
   if(msg.type==='ready'){
    ready=true;port=msg.port
    Object.assign(app,{pid:worker.pid,origin:`http://${bind}:${port}`,empty:msg.empty})
    if(stopping){worker.send('stop');return}
    if(restarts)app.emit('restarted');else first.resolve(app)
   }else if(msg.type==='failed')error=msg.error
   else if(msg.type==='busy'){
    const request=stopping;stopping=false;request?.reject(Error('仍有操作正在进行，请完成后再停止。'))
   }else if(msg.type==='backup'){
    if(msg.error)manual?.reject(Error(msg.error));else manual?.resolve(msg.result)
    manual=null
   }
  })
  worker.on('error',()=>{error='工作进程启动失败，请检查 Node 环境。'})
  worker.once('close',code=>{
   const started=ready
   worker=null;ready=false;app.pid=null
   manual?.reject(Error('备份未确认完成，请核对恢复点。'));manual=null
   if(stopping){finish(code===0?'stopped':'interrupted');return}
   if(!started){first.reject(Error(error));app.emit('failed',error);finish('failed');return}
   if(restarts===3){finish('limit');return}
   timer=setTimeout(launch,250*2**restarts++)
   app.emit('recovering',restarts)
  })
  app.emit('starting')
 }
 app.done=end.promise
 app.stop=async()=>{
  if(finished)return app.done
  if(!worker){finish('stopped');return app.done}
  if(!stopping){
   stopping=Promise.withResolvers()
   app.done.then(stopping.resolve)
   if(ready&&worker.connected)worker.send('stop')
  }
  return stopping.promise
 }
 app.manual=async()=>{
  check(ready&&!stopping&&!manual&&worker.connected,'正在恢复、备份或停止，请稍后再试')
  manual=Promise.withResolvers();worker.send('backup');return manual.promise
 }
 launch()
 try{return await first.promise}catch(e){await app.done;throw e}
}

async function main(){
 const args=process.argv.slice(2)
 check(args.length===1&&args[0]==='init'||args.length===2&&args[0]==='start','请选择 init 或 start 六位编号')
 const id=args[0]==='init'?prepare75():args[1]
 console.log('7D.5 临时模拟站点，编号：'+id)
 const app=await supervise75(id)
 console.log(`仅限模拟资料：${app.origin}/ ${app.empty?'请先在本机注册测试管理员。':''}`)
 console.log('保持终端打开。输入 backup 固定恢复点，stop 安全停止。')
 app.on('restarted',()=>console.log('工作进程异常退出，已恢复：'+app.origin))
 app.on('failed',error=>console.error(error))
 const input=createInterface({input:process.stdin})
 const stop=()=>app.stop().catch(e=>console.warn(e.message))
 input.on('line',line=>{
  if(line.trim()==='stop')return stop()
  if(line.trim()==='backup')return app.manual().then(r=>console.log('已固定恢复点：'+r.id),e=>console.warn(e.message))
  console.log('请输入 backup 或 stop。')
 })
 input.on('SIGINT',stop);process.on('SIGINT',stop);process.on('SIGTERM',stop)
 const {reason}=await app.done
 input.close()
 if(reason!=='stopped')throw Error('服务异常停止；请核对原站点后用原编号启动，不要重新初始化。')
 console.log('模拟服务已停止。')
}
if(import.meta.main)main().catch(e=>{console.error(e.message);process.exitCode=1})
