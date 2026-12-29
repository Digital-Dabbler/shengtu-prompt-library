import {execFile} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {documentPython} from './files79.mjs'

const worker=fileURLToPath(new URL('./book713.py',import.meta.url))

// path 仅由上层从已授权的本地原件解析，不能直接采用模型提供的路径。
export async function inspectBook(path,{action,sheet,range,index}={}){
 if(!['sheets','range','images','image'].includes(action))throw Error('不支持此工作簿操作')
 if(action!=='sheets'&&!(typeof sheet==='string'&&sheet.length>0&&sheet.length<=128||Number.isSafeInteger(sheet)&&sheet>0))throw Error('请指定工作表原名或从 1 开始的序号')
 if(action==='range'&&(typeof range!=='string'||range.length>32))throw Error('请指定单元格范围，例如 A1:D10')
 if(action==='image'&&(!Number.isSafeInteger(index)||index<1))throw Error('请指定从 1 开始的图片编号')
 const input=JSON.stringify({path,action,sheet:action==='sheets'?undefined:sheet,range:action==='range'?range:undefined,index:action==='image'?index:undefined})
 return new Promise((resolve,reject)=>{
  const child=execFile(documentPython(),['-IB',worker],{windowsHide:true,timeout:15000,killSignal:'SIGKILL',maxBuffer:12*1024**2},(err,output)=>{
   if(err)return reject(Error('工作簿读取失败、超时或超出安全限制'))
   try{
    const result=JSON.parse(output)
    if(result.error)reject(Error(result.error))
    else resolve(result)
   }catch{reject(Error('工作簿读取结果异常'))}
  })
  child.stdin.on('error',()=>reject(Error('工作簿读取中断')))
  child.stdin.end(input)
 })
}
