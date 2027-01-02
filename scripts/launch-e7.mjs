// 仅指向独立站点。首次启动自动准备运行依赖和本机站点；已有站点只校验，绝不重建或覆盖。
import {config7e,init7e,migrate7e,site7e} from '../server/spaces/site7e.mjs'
import {check,put,readJson} from '../server/spaces/site.mjs'
import {identity} from '../server/spaces/identity.mjs'
import {execFileSync} from 'node:child_process'
import {createSocket} from 'node:dgram'
import {existsSync,lstatSync,readdirSync,renameSync} from 'node:fs'
import {networkInterfaces} from 'node:os'
import {dirname,join,resolve} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {address7e,control7e,supervise7e} from './supervisor-e7.mjs'

const verifiedNode='24.20',rootMarker='.swc-team7-root.json',siteMarker='.swc-team7.json'
const sdk=join(fileURLToPath(new URL('../',import.meta.url)),'server','pi-sdk')

// 版本不符只提示、不阻断：先按现有环境尝试，失败时也能看到真实原因。
export function nodeNotice(version=process.versions.node){
 const [major,minor]=version.split('.').map(Number),[wantMajor,wantMinor]=verifiedNode.split('.').map(Number)
 if(major===wantMajor&&minor===wantMinor)return null
 return `当前 Node.js v${version}，项目按 v${verifiedNode} 验证。先按当前版本继续启动；若启动后出现异常，请安装 v${verifiedNode} 后重试。`
}

// 代理、VPN、虚拟机网卡不能让同事访问，必须排除；有线优先，其次无线。
const virtualInterface=/^(?:tun|tap|utun|vpn|vethernet|vmware|virtualbox|hyper-?v|wsl|docker|br-|veth|tailscale|zerotier|nordlynx|wireguard|openvpn|clash|sing-?box|npcap|loopback)/i
const wiredInterface=/以太网|ethernet|^eth/i,wirelessInterface=/wlan|wi-?fi|无线|wifi/i
const privateIPv4=address=>{
 const parts=typeof address==='string'?address.split('.'):[]
 if(parts.length!==4||!parts.every(x=>String(Number(x))===x&&Number(x)<256))return false
 const [a,b]=parts.map(Number)
 return a===10||a===192&&b===168||a===172&&b>=16&&b<=31
}
export function pickLanAddress({probe,targets}){
 const usable=targets.filter(item=>!virtualInterface.test(item.name)&&privateIPv4(item.address))
 if(probe&&usable.some(item=>item.address===probe))return probe
 const wired=usable.find(item=>wiredInterface.test(item.name))
 return (wired??usable.find(item=>wirelessInterface.test(item.name))??usable[0])?.address??null
}
export async function detectLanAddress({probe,interfaces=networkInterfaces()}={}){
 const targets=Object.entries(interfaces).flatMap(([name,list])=>(list??[])
  .filter(ip=>ip&&(ip.family==='IPv4'||ip.family===4)&&!ip.internal).map(ip=>({name,address:ip.address})))
 const found=probe!==undefined?probe:await new Promise(resolve=>{
  const socket=createSocket('udp4')
  let settled=false
  const done=value=>{if(settled)return;settled=true;try{socket.close()}catch{};resolve(value)}
  socket.once('error',()=>done(null))
  // 只借系统选路，不真正发包。
  socket.connect(53,'223.5.5.5',()=>{const {address}=socket.address();done(typeof address==='string'?address:null)})
  setTimeout(()=>done(null),1500).unref()
 })
 return pickLanAddress({probe:found,targets})
}
// 保存的地址可能因换网络或换网线失效；失效时重新检测，不要求用户手动处理。
export function hasLocalAddress(address,interfaces=networkInterfaces()){
 return Object.values(interfaces).flat().some(ip=>ip&&(ip.family==='IPv4'||ip.family===4)&&ip.address===address)
}
// 手动指定过的地址保持不动；自动选的每次按当前主用网卡复核，换网络自动跟上。
export function resolveAddress({saved,detected,local}){
 if(saved&&saved.auto===false&&local(saved.address))return saved.address
 if(detected)return detected
 if(saved&&local(saved.address))return saved.address
 return '127.0.0.1'
}

// Windows 不允许直接启动 .cmd（会报 EINVAL），统一用当前 node 运行 npm 自带入口。
export function npmEntry(){
 const cli=join(dirname(process.execPath),'node_modules','npm','bin','npm-cli.js')
 check(existsSync(cli),`找不到 npm，请重新安装 Node.js v${verifiedNode} 后再启动`)
 return {file:process.execPath,args:[cli]}
}

// 依赖不进 Git：克隆或首次部署时自动安装，已安装则跳过。
export async function ensureDependencies({base=sdk,run=execFileSync,log=console.log}={}){
 const marker=join(base,'node_modules','@earendil-works','pi-coding-agent','package.json')
 if(existsSync(marker))return false
 const {file,args}=npmEntry()
 log('正在安装运行依赖（首次使用需要联网，通常 1-3 分钟，请勿关闭窗口）…')
 try{run(file,[...args,'ci','--ignore-scripts'],{cwd:base,stdio:'inherit'})}
 catch(e){
  throw Error('运行依赖安装失败（'+(e.status??e.code??'未知原因')+'），请检查网络后重新双击启动。')
 }
 if(!existsSync(marker))throw Error('运行依赖安装未完成，请检查网络和 npm 后重新双击启动。')
 log('运行依赖已安装。')
 return true
}

