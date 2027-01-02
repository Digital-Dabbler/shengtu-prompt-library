// 从受版本控制的运行文件生成全新候选目录，不读取库清单、用户目录或系统启动设置。
import {copyFileSync,constants,lstatSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {dirname,join,resolve} from 'node:path'
import {pack} from './pack-e7.mjs'
import {checkedIndex,codeFiles} from './guard-e7.mjs'
import {preparePython} from './python-e7.mjs'
import {config7e} from '../server/spaces/site7e.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
export function allowed(file){
 if(!codeFiles.has(file))return false
 return ['data/categories.json','server/reverse-prompt.mjs'].includes(file)||
  /^scripts\/(?:backup-core7|snapshot-core7|backup-e7|worker-e7|launch-e7|supervisor-e7|worker-d75|supervisor-d75|backup-d75|site-d75|c71-backup|compile|library-paths|python-e7)\.mjs$/.test(file)||
  /^server\/spaces\/(?!demo\.|seed\.|model78\.)[\w-]+\.(mjs|py)$/.test(file)||
  /^server\/pi-sdk\/(?:[\w-]+\.mjs|package(?:-lock)?\.json|skills\/[\w/-]+\.md)$/.test(file)||
  /^shared\/[\w-]+\.mjs$/.test(file)||
  /^prototype7\/(?:panel\.html|art\/\d+\.svg|(?!lab\.|server\.)[\w-]+\.(?:mjs|css))$/.test(file)
}
// 双击入口必须先找到 Node.js：缺失时给出安装指引，安装和建站由启动脚本自动完成。
const noNode=['where /q node','if errorlevel 1 (',' echo.',' echo 未检测到 Node.js，词库服务无法启动。',
 ' echo 请先安装 Node.js v24.20 长期支持版：https://nodejs.org/',' echo 安装完成后重新双击本文件即可，安装和建站会自动完成。',
 ' echo.',' pause',' exit /b 1',')']
export function entrypoints(){
 const entries={}
 for(const [name,action] of [['启动词库服务','start'],['重启词库服务','restart'],['设置开机自动启动','enable'],['取消开机自动启动','disable']]){
  const manage=['enable','disable'].includes(action)
  const cmd=manage?`powershell.exe -NoProfile -File "%~dp0scripts\\startup-e7.ps1" ${action}`:`node scripts\\launch-e7.mjs ${action} --saved`
  entries[name+'.bat']=['@echo off','chcp 65001 >nul','cd /d "%~dp0" || exit /b 1',...(manage?[]:noNode),cmd,manage?'pause':'if errorlevel 1 pause',''].join('\r\n')
 }
 return entries
}
function copy(source,target){
 const stat=lstatSync(source)
 if(stat.isDirectory()){
  mkdirSync(target,{recursive:true})
  for(const name of readdirSync(source)){
   if(['.bin','.package-lock.json'].includes(name))continue
   if(/^(?:\.env(?:\..*)?|\.npmrc|\.git|auth\.json|.*\.(?:key|pem|dpapi))$/i.test(name))throw Error('依赖含非发布文件，已停止')
   copy(join(source,name),join(target,name))
  }
 }else{
  if(!stat.isFile())throw Error('不打包链接和特殊文件')
  mkdirSync(dirname(target),{recursive:true});copyFileSync(source,target,constants.COPYFILE_EXCL)
 }
}
// 发布时把服务器地址写进插件：同事加载后自动连接，不用再手填。
function privateHost(value){
 const host=/^(?:http:\/\/)?((?:\d{1,3}\.){3}\d{1,3})(?::47823)?\/?$/i.exec(String(value??'').trim())?.[1]
 if(!host||!host.split('.').every(x=>String(Number(x))===x&&Number(x)<256))return null
 const [a,b]=host.split('.').map(Number)
 return host==='127.0.0.1'||a===10||(a===172&&b>=16&&b<=31)||(a===192&&b===168)?host:null
}
export function publishHost(value){
 if(value)return privateHost(value)
 try{
  const file=join(config7e().base,'runtime','address-e7.json')
  if(!lstatSync(file,{throwIfNoEntry:false}))return '127.0.0.1'
  return privateHost(JSON.parse(readFileSync(file,'utf8')).address)??'127.0.0.1'
 }catch{return '127.0.0.1'}
}
export async function release7e(dir,host){
 if(!dir)throw Error('请指定新目录')
 const target=resolve(dir),server=join(target,'server7e')
 const source=checkedIndex(root,codeFiles),paths=[...source.keys()].filter(allowed)
 // 插件生成器会读工作区模板，拒绝夹带本机未审内容。允许 Windows 文本换行差异。
 for(const [name,bytes] of source){
  const file=join(root,name)
  if(!lstatSync(file).isFile()||readFileSync(file,'utf8').replaceAll('\r\n','\n')!==bytes.toString().replaceAll('\r\n','\n'))throw Error('工作区与候选清单不一致：'+name)
 }
 mkdirSync(target);mkdirSync(server)
 for(const path of paths){
  const output=join(server,path);mkdirSync(dirname(output),{recursive:true});writeFileSync(output,source.get(path),{flag:'wx'})
 }
 for(const file of ['scripts/launch-e7.mjs','scripts/backup-e7.mjs','scripts/python-e7.mjs','server/spaces/site7e.mjs','server/spaces/live711.mjs'])if(!paths.includes(file))throw Error('缺少发布文件：'+file)
 const sdk='server/pi-sdk/node_modules'
 copy(join(root,sdk),join(server,sdk))
 const python=await preparePython(join(server,'runtime','python'))
 const script='scripts/startup-e7.ps1'
 writeFileSync(join(server,script),'\uFEFF'+source.get(script).toString().replace(/^\uFEFF/,''),{flag:'wx'})
 for(const [name,code] of Object.entries(entrypoints()))writeFileSync(join(server,name),code,{flag:'wx'})
 const address=publishHost(host)
 await pack(join(target,'collector7e'),{address})
 return {target,modules:paths.length,python,address}
}
if(import.meta.main){
 const result=await release7e(process.argv[2],process.argv[3])
 console.log('插件默认服务器：http://'+result.address+':47823/'+(result.address==='127.0.0.1'?'（仅本机可用；给同事时在命令后加内网地址）':''))
 console.log(result)
}
