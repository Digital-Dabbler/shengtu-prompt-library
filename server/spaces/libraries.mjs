// 旧清单只负责两个物理锚点。显示名、顺序与登记历史只落在本站运行区。
import {randomUUID} from 'node:crypto'
import {accessSync,constants,lstatSync,mkdirSync,realpathSync} from 'node:fs'
import {basename,dirname,isAbsolute,join,resolve,sep} from 'node:path'
import {check,put,readJson} from './site.mjs'
import {checkLocation} from './storage.mjs'
import {openDurable,verifyDurable} from './durable.mjs'
import {identity} from './identity.mjs'

const stat=path=>lstatSync(path,{throwIfNoEntry:false})
const key=s=>s.normalize().toLowerCase()
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/
const forbidden=['.swc-team7-root.json','.swc-team7.json','.swc-pi711.json','.spaces.json','.d74','.d75','manifest.json','site.json']
const device=/^(?:con|conin\$|conout\$|prn|aux|nul|(?:com|lpt)[1-9¹²³])\s*(?:\.|$)/i
const reserved=/^(?:windows|program files(?: \(x86\))?|programdata|system volume information|\$recycle\.bin|backups?|备份|recovered-.*)$/i
const under=(path,dir)=>key(path)===key(dir)||key(path).startsWith(key(dir)+sep)
function external(root,parent=false){
 check(typeof root==='string'&&!/^[/\\]{2}/.test(root),'请选择本机目录')
 if(process.platform==='win32'){
  check(/^[a-z]:\\/i.test(root)&&key(realpathSync.native(root.slice(0,3)))===key(root.slice(0,3)),'请选择本机磁盘')
  // 盘根只能是新库的父目录；其他操作仍经 checkLocation 拒绝盘根。
  if(parent&&root.length===3){
   check(stat(root)?.isDirectory()&&![...forbidden,'.c71-library.json','.library.json','.libraries.json'].some(name=>stat(join(root,name))),'不能使用站点或其他库作为父目录')
   if(stat(join(root,'data'))?.isDirectory()){
    check(!['terms.json','recipes.json','styles.json','captures.jsonl','prompts.json'].some(name=>stat(join(root,'data',name))),'不能在正式库内创建资源库')
   }
   return
  }
 }
 checkLocation(root,{parent})
 for(let dir=root;dirname(dir)!==dir;dir=dirname(dir)){
  check(!reserved.test(basename(dir)),'不能使用系统、备份或恢复目录')
  if(dir!==root||parent)check(!forbidden.some(name=>stat(join(dir,name))),'不能在站点、备份或其他库内创建资源库')
 }
}
function validName(name){
 check(typeof name==='string'&&name.isWellFormed()&&name.trim()===name&&name.length>0&&name.length<=64&&
  !/[<>:"/\\|?*\x00-\x1f]|\.$/.test(name)&&!device.test(name),'请输入有效的资源库名称')
}
function validate(rows,removed=[]){
 check(rows.some(row=>row.builtin),'请至少保留一个内置库，以便外置盘离线时仍能使用')
 const ids=new Set(),names=new Set(),paths=new Set()
 for(const {id,name,root} of [...rows,...removed]){
  validName(name)
  check(typeof id==='string'&&uuid.test(id)&&!ids.has(id),'资源库编号无效或重复')
  check(typeof root==='string'&&!/^[/\\]{2}/.test(root)&&isAbsolute(root)&&resolve(root)===root&&!paths.has(key(root)),'资源库路径无效或重复')
  ids.add(id);paths.add(key(root))
 }
 for(const {name} of rows){
  check(!names.has(key(name)),'资源库名称重复');names.add(key(name))
 }
}
export function attachLibraries(env,recovered=false){
 const {siteId,runtime,libraries}=env,file=join(runtime,'libraries.json')
 const builtin=id=>libraries.find(r=>r.id===id)
 function decode({id,name,root}){
  const anchor=builtin(id)
  if(anchor)check(root===undefined,'内置库不能更换目录')
  else if(recovered)check(typeof id==='string'&&uuid.test(id)&&root===join(env.base,'external',id),'恢复副本目录不匹配')
  return {id,name,root:anchor?.root??root,builtin:!!anchor,offline:false}
 }
 const encode=({id,name,root,builtin})=>builtin?{id,name}:{id,name,root}
 // 仅两个文件均不存在时视为旧站；首次登记写入被中断也不能静默退回旧目录。
 const required=join(runtime,'library-required.json')
 function load(){
  const manifest=stat(file),flag=stat(required)
  if(!manifest&&!flag)return {format:1,siteId,entries:libraries.map(({id,name})=>({id,name}))}
  check(manifest&&flag,'登记清单或启用标记缺失，请检查恢复点')
  const marker=readJson(required)
  check(marker.format===1&&marker.siteId===siteId,'登记启用标记与本站不匹配')
  return readJson(file)
 }
 let saved=load()
 check(saved.format===1&&saved.siteId===siteId&&Array.isArray(saved.entries)&&saved.entries.length,'登记清单与本站不匹配')
 let rows=saved.entries.map(decode),removed=(saved.removed??[]).map(decode)
 validate(rows,removed)
 if(recovered){
  const externalDir=stat(join(env.base,'external'))
  check(!externalDir||externalDir.isDirectory(),'恢复副本目录不能含链接')
  for(const row of removed)if(!row.builtin){
   check(!stat(row.root),'隐藏外部库的恢复路径应为空')
   row.offline=true
  }
 }
 function inspect(row){
  const {root,id}=row
  if(row.builtin||recovered)checkLocation(root)
  else external(root)
  const marker=readJson(join(root,'.c71-library.json')),meta=readJson(join(root,'.spaces.json'))
  check(marker.id===id&&meta.library===id&&meta.format==='swc-spaces-1')
  check(row.builtin?root===builtin(id).root&&marker.name===builtin(id).name:meta.siteId===siteId)
  const {owner}=readJson(join(root,'.c71-owner.json'))
  check(owner===null||identity(runtime).users().some(u=>u.id===owner))
 }
 function available(row){
  try{inspect(row);row.offline=false}catch{row.offline=true}
  return !row.offline
 }
 function online(id){
  const row=rows.find(r=>r.id===id)
  check(row,'资源库未登记')
  check(available(row),'资源库离线或身份异常，请核对目录')
  return row
 }
 function free(root,except){
  check(![...rows,...removed].some(r=>r!==except&&(under(root,r.root)||under(r.root,root))),'目录已登记或与其他库嵌套')
 }
 function target(root,prior){
  if(prior.builtin)check(root===prior.root,'内置库不能更换目录')
  else{
   external(root);free(root,prior)
   if(key(root)!==key(prior.root))check(!stat(prior.root),'原目录仍在，不能接管同编号副本')
  }
  check(available({...prior,root}),'资源库身份或站点不匹配')
  verifyDurable(root)
  return {root,offline:false}
 }
 function authorize(adminId){
  check(!recovered&&identity(runtime).users().some(u=>u.admin&&u.id===adminId),'只有本站管理员可以管理资源库')
  check(JSON.stringify(load())===JSON.stringify(saved),'登记清单已变化，请重新加载')
 }
 function creationPath(name,root){
  validName(name);check(!reserved.test(name),'请避开系统、备份或恢复目录名称')
  check(!rows.some(row=>key(row.name)===key(name)),'资源库名称重复')
  external(root,true)
  accessSync(root,constants.W_OK)
  const path=join(root,name)
  free(path);check(!stat(path),'同名目录已存在')
  return path
 }
 function manage({action,id,name,root,ids},adminId){
  authorize(adminId)
  let next=rows.slice(),hidden=removed.slice(),row=rows.find(r=>r.id===id),change
  if(action==='create'){
   row=decode({id:randomUUID(),name,root:creationPath(name,root)})
   next.push(row)
  }else if(action==='reorder'){
   check(Array.isArray(ids)&&ids.length===rows.length&&new Set(ids).size===ids.length,'请提供完整排序')
   next=ids.map(value=>rows.find(r=>r.id===value));check(next.every(Boolean),'排序中含未登记的库')
   row=next[0]
  }else if(action==='open'){
   row=hidden.find(r=>r.root===root)
   if(!row){
    external(root)
    const marker=readJson(join(root,'.c71-library.json'))
    row=hidden.find(r=>r.id===marker.id)
   }
   check(row&&(!id||id===row.id),'请选择本站已移除的资源库')
   change=target(root,row);if(name!==undefined)change.name=name
   hidden=hidden.filter(r=>r!==row);next.push(row)
  }else{
   check(row,'资源库未登记')
   if(action==='remove'){
    next=next.filter(r=>r!==row);check(next.some(r=>r.builtin&&available(r)),'请至少保留一个在线的内置库')
    hidden.push(row)
   }else if(action==='rename')change={name}
   else if(action==='relocate'){
    check(!row.builtin&&root!==row.root,'请选择已移动的外部库')
    change=target(root,row)
   }
   else throw Error('不支持的资源库操作')
  }
  const entries=next.map(r=>r===row?{...r,...change}:r)
  validate(entries,hidden)
  if(action==='create'){
   mkdirSync(row.root,{mode:0o700})
   external(row.root)
   put(join(row.root,'.c71-library.json'),{id:row.id,name})
   put(join(row.root,'.c71-owner.json'),{owner:adminId})
   openDurable(row.root)
   const manifest=join(row.root,'.spaces.json')
   put(manifest,{...readJson(manifest),siteId})
   inspect(row)
  }
  const data={format:1,siteId,entries:entries.map(encode),removed:hidden.map(encode)}
  put(file,data)
  if(!stat(required))put(required,{format:1,siteId})
  saved=data
  Object.assign(row,change);rows=next;removed=hidden
  return row
 }
 function list(){rows.forEach(available);return rows.slice()}
 function safely(run){
  try{return run()}catch(error){
   if(error.code||error instanceof SyntaxError)throw Error('无法安全读取或写入资源库，请检查目录及权限')
   throw error
  }
 }
 env.catalog={rows:list,removed:()=>removed.slice(),check:online,
  preview:(name,root,adminId)=>safely(()=>{authorize(adminId);return creationPath(name,root)}),
  manage:(input,adminId)=>safely(()=>manage(input,adminId))}
 return env
}
