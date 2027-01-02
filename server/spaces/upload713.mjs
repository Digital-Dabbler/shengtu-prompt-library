// 单实例暂存：浏览器只能拿到随机编号，路径和归属只在本进程保存。
import {randomUUID} from 'node:crypto'
import {appendFileSync,lstatSync,mkdirSync,readdirSync,statfsSync,unlinkSync} from 'node:fs'
import {extname,join} from 'node:path'

const MiB=1024**2,ttl=30*60*1000
const stat=path=>lstatSync(path,{throwIfNoEntry:false})
function check(ok,message='表格暂存文件异常，请重新发送。'){
 if(!ok)throw Error(message)
}

export function createUploads(runtime){
 const dir=join(runtime,'uploads713'),pending=new Map()
 function directory(){
  check(stat(runtime)?.isDirectory()&&stat(dir)?.isDirectory())
 }
 check(stat(runtime)?.isDirectory())
 if(!stat(dir))mkdirSync(dir,{mode:0o700})
 directory()
 // 重启后旧编号已失效。只清理服务自己创建的普通文件，不跟随链接。
 for(const name of readdirSync(dir)){
  if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}\.part$/.test(name))continue
  const path=join(dir,name),info=stat(path)
  if(info?.isFile()&&info.nlink===1)unlinkSync(path)
 }
 function discard(row){
  directory()
  if(stat(row.path))unlinkSync(row.path)
  pending.delete(row.id);clearTimeout(row.timer)
 }
 function expire(row){
  try{discard(row)}catch{ /* 占用中的文件留待下次启动清理。 */ }
 }
 function owned(account,library,id){
  const row=pending.get(id)
  check(row&&row.account===account&&row.library===library,'表格上传已失效，请重新发送。')
  if(Date.now()>=row.expires){expire(row);throw Error('表格上传已过期，请重新发送。')}
  directory()
  const info=stat(row.path)
  check(info?.isFile()&&info.nlink===1&&info.size===row.offset&&info.ino===row.ino)
  return row
 }
 function dispatch(account,library,{op,name,size,uploadId,offset,data}){
  check(op==='uploadBook'&&typeof account==='string'&&account&&typeof library==='string'&&library)
  check(typeof data==='string'&&data.length&&data.length<=4*Math.ceil(MiB/3),'表格分块大小异常。')
  const bytes=Buffer.from(data,'base64')
  check(bytes.length<=MiB&&bytes.toString('base64')===data,'表格分块编码异常。')
  directory()
  let row
  if(uploadId===undefined){
   check(typeof name==='string'&&name.length<=255&&extname(name).toLowerCase()==='.xlsx'&&
    !/[\\/:*?"<>|\x00-\x1f\x7f]/.test(name)&&!/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *\./i.test(name),'表格文件名无效，请改名后重试。')
   check(Number.isSafeInteger(size)&&size>0,'表格大小无效。')
   check(pending.size<64&&[...pending.values()].filter(r=>r.account===account).length<16,'暂存表格过多，请稍后重试。')
   const id=randomUUID()
   row={id,account,library,name,size,offset:0,path:join(dir,id+'.part')}
  }else row=owned(account,library,uploadId)
  check(offset===row.offset&&offset+bytes.length<=row.size,'表格分块顺序或大小有误，请重新发送。')
  // 预留未传完的字节、转存原件的副本及系统余量。每块都重查，防止并发占满磁盘。
  const {bavail,bsize}=statfsSync(dir)
  let reserve=256*MiB+(offset===0?row.size*2:0)
  for(const r of pending.values())reserve+=2*r.size-r.offset
  check(bavail*bsize>=reserve,'暂存表格的磁盘空间不足，请清理空间后重试。')
  try{
   appendFileSync(row.path,bytes,{flag:offset?'a':'wx',mode:0o600})
  }catch(e){
   if(e.code!=='EEXIST')expire(row)
   throw Error('表格暂存失败，请检查磁盘空间和写入权限。')
  }
  if(!offset){row.ino=stat(row.path).ino;pending.set(row.id,row)}
  row.offset+=bytes.length;row.expires=Date.now()+ttl
  clearTimeout(row.timer);row.timer=setTimeout(()=>expire(row),ttl).unref()
  return {uploadId:row.id,offset:row.offset}
 }
 function take(account,library,id){
  const {name,path,size,offset}=owned(account,library,id)
  check(size===offset,'表格尚未上传完成，请重新发送。')
  return {name,path,size}
 }
 const busy=library=>[...pending.values()].some(row=>row.library===library&&row.expires>Date.now())
 return {dispatch,take,busy,remove:(account,library,id)=>discard(owned(account,library,id))}
}
