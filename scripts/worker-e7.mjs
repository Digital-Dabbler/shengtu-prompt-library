// 仅由本机 7E 监护启动。用户目录和演练目录分别重新验证，不从命令行接受模型或密钥。
import {check} from '../server/spaces/site.mjs'
import {site7e,config7e} from '../server/spaces/site7e.mjs'
import {identity} from '../server/spaces/identity.mjs'
import {createPiChat} from '../server/spaces/chat711.mjs'
import {serveLibrary} from '../server/spaces/live.mjs'
import {startBackups7e} from './backup-e7.mjs'
import {serveWorker} from './worker-d75.mjs'

async function main(){
 const [parent,bind,value]=process.argv.slice(2),port=Number(value)
 check(process.send&&process.argv.length===5&&parent,'请通过团队站点监护启动')
 const config=parent==='installed'?config7e():config7e(parent)
 const env=site7e(config),empty=identity(env.runtime).users().length===0
 check(!empty||bind==='127.0.0.1','请先在本机注册管理员')
 process.on('SIGINT',()=>{}) // 控制台信号由监护统一协调
 let server
 if(config.port===0){
  check(bind==='127.0.0.1'&&Number.isInteger(port)&&(port===0||port>=1024&&port<=65535&&![47823,57837].includes(port)))
  const chat=createPiChat({provider:'offline',models:[],buildTools:()=>[]})
  server=await serveLibrary({...config,port},env,chat,true)
  if([47823,57837].includes(server.address().port)){
   server.close();throw Error('试运行端口冲突')
  }
 }else{
  check(config.port===47823&&[0,47823].includes(port))
  const {startLive711}=await import('../server/spaces/live711.mjs')
  server=await startLive711({...config,lanAddress:bind})
 }
 serveWorker(server,env,()=>startBackups7e(config),empty)
}
if(import.meta.main)main().catch(e=>{
 const error=e.code==='EADDRINUSE'?'端口已占用，原服务未停止。':
  e.code==='EADDRNOTAVAIL'?'所选地址不属于当前电脑。':
  '启动失败，请核对管理员、模型授权、站点完整性与目录占用。'
 process.exitCode=1
 if(process.connected)process.send({type:'failed',error},()=>{if(process.connected)process.disconnect()})
 else console.error(error)
})
