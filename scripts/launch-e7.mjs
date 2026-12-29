// 仅指向独立站点。init 单独执行，常规启动和重启不会创建空库或调用旧版脚本。
import {config7e,init7e,site7e} from '../server/spaces/site7e.mjs'
import {check,put,readJson} from '../server/spaces/site.mjs'
import {lstatSync} from 'node:fs'
import {join} from 'node:path'
import {address7e,control7e,supervise7e} from './supervisor-e7.mjs'

export async function launch7e(args,config=config7e()){
 const [action,value]=args
 check(args.length===1||args.length===2&&value&&['init','start','restart'].includes(action),'请使用 init、start、restart、status、backup 或 stop')
 if(action==='init'){
  check(!value||value==='--inherit-vault','仅接受 --inherit-vault 继承同机已加密模型设置')
  const options={inheritVault:!!value}
  if(value&&config.port===47823){
   const {modelAdmin}=await import('../server/spaces/admin712.mjs')
   options.validateSettings=saved=>modelAdmin({read:()=>saved})
  }
  init7e(config,options);return {created:true}
 }
 if(['status','stop','backup'].includes(action))return control7e(config,action)
 check(['start','restart'].includes(action),'不支持的启动命令')
 const env=site7e(config),addressFile=join(env.runtime,'address-e7.json')
 let address=value
 if(value==='--saved'){
  address='127.0.0.1'
  if(lstatSync(addressFile,{throwIfNoEntry:false})){
   const saved=readJson(addressFile)
   check(saved.siteId===env.siteId&&typeof saved.address==='string','保存的地址与本站不匹配')
   address=saved.address
  }
 }
 const current=action==='restart'?await control7e(config,'status'):null
 const next={...config,lanAddress:address??(current?.running?new URL(current.origin).hostname:'127.0.0.1')}
 address7e(next) // 先验证新地址，不能因参数错误打断现有服务。
 if(current?.running)await control7e(config,'stop')
 const app=await supervise7e(next)
 if(value&&value!=='--saved'){
  try{put(addressFile,{siteId:env.siteId,address:next.lanAddress})}
  catch{console.warn('已启动，但未能保存新地址；下次启动前请核对。')}
 }
 return app
}

async function main(args){
 const result=await launch7e(args)
 if(args[0]==='init')return console.log('新团队站点已创建。请先用 start 在本机注册管理员。')
 if(args[0]==='backup')return console.log('已固定恢复点：'+result.id)
 if(!result.done)return console.log(result.running?(result.recovering?'恢复中 ':'运行中 ')+result.origin+'/':'未运行')
 console.log('运行中 '+result.origin+'/'+(result.empty?' 请先在本机注册管理员。':''))
 result.on('restarted',()=>console.log('工作进程已恢复：'+result.origin))
 result.on('failed',message=>console.error(message))
 const stop=()=>result.stop().catch(e=>console.warn(e.message))
 process.on('SIGINT',stop);process.on('SIGTERM',stop)
 const {reason}=await result.done
 if(reason!=='stopped')throw Error('工作进程异常停止，请检查站点和端口后重启，勿重新初始化。')
 console.log('服务已停止。')
}
if(import.meta.main)main(process.argv.slice(2)).catch(e=>{
 console.error(e.code||e instanceof SyntaxError?'未能完成，请检查站点、文件权限和运行环境。':e.message)
 process.exitCode=1
})
