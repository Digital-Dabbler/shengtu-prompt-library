import {extname} from 'node:path'
import {parseFile} from './files79.mjs'

const docs=['docx','xlsx','pptx','pdf']
const texts='txt md markdown log csv tsv json jsonl yaml yml xml html htm css js mjs cjs jsx ts tsx py java c cpp h hpp cs go rs rb php swift kt sql sh vue toml ini'.split(' ')
const maxBytes=20*1024**2

function fileType(name){
 if(typeof name!=='string'||!name||name.length>255||/[\\/:*?"<>|\x00-\x1f\x7f]/.test(name)||
    /^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *\./i.test(name))throw Error('文件名无效，请改名后重试')
 const type=extname(name).slice(1).toLowerCase()
 if(!docs.includes(type)&&!texts.includes(type))throw Error('不支持这种文件格式，请选择文本、代码、DOCX、XLSX、PPTX 或 PDF')
 return type
}

// 只检查编码和字节数。仅末组可能有填充位，不必为校验生成整份原件副本。
function checkData(data,remaining){
 if(typeof data!=='string'||!data||data.length%4)throw Error('文件内容为空或编码有误')
 const padding=data.endsWith('==')?2:data.endsWith('=')?1:0
 const size=data.length/4*3-padding
 if(size>remaining)throw Error('普通文件合计不能超过 20 MiB，请分批发送')
 const tail=data.slice(-4)
 if(/[^A-Za-z0-9+/]/.test(data.slice(0,-4))||Buffer.from(tail,'base64').toString('base64')!==tail)throw Error('文件编码有误，请重新选择')
 return size
}

export function originals(files=[]){
 if(!Array.isArray(files))throw Error('附件必须是数组')
 if(files.length>8)throw Error('一次最多添加 8 个普通文件')
 let remaining=maxBytes
 return Array.from(files,file=>{
  const {name,data}=file??{}
  fileType(name)
  remaining-=checkData(data,remaining)
  return {name,data}
 })
}

// 每次处理 64 KiB 编码（完整四字符组），UTF-8 跨块交给同一个解码器。
function* plainChunks(data){
 const decoder=new TextDecoder('utf-8',{fatal:true}),step=65536
 for(let i=0;i<data.length;i+=step){
  const bytes=Buffer.from(data.slice(i,i+step),'base64')
  let text
  try{text=decoder.decode(bytes,{stream:i+step<data.length})}
  catch{throw Error('无法识别文本编码，请另存为 UTF-8 后重试')}
  if(/[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(text))throw Error('不是纯文本，请检查文件格式')
  yield text
 }
}

async function documentChunks(file,sheet){
 // 复用独立解析进程的超时、解压、段数和总字数保护。
 const {sections}=await parseFile(file)
 if(sheet){
  const section=sections.find(s=>s.label===`工作表 ${sheet}`)
  if(!section)throw Error('未找到该工作表或表内没有文字')
  return [section.text]
 }
 return sections.map((s,i)=>`${i?'\n\n':''}${s.label}\n${s.text}`)
}

// start 从 0 开始，按 Unicode 码点计数。只保留请求的片段，到达上限就停止解码。
export async function readOriginal(file,{start=0,limit=4000,sheet=''}={}){
 if(!Number.isSafeInteger(start)||start<0||!Number.isSafeInteger(limit)||limit<1)throw Error('读取范围无效，请填写非负起点和正整数长度')
 const type=fileType(file?.name)
 if(typeof sheet!=='string'||sheet&&(type!=='xlsx'||sheet.length>120))throw Error('工作表名无效，只有 XLSX 支持选择工作表')
 if(!docs.includes(type))checkData(file.data,maxBytes)
 const chunks=docs.includes(type)?await documentChunks(file,sheet):plainChunks(file.data)
 const result=[],count=Math.min(limit,12000)
 for(const chunk of chunks){
  if(start>=chunk.length&&!/[\uD800-\uDBFF]/.test(chunk)){start-=chunk.length;continue}
  for(const char of chunk){
   if(start>0){start--;continue}
   result.push(char)
   if(result.length===count)return result.join('')
  }
 }
 return result.join('')
}
