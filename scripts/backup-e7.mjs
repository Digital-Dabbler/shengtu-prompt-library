// 7E 仅限本机维护。只接受已登记站点，目标由程序生成；恢复从不覆盖或替换原站。
import {randomUUID} from 'node:crypto'
import {basename,dirname,join} from 'node:path'
import {lstatSync,mkdirSync,rmSync} from 'node:fs'
import {acquire,check,readJson} from '../server/spaces/site.mjs'
import {backupRoot7e,config7e,site7e,inspectRecovered7e} from '../server/spaces/site7e.mjs'
import {identity} from '../server/spaces/identity.mjs'
import {checkLocation} from '../server/spaces/storage.mjs'
import {snapshots} from './snapshot-core7.mjs'
import {backups} from './backup-core7.mjs'

const uuid='[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}'
const staging=new RegExp(`^(stage|export)-${uuid}$`),single=new RegExp(`^library-${uuid}$`)
const recovered=new RegExp(`^recovered-${uuid}$`)
function context(config){
 const parent=backupRoot7e(config),dir=join(parent,'backups')
 const parentOf=(candidate,path)=>{
  check(path===dir&&candidate===config&&backupRoot7e(config)===parent,'备份位置或站点已变更')
  return parent
 }
 const stamp=()=>readJson(join(parentOf(config,dir),'.swc-team7-root.json'))
 const snapshot=snapshots({
  marker:'.swc-team7.json',format:'swc-team7-1',archive:'swc-e7-backup-1',anchorCount:stamp().ids.length,
  open:site7e,openCopy:target=>inspectRecovered7e(config,target.base),
  restoreCatalog(base,anchors,catalog,save){
   const remap=({id,name})=>anchors.includes(id)?{id,name}:{id,name,root:join(base,'external',id)}
   const stamp={format:1,siteId:anchors[0]}
   save(join(base,'runtime','libraries.json'),{...stamp,entries:catalog.entries.map(remap),removed:catalog.removed.map(remap)})
   save(join(base,'runtime','library-required.json'),stamp)
  },
  testSite(candidate,copy){
   parentOf(config,dir)
   if(!copy)return check(candidate===config)
   const out=dirname(candidate.base)
   check(dirname(out)===parent&&recovered.test(basename(out))&&candidate.base===join(out,'site'))
   checkLocation(out,{parent:true})
  },
  checkIndex(ids,users,defaultOwner){
   const root=stamp()
   check(defaultOwner&&JSON.stringify(root.ids)===JSON.stringify(ids)&&root.admin===users.find(u=>u.admin)?.id,'恢复点与站点身份不符')
  },
  point(path,existing=false){
   parentOf(config,dir)
   const name=basename(path)
   check(staging.test(name)&&path===join(dir,name)||!existing&&single.test(name)&&path===join(parent,name),'非本站备份位置')
   checkLocation(existing?path:dirname(path),{parent:true})
   check(existing||!lstatSync(path,{throwIfNoEntry:false}),'恢复目标已存在')
  }
 })
 const engine=backups({...snapshot,format:'e7-index-1',catalogFormat:'e7-index-2',parentOf,open:site7e,expectedIds:()=>stamp().ids})
 return {parent,dir,snapshot,engine}
}

export function startBackups7e(config){
 const {engine,dir}=context(config)
 return engine.startBackups(config,dir)
}
export function backup7e(config){
 const {engine,dir}=context(config)
 return engine.backup(config,dir,{pinned:true})
}
export function list7e(config){
 const {engine,dir}=context(config)
 return engine.list(config,dir)
}
export function recover7e(config,id,number){
 check(number===undefined||Number.isSafeInteger(number)&&number>0,'请指定恢复点内有效的库序号')
 const {parent,dir,engine,snapshot}=context(config)
 const points=engine.list(config,dir),point=points.find(p=>p.id===id)
 check(point,'找不到指定恢复点')
 const older=point!==points.at(-1),source=engine.unpack(config,dir,id)
 try{
  if(number===undefined){
   const folder=join(parent,'recovered-'+randomUUID()),target=join(folder,'site')
   mkdirSync(folder,{mode:0o700})
   snapshot.restoreSite(source,{base:target})
   return {target,older}
  }
  const site=site7e(config),release=acquire(site)
  try{
   const target=join(parent,'library-'+randomUUID())
   // 内置库在前，随后按恢复点当时的外部库顺序，不依赖现有目录。
   const library=readJson(join(source,'site.json')).ids[number-1]
   snapshot.restoreLibrary(source,library,target,identity(site.runtime).users())
   return {target,older,number}
  }finally{release()}
 }finally{
  try{rmSync(source,{recursive:true,force:true})}catch{console.warn('还原临时副本未清理，请保护本机备份目录。')}
 }
}

if(import.meta.main){
 try{
  const [action,id,number,...extra]=process.argv.slice(2)
   check(!extra.length&&(['list','backup'].includes(action)&&id===undefined||action==='copy'&&id&&number===undefined||action==='library'&&id&&/^[1-9]\d*$/.test(number)),'请选择 list、backup、copy 恢复点编号 或 library 恢复点编号 库序号（按恢复点顺序，内置库在前，外部库随后）')
  const config=config7e()
  if(action==='list'){
   const points=list7e(config)
   if(!points.length)console.log('尚未创建恢复点。')
   for(const p of points)console.log(new Date(p.at).toLocaleString('zh-CN',{timeZone:'Asia/Shanghai'}),p.id,p.pinned?'固定保留':'自动')
  }else if(action==='backup')console.log('已固定恢复点：'+backup7e(config).id)
  else{
   const result=recover7e(config,id,number===undefined?undefined:Number(number))
   if(result.older)console.warn('使用较早恢复点，不含后续修改。')
   console.log('独立副本已校验，未替换、未启动，需另行配置模型。请保护此目录：'+result.target)
  }
  }catch{console.error('维护操作未完成。请检查外部库是否离线、恢复点、账号和磁盘空间；离线备份及单库恢复须先停服。');process.exitCode=1}
}
