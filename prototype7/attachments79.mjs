// 仅处理用户主动选中的附件。原生会话在本页暂存普通文件原件，发送前不解析、不上传。
import {compressImage} from '../extension/spaces/prompts.mjs'

const pictures={jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',gif:'image/gif',bmp:'image/bmp'}
const types=Object.values(pictures)
const documents=['docx','xlsx','pptx','pdf']
const texts='txt md markdown log csv tsv json jsonl yaml yml xml html htm css js mjs cjs jsx ts tsx py java c cpp h hpp cs go rs rb php swift kt sql sh vue toml ini'.split(' ')
export const accept=[...Object.keys(pictures),...documents,...texts].map(ext=>'.'+ext).join(',')
export const lengthOf=f=>f.sections.reduce((n,s)=>n+s.text.length,0)

function classify(file,native){
 const ext=file.name?.match(/\.([a-z0-9]+)$/i)?.[1].toLowerCase()
 if(native&&ext==='xlsx'){
  if(!Number.isSafeInteger(file.size)||file.size<=0)throw Error('表格为空或大小无效。')
  if(file.name.length>255||/[\\/:*?"<>|\x00-\x1f\x7f]/.test(file.name))throw Error('文件名太长或含特殊字符，请改名后再试。')
  return {file,book:file}
 }
 if(!file.size||file.size>20*1024**2)throw Error('附件为空或超过 20 MB，请换一个。')
 const type=types.includes(file.type)?file.type:Object.hasOwn(pictures,ext)?pictures[ext]:null
 if(type)return {file,type}
 if(file.name?.length>255||/[\\/:\x00-\x1f\x7f]/.test(file.name))throw Error('文件名太长或含特殊字符，请改名后再试。')
 if(documents.includes(ext))return {file,parse:true}
 if(texts.includes(ext))return {file}
 throw Error('暂不支持这种格式，请改用常见图片、文本、代码、DOCX、XLSX、PPTX 或 PDF。')
}

function plainText(bytes){
 let text
 try{text=new TextDecoder('utf-8',{fatal:true}).decode(bytes)}
 catch{throw Error('无法识别文本编码，请另存为 UTF-8 后重试。')}
 if(/[\x00-\x08\x0b\x0e-\x1f\x7f]/.test(text))throw Error('不是纯文本，请检查文件格式。')
 if(text.length>300000)throw Error('每个文件最多 30 万字，请先拆分。')
 const sections=[]
 for(let i=0;i<text.length;){
  let end=Math.min(i+2000,text.length)
  if(end<text.length){
   const line=text.lastIndexOf('\n',end-1)
   if(line>i+1000)end=line+1
   else if(/[\uD800-\uDBFF]/.test(text[end-1]))end--
  }
  sections.push({label:`第 ${sections.length+1} 段`,text:text.slice(i,end)})
  i=end
 }
 return {sections,note:'按纯文本读取'}
}

function base64(bytes){
 if(bytes.toBase64)return bytes.toBase64()
 let data=''
 // 每块为 3 字节的整数倍，只有末块可能补齐。
 for(let i=0;i<bytes.length;i+=24576)data+=btoa(String.fromCharCode(...bytes.subarray(i,i+24576)))
 return data
}

// 仅在用户确认发送后读取表格，每块等服务确认后再读取下一块。
export async function uploadBooks(files,api){
 const docs=[],step=1024**2
 for(const {name,data,book} of files){
  if(!book){docs.push({name,data});continue}
  let uploadId
  for(let offset=0;offset<book.size;offset+=step){
   const end=Math.min(offset+step,book.size)
   const bytes=new Uint8Array(await book.slice(offset,end).arrayBuffer())
   if(bytes.length!==end-offset)throw Error('表格读取不完整，请重新选择。')
   const info=uploadId?{uploadId}:{name,size:book.size}
   const result=await api({op:'uploadBook',...info,offset,data:base64(bytes)})
   if(result?.offset!==end||typeof result.uploadId!=='string'||!result.uploadId||uploadId&&uploadId!==result.uploadId)throw Error('表格上传未完成，请重新发送。')
   uploadId=result.uploadId
  }
  docs.push({name,uploadId})
 }
 return docs
}

export async function readAttachments(input,draft,{active,confirmParse,api,privacy}){
 const native=privacy?.native===true
 const images=[...draft.images],files=[...draft.files],rows=input.map(file=>classify(file,native))
 const photos=rows.filter(x=>x.type).length
 const imageFiles=[...draft.imageFiles||[]]
 if(!native&&images.length+photos>30)throw Error('一次最多添加 30 张图片。')
 if(files.length+rows.length-photos>8)throw Error('一次最多添加 8 个普通文件。')
 if(native){
  const bytes=imageFiles.reduce((n,f)=>n+f.size,0)+rows.reduce((n,x)=>n+(x.type?x.file.size:0),0)
  if(bytes>20*1024**2)throw Error('原始图片合计超过 20 MB，请分批发送。')
  const total=files.reduce((n,f)=>n+(f.book?0:f.size),0)+rows.reduce((n,x)=>n+(x.type||x.book?0:x.file.size),0)
  if(total>20*1024**2)throw Error('普通文件合计超过 20 MB，请减少文件。')
 }else if(rows.some(x=>x.parse)&&!await confirmParse())return
 let chars=native?0:files.reduce((n,f)=>n+lengthOf(f),0),size=images.reduce((n,url)=>n+url.length,0)
 for(const {file,type,parse,book} of rows){
  if(!active())return
  if(book){files.push({name:file.name,size:file.size,book});continue}
  if(type){
   const blob=file.type===type?file:file.slice(0,file.size,type)
   const url=await compressImage(blob,undefined,undefined,types)
   size+=url.length
   if(size>12*1024**2)throw Error('压缩后图片合计超过 12 MB，请减少图片。')
   if(native)imageFiles.push({name:file.name||'图片',size:file.size,data:base64(new Uint8Array(await file.arrayBuffer()))})
   images.push(url);continue
  }
  const bytes=new Uint8Array(await file.arrayBuffer())
  if(!active())return
  if(native){files.push({name:file.name,size:file.size,data:base64(bytes)});continue}
  const {sections,note}=parse?await api({op:'parseFile',name:file.name,data:base64(bytes)}):plainText(bytes)
  if(!sections?.some(s=>s.text.trim()))throw Error('没有可读取的文字内容，请换一个文件。')
  if(sections.length>1000||sections.some(s=>s.label.length>120))throw Error('文件分段过多或标题过长，请先拆分。')
  const count=lengthOf({sections})
  if(count>300000)throw Error('每个文件最多 30 万字，请先拆分。')
  chars+=count
  if(chars>600000)throw Error('文件合计最多 60 万字，请减少文件。')
  files.push({name:file.name,size:file.size,sections,note})
 }
 return {images,files,...native&&{imageFiles}}
}
