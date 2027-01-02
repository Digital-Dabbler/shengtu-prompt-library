import {execFile} from 'node:child_process'
import {existsSync} from 'node:fs'
import {homedir} from 'node:os'
import {join,extname} from 'node:path'
import {fileURLToPath} from 'node:url'

const worker=fileURLToPath(new URL('./files79.py',import.meta.url))
const bundled=fileURLToPath(new URL('../../runtime/python/python.exe',import.meta.url))
const limit=20*1024*1024

// 发布包自带 Python 优先，其次才看本机已装环境；显式指定始终最高。
export function pythonPaths(){
 const runtime=join('dsh-runtimes','dsh-primary-runtime','dependencies','python','python.exe')
 const paths=[bundled]
 if(process.env.LOCALAPPDATA)paths.push(join(process.env.LOCALAPPDATA,'DeepSeek Harness',runtime))
 paths.push(join(homedir(),'.dsh',runtime))
 return paths
}
export function documentPython(){
 const python=process.env.SWC_DOC_PYTHON||pythonPaths().find(p=>existsSync(p))
 if(!python||!existsSync(python)||!existsSync(worker))throw Error('找不到文档解析组件，请重新生成发布包，或用 SWC_DOC_PYTHON 指定可用的 Python')
 return python
}

// 不传文件名，不经命令行解释器；原文件只走标准输入，失败时不转发含本地路径的错误。
function extract(type,bytes){
 return new Promise((resolve,reject)=>{
  const child=execFile(documentPython(),['-IB',worker,type],{
   windowsHide:true,timeout:15000,killSignal:'SIGKILL',maxBuffer:3*1024*1024
  },(err,output)=>{
   if(err)return reject(Error(err.killed?'文档解析超时或超出安全限制，请拆分文件':'本机文档解析失败，请检查文件或解析组件'))
   try{
    const result=JSON.parse(output)
    if(result.error)reject(Error(result.error))
    else resolve(result)
   }catch{reject(Error('文档解析结果异常，请检查文件'))}
  })
  child.stdin.on('error',err=>{if(err.code!=='EPIPE')reject(Error('文档读取中断，请重试'))})
  child.stdin.end(bytes)
 })
}

export async function parseFile(input){
 const {name,data}=input??{}
 if(typeof name!=='string'||!name.trim()||name.length>255||/[\\/:\x00-\x1f]/.test(name))throw Error('文件名无效')
 const type=extname(name).slice(1).toLowerCase()
 if(!['docx','xlsx','pptx','pdf'].includes(type))throw Error('只支持 docx、xlsx、pptx、pdf 格式')
 if(typeof data!=='string'||!data)throw Error('文件内容为空或编码有误')
 if(data.length>4*Math.ceil(limit/3))throw Error('文件不能超过 20 MiB')
 const bytes=Buffer.from(data,'base64')
 if(bytes.length>limit)throw Error('文件不能超过 20 MiB')
 if(bytes.toString('base64')!==data)throw Error('文件编码有误，请重新选择')
 return {name,...await extract(type,bytes)}
}
