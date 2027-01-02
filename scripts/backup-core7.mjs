// 同步备份内核；入口限定站点和备份路径。索引最后发布；只清理旧索引明确拥有的过期对象。
import {createHash,randomUUID} from 'node:crypto'
import {dirname,join} from 'node:path'
import {lstatSync,mkdirSync,readdirSync,readFileSync,renameSync,rmSync,unlinkSync,writeFileSync} from 'node:fs'
import {acquire,check,put,readJson} from '../server/spaces/site.mjs'
import {checkLocation} from '../server/spaces/storage.mjs'
import {identity} from '../server/spaces/identity.mjs'

const day=86400000,interval=4*3600000
const digest=data=>createHash('sha256').update(data).digest('hex')
const hash=data=>digest(JSON.stringify(data))
const stat=path=>lstatSync(path,{throwIfNoEntry:false})
const options={flag:'wx',mode:0o600,flush:true}
function bytes(file){
 const s=stat(file);check(s?.isFile()&&s.nlink===1,'备份文件缺失或含链接')
 return readFileSync(file)
}
// 在北京时间每天、每周一的边界选当时最新可用点，静默期跨日复用；人工固定点一直保留。
export function retain75(points,now){
 const today=Math.floor((now+8*3600000)/day),monday=today-(today+3)%7
 const keep=new Set(points.slice(-2)) // 同日连续修改也至少能退回上一个版本。
 for(const [count,start,step] of [[7,today,1],[4,monday,7]]){
  for(let i=0;i<count;i++){
   const end=(start+step-i*step)*day-8*3600000
   keep.add(points.findLast(p=>p.at<end))
  }
 }
 return points.filter(p=>p.pinned||keep.has(p))
}
function safePath(name){
 check(typeof name==='string'&&name.length<1024&&name.split('/').every(part=>/^[a-zA-Z0-9_.-]+$/.test(part)&&!part.endsWith('.')&&!/^(con|nul|prn|aux|com\d|lpt\d)(\.|$)/i.test(part)),'备份路径异常')
 return name
}
function readObject(dir,id){
 check(typeof id==='string'&&/^[a-f0-9]{64}$/.test(id))
 const data=bytes(join(dir,'objects',id));check(digest(data)===id,'备份内容校验失败，已停止')
 return data
}
export function backups({format:expected,catalogFormat=expected,parentOf,open,captureSite,verifySite,fingerprint:identify,expectedIds}){
const checksumOf=(format,source,points)=>hash(format===expected?[source,points]:[format,source,points])
function scope(config,dir){
 parentOf(config,dir)
 const env=open(config)
 return {env,site:hash(env.libraries.map(l=>l.id))}
}
function index(dir,site,init=false){
 if(init&&!stat(dir)){
  const stage=join(dirname(dir),'init-'+randomUUID())
  mkdirSync(stage,{mode:0o700})
  try{
   mkdirSync(join(stage,'objects'),{mode:0o700});publish(stage,site,[])
   renameSync(stage,dir)
  }catch(e){rmSync(stage,{recursive:true,force:true});throw e}
 }
 checkLocation(dir,{parent:true});check(stat(join(dir,'objects'))?.isDirectory())
 const {format,source,points,checksum}=readJson(join(dir,'index.json'))
  check((format===expected||format===catalogFormat)&&typeof source==='string'&&/^[a-f0-9]{64}$/.test(source)&&(site===undefined||source===site)&&Array.isArray(points)&&checksumOf(format,source,points)===checksum,'备份索引不属于本站或已损坏')
 let last=0
 const ids=new Set()
 for(const p of points){
  check(Number.isSafeInteger(p.at)&&p.at>=last&&typeof p.id==='string'&&/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(p.id)&&!ids.has(p.id)&&Array.isArray(p.files)&&p.files.length&&p.signature===hash(p.files))
  ids.add(p.id);last=p.at
  for(const [name,key] of p.files){safePath(name);check(typeof key==='string'&&/^[a-f0-9]{64}$/.test(key))}
 }
  return {format,points}
}
function publish(dir,site,points,format=expected){
  put(join(dir,'index.json'),{format,source:site,points,checksum:checksumOf(format,site,points)})
}
function objects(points){return new Set(points.flatMap(p=>p.files.map(([,key])=>key)))}
function collect(root,relative='',files=[]){
 const dir=join(root,relative);check(stat(dir)?.isDirectory())
 for(const entry of readdirSync(dir).sort()){
  const name=safePath(relative?relative+'/'+entry:entry),file=join(root,name)
  if(stat(file)?.isDirectory())collect(root,name,files)
  else files.push([name,digest(bytes(file))])
 }
 return files
}
function expand(dir,point){
 const target=join(dir,'export-'+randomUUID())
 mkdirSync(target,{mode:0o700})
 try{
  for(const [name,key] of point.files){
   const file=join(target,safePath(name))
   mkdirSync(dirname(file),{recursive:true,mode:0o700})
   writeFileSync(file,readObject(dir,key),options)
  }
  verifySite(target);return target
 }catch(e){rmSync(target,{recursive:true,force:true});throw e}
}
function exclusive(config,dir,work){
 const release=acquire({runtime:parentOf(config,dir)})
 try{return work()}finally{release()}
}
function list(config,dir){
  return exclusive(config,dir,()=>index(dir,expectedIds&&hash(expectedIds(config))).points.map(({id,at,pinned})=>({id,at,pinned})))
}
function unpack(config,dir,id){
 return exclusive(config,dir,()=>{
   const point=index(dir,expectedIds&&hash(expectedIds(config))).points.find(p=>p.id===id);check(point,'找不到指定恢复点')
  return expand(dir,point)
 })
}
function storeObject(dir,key,data){
 const dest=join(dir,'objects',key)
 if(!stat(dest)){
  const temp=join(dir,'new-'+randomUUID())
  writeFileSync(temp,data,options)
  check(digest(bytes(temp))===key,'写入未完成，保留旧恢复点')
  renameSync(temp,dest)
 }
 readObject(dir,key)
}
function save(config,dir,site,pinned){
 return exclusive(config,dir,()=>commitPoint(config,dir,site,pinned))
}
function commitPoint(config,dir,site,pinned){
  const {format,points}=index(dir,site,true),previous=points.at(-1),stamp=Date.now()
 check(!previous||stamp>=previous.at,'系统时间早于上次备份，暂停轮换')
 const fingerprint=identify(config),old=objects(points)
 for(const key of old)readObject(dir,key)
 if(previous?.fingerprint===fingerprint){
   if(pinned&&!previous.pinned){previous.pinned=true;publish(dir,site,points,format)}
  return {id:previous.id,created:false}
 }
 const temp=join(dir,'stage-'+randomUUID())
 captureSite(config,temp,{locked:true})
 try{
  const files=collect(temp),signature=hash(files)
  for(const [name,key] of files){
   if(old.has(key))continue
   storeObject(dir,key,bytes(join(temp,name)))
  }
  const point={id:randomUUID(),at:stamp,pinned,signature,files,fingerprint}
  const copy=expand(dir,point)
  rmSync(copy,{recursive:true})
  const next=retain75([...points,point],stamp),keep=objects(next)
   // 旧版不认识登记库，必须让它在轮换前拒绝新版索引。只随首个完整扩展快照发布，不回降。
   const nextFormat=format!==catalogFormat&&readJson(join(temp,'site.json')).catalog?catalogFormat:format
   publish(dir,site,next,nextFormat)
   check(hash(index(dir,site))===hash({format:nextFormat,points:next}))
  try{for(const key of old)if(!keep.has(key))unlinkSync(join(dir,'objects',key))}
  catch{console.warn('新恢复点已生效，部分旧文件未清理。')}
  return {id:point.id,created:true}
 }finally{
  try{rmSync(temp,{recursive:true,force:true})}catch{console.warn('临时快照未清理，请保护备份目录。')}
 }
}
function backup(config,dir,{pinned=false}={}){
 const {site,env}=scope(config,dir),release=acquire(env)
 try{return save(config,dir,site,pinned===true)}finally{release()}
}
function startBackups(config,dir){
 const {site,env}=scope(config,dir)
 const held=()=>check(readJson(join(env.runtime,'instance.json')).pid===process.pid,'自动备份必须由运行中的本站服务发起')
 held()
 let stopped=false
 function perform(pinned){
  check(!stopped,'自动备份已停止');held()
  if(scope(config,dir).site!==site)throw Error('站点已更换，暂停备份')
  return save(config,dir,site,pinned)
 }
 function tick(){
  try{
   if(identity(env.runtime).users().length)perform(false)
   else if(stat(dir)||env.libraries.some(l=>readJson(join(l.root,'.c71-owner.json')).owner))throw Error('账号缺失')
  }catch{console.warn('自动备份未完成，请检查是否有资源库离线，并核对站点、备份目录与可用空间。')}
 }
 tick() // 补查停机期间的变化；首次空站等待注册。
 const timer=setInterval(tick,interval);timer.unref?.()
 return {manual:()=>perform(true),stop(){stopped=true;clearInterval(timer)}}
}
return {backup,list,unpack,startBackups}
}
