// 从受版本控制的运行文件生成全新候选目录，不读取库清单、用户目录或系统启动设置。
import {copyFileSync,constants,lstatSync,mkdirSync,readFileSync,readdirSync,writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {dirname,join,resolve} from 'node:path'
import {pack} from './pack-e7.mjs'
import {checkedIndex,codeFiles} from './guard-e7.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
export function allowed(file){
 if(!codeFiles.has(file))return false
 return ['data/categories.json','server/reverse-prompt.mjs'].includes(file)||
  /^scripts\/(?:backup-core7|snapshot-core7|backup-e7|worker-e7|launch-e7|supervisor-e7|worker-d75|supervisor-d75|backup-d75|site-d75|c71-backup|compile|library-paths)\.mjs$/.test(file)||
  /^server\/spaces\/(?!demo\.|seed\.|model78\.)[\w-]+\.(mjs|py)$/.test(file)||
  /^server\/pi-sdk\/(?:[\w-]+\.mjs|package(?:-lock)?\.json|skills\/[\w/-]+\.md)$/.test(file)||
  /^extension\/spaces\/[\w-]+\.mjs$/.test(file)||
  /^prototype7\/(?:panel\.html|art\/\d+\.svg|(?!lab\.|server\.)[\w-]+\.(?:mjs|css))$/.test(file)
}
export function entrypoints(){
 const entries={}
 for(const [name,action] of [['启动词库服务','start'],['重启词库服务','restart'],['设置开机自动启动','enable'],['取消开机自动启动','disable']]){
  const manage=['enable','disable'].includes(action)
  const cmd=manage?`powershell.exe -NoProfile -File "%~dp0scripts\\startup-e7.ps1" ${action}`:`node scripts\\launch-e7.mjs ${action} --saved`
  entries[name+'.bat']=['@echo off','chcp 65001 >nul','cd /d "%~dp0" || exit /b 1',cmd,manage?'pause':'if errorlevel 1 pause',''].join('\r\n')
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
export async function release7e(dir){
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
 for(const file of ['scripts/launch-e7.mjs','scripts/backup-e7.mjs','server/spaces/site7e.mjs','server/spaces/live711.mjs'])if(!paths.includes(file))throw Error('缺少发布文件：'+file)
 const sdk='server/pi-sdk/node_modules'
 copy(join(root,sdk),join(server,sdk))
 const script='scripts/startup-e7.ps1'
 writeFileSync(join(server,script),'\uFEFF'+source.get(script).toString().replace(/^\uFEFF/,''),{flag:'wx'})
 for(const [name,code] of Object.entries(entrypoints()))writeFileSync(join(server,name),code,{flag:'wx'})
 await pack(join(target,'collector7e'))
 return {target,modules:paths.length}
}
if(import.meta.main)console.log(await release7e(process.argv[2]))