// 只在本机正式数据区补建缺失的站点。站点已在只做校验；不完整痕迹改名保留，不直接删除。
function ensureSite(config,log){
 check(config.base===config7e().base,'只能在本机应用数据区建立站点')
 const parent=dirname(config.base),marker=join(parent,rootMarker)
 if(lstatSync(marker,{throwIfNoEntry:false})){
  check(lstatSync(config.base,{throwIfNoEntry:false}),'站点标记还在但数据目录已缺失，请人工核对 '+parent+'，不要直接重新初始化')
  if(migrate7e(config))log('旧的备用词库是空的，已收掉，现在只保留团队词库。')
  site7e(config);return false
 }
 if(lstatSync(parent,{throwIfNoEntry:false})){
  const others=readdirSync(parent).filter(name=>name!=='site')
  check(!others.length,'本机数据区有未完成的建站痕迹（'+others.join('、')+'），请人工核对 '+parent)
  if(lstatSync(config.base,{throwIfNoEntry:false})){
   // 站点数据本身还在、只是根标记丢失：保留现场并报错，绝不改名重建。
   check(!lstatSync(join(config.base,siteMarker),{throwIfNoEntry:false}),'站点数据还在但根标记缺失，请人工核对 '+parent+'，不要重新初始化')
   const kept=parent+'.broken-'+Date.now()
   renameSync(config.base,kept)
   log('上次建站没有完成，已把原目录改名为 '+kept+' 保留现场。')
  }
 }
 init7e(config,{inheritVault:false})
 log('已在本机建立站点数据。')
 return true
}

// 演练目录仍须显式 init；只有正式站点（端口 47823）在启动前自动准备。
export async function prepare7e(config,options={}){
 if(config.port!==47823)return false
 const log=options.log??console.log
 const notice=nodeNotice()
 if(notice)log(notice)
 if(options.deps!==false)await ensureDependencies({...options,log})
 ensureSite(config,log)
 return true
}

export async function launch7e(args,config=config7e(),options={}){
 const [action,value]=args
 check(args.length===1||args.length===2&&value&&['init','start','restart'].includes(action),'请使用 init、start、restart、status、backup 或 stop')
 if(action==='init'){
  check(!value||value==='--inherit-vault','仅接受 --inherit-vault 继承同机已加密模型设置')
  const settings={inheritVault:!!value}
  if(value&&config.port===47823){
   const {modelAdmin}=await import('../server/spaces/admin712.mjs')
   settings.validateSettings=saved=>modelAdmin({read:()=>saved})
  }
  init7e(config,settings);return {created:true}
 }
 if(['status','stop','backup'].includes(action)){
  try{return await control7e(config,action)}
  catch(e){
   if(e.code==='ENOENT'&&config.port===47823)throw Error('本机还没有建立站点，双击「启动词库服务.bat」即可自动建立。')
   throw e
  }
 }
 check(['start','restart'].includes(action),'不支持的启动命令')
 await prepare7e(config,options)
 const env=site7e(config),addressFile=join(env.runtime,'address-e7.json')
 let address=value
 if(value==='--saved'){
  const saved=lstatSync(addressFile,{throwIfNoEntry:false})?readJson(addressFile):null
  if(saved)check(saved.siteId===env.siteId&&typeof saved.address==='string','保存的地址与本站不匹配')
  // 手动指定过的地址尊重用户选择；自动选的每次按当前主用网卡复核，换网络自动跟着变。
  const detected=identity(env.runtime).users().some(user=>user.admin)?await detectLanAddress():null
  address=resolveAddress({saved,detected,local:hasLocalAddress})
  if(address!==saved?.address){
   try{put(addressFile,{siteId:env.siteId,address,auto:saved?.auto!==false})}
   catch{console.warn('已按新地址启动，但未能保存；下次启动前请核对。')}
  }
 }
 const current=action==='restart'?await control7e(config,'status'):null
 const next={...config,lanAddress:address??(current?.running?new URL(current.origin).hostname:'127.0.0.1')}
 address7e(next) // 先验证新地址，不能因参数错误打断现有服务。
 if(current?.running)await control7e(config,'stop')
 const app=await supervise7e(next)
 if(value&&value!=='--saved'){
  try{put(addressFile,{siteId:env.siteId,address:next.lanAddress,auto:false})}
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
 {const origin=new URL(result.origin)
  // 内网模式下同时开放本机回环，方便管理模型和资源库；提示出来免得用户以为只能走内网。
  if(origin.hostname!=='127.0.0.1')console.log('本机也可以打开：http://127.0.0.1:'+origin.port+'/')}
 result.on('restarted',()=>console.log('工作进程已恢复：'+result.origin))
 result.on('failed',message=>console.error(message))
 const stop=()=>result.stop().catch(e=>console.warn(e.message))
 process.on('SIGINT',stop);process.on('SIGTERM',stop)
 const {reason}=await result.done
 if(reason!=='stopped')throw Error('工作进程异常停止，请检查站点和端口后重启，勿重新初始化。')
 console.log('服务已停止。')
}
// 不用 import.meta.main：旧版 Node 没有该属性，脚本会静默退出，双击窗口一闪而过。
const entry=process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url
if(entry)main(process.argv.slice(2)).catch(e=>{
 console.error(e instanceof SyntaxError?'未能完成，请检查站点、文件权限和运行环境。':e.code?'未能完成：'+e.message:e.message)
 process.exitCode=1
})
