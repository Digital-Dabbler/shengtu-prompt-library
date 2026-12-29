import {execFile} from 'node:child_process'
import {documentPython} from './files79.mjs'

const maxBytes=20*1024**2
// 与工作簿图片共用本机 Pillow。只把选中的字节从标准输入交给独立进程，不传路径。
const probe=`import sys
from io import BytesIO
from PIL import Image
Image.MAX_IMAGE_PIXELS=24000000
with Image.open(BytesIO(sys.stdin.buffer.read()), formats=['PNG','JPEG','WEBP']) as image:
    if image.width * image.height > Image.MAX_IMAGE_PIXELS:
        sys.exit(2)
    image.load()
    print(Image.MIME[image.format])`

function imageType(bytes){
 return new Promise((resolve,reject)=>{
  const child=execFile(documentPython(),['-IB','-c',probe],{
   windowsHide:true,timeout:15000,killSignal:'SIGKILL',maxBuffer:16384
  },(err,out)=>{
   if(err?.code===2)return reject(Error('图片分辨率过大，请缩小后重新上传'))
   if(err?.killed)return reject(Error('图片验证超时或超出安全限制'))
   if(err||!['image/png','image/jpeg','image/webp'].includes(out.trim()))return reject(Error('图片损坏或格式不支持，请上传 PNG、JPEG 或 WebP 图片'))
   resolve(out.trim())
  })
  child.stdin.on('error',e=>{if(e.code!=='EPIPE')reject(Error('图片读取中断，请重试'))})
  child.stdin.end(bytes)
 })
}

// 与附件目录一致，按预览占位；旧消息没有原件也不能让后面的图号前移。
export async function originalImage(path,index){
 if(!Number.isSafeInteger(index)||index<1)throw Error('请指定从 1 开始的图片编号')
 for(const message of path){
  const count=message.images?.length??0
  if(index>count){index-=count;continue}
  const files=message.imageFiles
  const data=Array.isArray(files)&&files.length===count&&files[index-1]?.data
  if(!data)throw Error('这条消息没有可对应的图片原件，请重新上传原图')
  if(typeof data!=='string'||data.length>4*Math.ceil(maxBytes/3))throw Error('图片编码异常或超过 20 MB')
  const bytes=Buffer.from(data,'base64')
  if(bytes.length>maxBytes||bytes.toString('base64')!==data)throw Error('图片编码异常或超过 20 MB')
  return {type:'image',mimeType:await imageType(bytes),data}
 }
 throw Error('当前分支没有这个编号的图片')
}
