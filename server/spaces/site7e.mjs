// 团队站点只在明确初始化时创建。旧库、临时演练和恢复副本均不能作为启动目录。
import {randomUUID} from 'node:crypto'
import {lstatSync,mkdirSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {basename,dirname,isAbsolute,join,resolve} from 'node:path'
import {check,put,readJson} from './site.mjs'
import {checkLocation} from './storage.mjs'
import {openDurable} from './durable.mjs'
import {identity} from './identity.mjs'
import {vault712} from './vault712.mjs'
import {attachLibraries} from './libraries.mjs'

const format='swc-team7-1',marker='.swc-team7.json',rootMarker='.swc-team7-root.json'
const defaultNames=['团队词库'],vault='vault712.dpapi'
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const validId=id=>typeof id==='string'&&uuid.test(id)
const stat=path=>lstatSync(path,{throwIfNoEntry:false})
const simulation=dir=>dirname(dir)===tmpdir()&&/^swc-e7-[A-Za-z0-9]{6}$/.test(basename(dir))
const deployment=parent=>simulation(parent)?'trial':'local'
function home(){
 const dir=process.env.LOCALAPPDATA
 check(dir&&isAbsolute(dir)&&dir===resolve(dir)&&dir!==tmpdir(),'缺少独立的本机应用数据目录')
 return join(dir,'swc-team7')
}
export function config7e(parent){
 const trial=parent!==undefined
 if(trial)check(typeof parent==='string'&&parent===resolve(parent)&&simulation(parent),'演练必须使用全新隔离目录')
 return {base:join(trial?parent:home(),'site'),port:trial?0:47823,release:true}
}
function location({base,port,release},create=false){
 const parent=dirname(base),trial=simulation(parent)
 check(release===true&&base===resolve(base)&&base===join(parent,'site')&&
  (trial?port===0:port===47823&&parent===home()),'请核对团队站点位置和端口')
 if(create&&!trial&&!stat(parent)){
  checkLocation(dirname(parent),{parent:true});mkdirSync(parent,{mode:0o700})
 }
 checkLocation(parent,{parent:true})
 for(let dir=parent;dirname(dir)!==dir;dir=dirname(dir)){
  check(![marker,'.swc-pi711.json','.spaces.json','.d74','.d75','manifest.json','site.json'].some(name=>stat(join(dir,name))),
   '不能在已有库、备份或其他演练内使用团队站点')
 }
 return parent
}
function stampOf(path){
 const data=readJson(path)
 check(data.format===format&&Array.isArray(data.ids)&&data.ids.length>=1&&
  data.ids.every(validId)&&new Set(data.ids).size===data.ids.length,'团队站点标记损坏或不匹配')
 return data
}
function rootInfo(parent){
 const data=stampOf(join(parent,rootMarker))
 check(data.deployment===deployment(parent),'正式站点与演练标记不能混用')
 check(data.admin===null||validId(data.admin),'团队账号标记异常')
 return data
}
export function backupRoot7e(config){
 const parent=location(config);rootInfo(parent);return parent
}
export {backupRoot7e as validate7e}

// 旧站点曾预建第二个内置库。升级时只收掉那个空库；里面已有资料就报错保留现场，绝不静默丢弃。
export function migrate7e(config){
 const parent=location(config),root=join(parent,rootMarker),stamp=stampOf(root)
 if(stamp.ids.length===defaultNames.length)return false
 check(stamp.ids.length===defaultNames.length+1,'站点结构与当前版本不符，请人工核对 '+parent)
 const drop=stamp.ids.at(-1),dropRoot=join(config.base,'libraries',drop),catalog=join(config.base,'catalog.json')
 check(stat(dropRoot)?.isDirectory(),'旧内置库目录缺失，请人工核对 '+parent)
 const manifest=join(dropRoot,'.spaces.json')
 const {files,books={}}=stat(manifest)?readJson(manifest):{files:{}}
 check(!Object.keys(files).length&&!Object.keys(books).length,'旧内置库还有资料，不能自动删除，请先人工处理')
 const ids=stamp.ids.slice(0,defaultNames.length),data=readJson(catalog)
 const registry=join(config.base,'runtime','libraries.json')
 if(stat(registry)){
  // 外部库登记清单也可能记着这个内置库，一并收掉，否则启动会判定路径无效。
  const saved=readJson(registry)
  put(registry,{...saved,
   entries:(saved.entries??[]).filter(({id})=>id!==drop),
   removed:(saved.removed??[]).filter(({id})=>id!==drop)})
 }
 rmSync(dropRoot,{recursive:true})
 put(root,{...readJson(root),ids})
 put(join(config.base,marker),{...readJson(join(config.base,marker)),ids})
 put(catalog,{...data,entries:data.entries.slice(0,defaultNames.length),current:data.current===drop?ids[0]:data.current})
 return true
}

function priorVault(parent,validateSettings){
 // 只复制同一 Windows 用户的加密文件；不读全局 Pi、登录令牌或任何已有库。
 const source=join(simulation(parent)?parent:dirname(parent),'swc-pi711')
 const runtime=join(source,'runtime'),file=join(runtime,vault)
 checkLocation(runtime,{parent:true})
 check(readJson(join(source,'.swc-pi711.json')).format==='swc-pi711-1','不是预期的本机配置来源')
 const s=stat(file)
 check(s?.isFile()&&s.nlink===1&&s.size>0&&s.size<=16*1024**2,'没有可安全继承的加密模型配置')
 const cipher=readFileSync(file)
 if(!simulation(parent)){
  check(typeof validateSettings==='function','请从正式启动入口进行授权预检')
  const saved=vault712(runtime).read()
  check(saved?.keys?.constructor===Object||typeof saved?.apiKey==='string','无法识别本机模型设置，请先检查原配置')
  try{check(typeof validateSettings(saved)?.settings?.analyze==='function')}
  catch{throw Error('本机模型配置不兼容，未创建站点，请先核对原设置')}
  check(readFileSync(file).equals(cipher),'模型设置在准备期间发生变化，请重试')
 }
 return cipher
}
export function init7e(config,{inheritVault=false,validateSettings,names=defaultNames}={}){
 const parent=location(config,true),{base}=config
 check(!simulation(parent)||validateSettings===undefined,'演练不接受真实模型配置预检')
 check(typeof inheritVault==='boolean'&&readdirSync(parent).every(name=>simulation(parent)&&name==='swc-pi711'),
  '团队目录已存在内容，请保留现场，不要重复初始化')
 const cipher=inheritVault?priorVault(parent,validateSettings):null
 const entries=names.map(name=>({id:randomUUID(),name})),ids=entries.map(e=>e.id)
 mkdirSync(base,{mode:0o700}) // 独占新目录；中途退出保留现场，最后写父标记才可启动。
 const runtime=join(base,'runtime'),libs=join(base,'libraries')
 mkdirSync(runtime,{mode:0o700});mkdirSync(libs,{mode:0o700})
 if(cipher){
  const target=join(runtime,vault)
  writeFileSync(target,cipher,{mode:0o600,flag:'wx',flush:true})
  check(readFileSync(target).equals(cipher),'加密配置复制失败，未发布站点')
 }
 for(const entry of entries){
  const root=join(libs,entry.id);mkdirSync(root,{mode:0o700})
  put(join(root,'.c71-library.json'),entry);put(join(root,'.c71-owner.json'),{owner:null})
  openDurable(root)
 }
 put(join(base,'catalog.json'),{format,entries,current:ids[0]})
 put(join(base,marker),{format,ids,defaultAdminOwner:true})
 put(join(parent,rootMarker),{format,ids,admin:null,deployment:deployment(parent)})
 return site7e(config)
}

function inspect(parent,base,recovered){
 checkLocation(base,{parent:true})
 const info=rootInfo(parent),stamp=stampOf(join(base,marker))
 check(stamp.defaultAdminOwner===true&&stamp.ids.every((id,i)=>id===info.ids[i]),'原库与团队站点编号不匹配')
 const catalog=join(base,'catalog.json'),data=readJson(catalog),runtime=join(base,'runtime'),libs=join(base,'libraries')
 check(data.format===format&&Array.isArray(data.entries)&&data.entries.length===stamp.ids.length&&stamp.ids.includes(data.current))
 check(stat(runtime)?.isDirectory()&&stat(libs)?.isDirectory()&&readdirSync(libs).length===stamp.ids.length)
 const users=identity(runtime).users(),admin=users.find(u=>u.admin)
 check((!recovered||admin)&&(info.admin===null||admin?.id===info.admin),'管理员账号文件缺失或不属于本站，已停止操作')
 const libraries=data.entries.map(({id,name},i)=>{
  check(id===stamp.ids[i]&&name===data.entries[i].name,'资源库清单异常')
  const root=join(libs,id);check(stat(root)?.isDirectory())
  const entry=readJson(join(root,'.c71-library.json')),{owner}=readJson(join(root,'.c71-owner.json'))
  check(entry.id===id&&entry.name===name&&(owner===null||users.some(u=>u.id===owner)),'资源库或负责人账号不匹配')
  const manifest=join(root,'.spaces.json')
  check(stat(manifest)?.isFile()&&stat(manifest).nlink===1,'资源库清单缺失')
  if(!admin){
   const {files,books={}}=readJson(manifest)
   check(!Object.keys(files).length&&!Object.keys(books).length,'已有资料但缺少账号，已停止启动')
  }
  return {id,name,root}
 })
 const find=id=>libraries.find(l=>l.id===id)
 const env={base,runtime,libraries,siteId:stamp.ids[0],defaultAdminOwner:true,get current(){return find(data.current)}}
  attachLibraries(env,recovered)
  if(recovered)return env
 return Object.assign(env,{
  sealAdmin(user){
   check(user?.admin&&identity(runtime).users().some(u=>u.admin&&u.id===user.id),'账号不是本站管理员')
   const saved=rootInfo(parent)
   check(saved.ids.every((id,i)=>id===stamp.ids[i])&&(saved.admin===null||saved.admin===user.id),'管理员或站点发生变化')
   if(saved.admin===null)put(join(parent,rootMarker),{...saved,admin:user.id})
  },
  select(id){
   check(find(id),'请选择已有资源库')
   put(catalog,{format,entries:data.entries,current:id});data.current=id
  }
 })
}
export function site7e(config){return inspect(location(config),config.base,false)}
export function inspectRecovered7e(config,base){
 const parent=backupRoot7e(config),dir=dirname(base),name=basename(dir)
 check(dirname(dir)===parent&&name.startsWith('recovered-')&&validId(name.slice(10))&&base===join(dir,'site'),'只允许检查独立恢复副本')
 return inspect(parent,base,true)
}
