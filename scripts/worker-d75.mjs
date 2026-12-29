// 只由本机演练监护进程拉起；没有外部控制端口，不读取真实模型配置。
import {randomUUID} from 'node:crypto'
import {dirname,join} from 'node:path'
import {check} from '../server/spaces/site.mjs'
import {site711} from '../server/spaces/site711.mjs'
import {identity} from '../server/spaces/identity.mjs'
import {createPiChat} from '../server/spaces/chat711.mjs'
import {serveLibrary} from '../server/spaces/live.mjs'
import {config75} from './supervisor-d75.mjs'
import {startBackups} from './backup-d75.mjs'

async function main(){
 if(!process.send)throw Error('请使用 supervisor-d75.mjs 启动演练。')
 // 控制台信号可能同时发给父子进程；仅由父进程协调正常停止。
 process.on('SIGINT',()=>{})
 const [id,value]=process.argv.slice(2),port=Number(value)
 check(Number.isInteger(port)&&(port===0||port>=1024&&port<=65535&&![47823,57837].includes(port)))
 const config=config75(id),env=site711(config),users=identity(env.runtime).users()
 const chat=createPiChat({provider:'offline',models:['mock'],open:async()=>({model:{}}),buildTools:()=>[],
  async run(){const leaf=randomUUID();return {entries:[{id:leaf,parentId:null}],leaf,text:'本地演练，不调用真实模型。'}}})
 const analyze=async()=>({title:'仅限演练',prompt:'模拟反推 '+randomUUID(),terms:[]})
 const server=await serveLibrary({...config,port,analyze},env,chat,true)
 if([47823,57837].includes(server.address().port)){
  server.close();throw Error('临时端口与保留端口重合，请用原编号重启。')
 }
 serveWorker(server,env,()=>startBackups(config,join(dirname(config.base),'backups')),users.length===0)
}

export function serveWorker(server,env,createBackups,empty){
 let backups,closing=false,requests=0
 try{backups=createBackups()}
 catch(e){server.close();throw e}
 server.prependListener('request',(_req,res)=>{
  if(server.draining)return
  requests++;res.once('close',()=>requests--)
 })
 function stop(){
  if(closing)return
  if(requests||server.busy()){
   if(process.connected)process.send({type:'busy'})
   else setTimeout(stop,100)
   return
  }
  closing=true;server.draining=true;backups.stop()
  // 尚未发送完整请求头的连接无须占用站点数分钟。
  setTimeout(()=>server.closeAllConnections(),3000).unref()
  server.close(()=>{if(process.connected)process.disconnect()})
 }
 process.on('message',action=>{
  if(action==='stop')return stop()
  if(action==='backup'&&!closing){
   try{
    check(!requests&&!server.busy()&&identity(env.runtime).users().length>0)
    process.send({type:'backup',result:backups.manual()})
   }catch{process.send({type:'backup',error:'备份未完成，请先注册测试账号、等待任务完成，并检查目录和可用空间。'})}
  }
 })
 function orphan(){
  if(closing||server.draining)return
  // 监护丢失：拒绝新工作，三秒后断开在途 HTTP；本进程超时退出可能中断模型任务，不自动重发。
  server.draining=true;backups.stop()
  setTimeout(()=>server.closeAllConnections(),3000).unref()
  setTimeout(()=>process.exit(1),10000).unref()
  stop()
 }
 process.once('disconnect',orphan)
 if(!process.connected)return orphan()
 process.send({type:'ready',port:server.address().port,empty})
}
if(import.meta.main)main().catch(e=>{
 const error=e.code==='EADDRINUSE'?'启动失败：原端口已被占用，请检查原服务。':
  e.message.startsWith('账号文件缺失')?e.message:'启动失败：请检查站点完整性、备份目录与实例占用。'
 if(process.connected)process.send({type:'failed',error},()=>{if(process.connected)process.disconnect()})
 else console.error(error)
 process.exitCode=1
})
