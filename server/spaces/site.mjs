// 7C.1 专用测试目录。没有任何回退到正式库或正式运行区的入口。
import {dirname,join,resolve,basename} from 'node:path'
import {tmpdir} from 'node:os'
import {randomUUID} from 'node:crypto'
import {mkdirSync,lstatSync,readFileSync,writeFileSync,readdirSync,renameSync,unlinkSync,realpathSync} from 'node:fs'

export function check(ok,message='测试目录不完整或不安全，已停止操作') {if(!ok)throw Error(message)}
export function settings({SWC_TEST_RUNTIME:runtime,SWC_TEST_LIBRARY:libs,SWC_TEST_PORT:value}){
 check(runtime&&libs&&/^(0|[1-9]\d{3,4})$/.test(value),'必须提供独立测试运行目录、库目录和端口')
 const base=dirname(runtime),port=Number(value)
 check(port!==47823&&port<=65535&&runtime===join(base,'runtime')&&libs===join(base,'libraries'))
 return {base,port}
}
function folder(dir){
 check(lstatSync(dir).isDirectory()&&realpathSync(dir)===resolve(dir))
 return dir
}
export function readJson(file){
 const s=lstatSync(file);check(s.isFile()&&s.nlink===1)
 return JSON.parse(readFileSync(file,'utf8'))
}
export function put(file,obj){
 const temp=file+'.'+randomUUID()
 writeFileSync(temp,JSON.stringify(obj),{flag:'wx',flush:true,mode:0o600});renameSync(temp,file)
}
export function site({base}){
 check((process.env.LOCALAPPDATA&&base===join(process.env.LOCALAPPDATA,'swc-c71'))||
  (dirname(base)===tmpdir()&&/^swc-c71-\w{6}$/.test(basename(base))))
 mkdirSync(base,{recursive:true});folder(base)
 const runtime=join(base,'runtime'),libs=join(base,'libraries'),catalog=join(base,'catalog.json')
 if(!readdirSync(base).length){
  mkdirSync(runtime);mkdirSync(libs)
  const entries=['测试库一','测试库二'].map(name=>({name,id:randomUUID()}))
  for(const entry of entries){
   const root=join(libs,entry.id);mkdirSync(root)
   put(join(root,'.c71-library.json'),entry);put(join(root,'.c71-owner.json'),{owner:null})
  }
  put(catalog,{format:1,entries,current:entries[0].id})
 }
 folder(runtime);folder(libs)
 const data=readJson(catalog)
 check(data.format===1&&data.entries?.length===2&&data.entries[0].id!==data.entries[1].id)
 const libraries=data.entries.map(({name,id})=>{
  check(typeof name==='string'&&/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id))
  const root=folder(join(libs,id)),marker=readJson(join(root,'.c71-library.json'))
  check(marker.id===id&&marker.name===name)
  return {root,id,name}
 })
 const find=id=>libraries.find(l=>l.id===id)
 check(find(data.current))
 return {base,runtime,libraries,get current(){return find(data.current)},select(id){
  check(find(id));put(catalog,{...data,current:id});data.current=id
 }}
}
// 同一实例持有独占文件；进程异常终止后仅回收已确认退出的实例。
export function acquire({runtime}){
 const lock=join(runtime,'instance.json'),guard=lock+'.reclaim'
 // 串行检查、清理和新建，避免两个进程根据同一个旧 PID 先后删除对方的新锁。
 // 回收本身异常中断时保留标记，不能再根据 PID 递归回收标记。
 try{writeFileSync(guard,'',{flag:'wx',mode:0o600})}catch(e){
  if(e.code==='EEXIST')throw Error('实例锁正在回收或上次回收中断，请核对运行状态后重试')
  throw e
 }
 try{
  if(lstatSync(lock,{throwIfNoEntry:false})){
   const {pid}=readJson(lock);check(Number.isSafeInteger(pid)&&pid>0)
   try{process.kill(pid,0);throw Error('测试服务正在运行，请先关闭原实例')}catch(e){if(e.code!=='ESRCH')throw e}
   unlinkSync(lock)
  }
  writeFileSync(lock,JSON.stringify({pid:process.pid}),{flag:'wx'})
 }finally{unlinkSync(guard)}
 let released=false
 return ()=>{if(!released&&readJson(lock).pid===process.pid){unlinkSync(lock);released=true}}
}
