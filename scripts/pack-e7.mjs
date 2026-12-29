// 仅生成统一插件包，不接收站点或模型配置。node scripts/pack-e7.mjs 新空目录
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
const source=(folder,file)=>readFile(new URL(`../extension/${folder}/${file}`,import.meta.url),'utf8')

// 复用经过验证的选文和取图实现。去除旧版全局配对读取，目标只能由新后台传入。
function capture(code){
  const start=code.indexOf('function status('),end=code.indexOf('chrome.contextMenus.onClicked.addListener(')
  const body=code.slice(start,end).replace('async function collect(info, tab) {','async function collect(info, tab, active) {')
    .replace("  const {active} = await session.get('active');",'')
  if(start<0||end<=start||!body.includes('collect(info, tab, active)')||/\bsession\b|\bsite\b|onMessage|importScripts/.test(body)){
    throw Error('收集逻辑有变化，请检查站点隔离后再打包。')
  }
  return body.trimEnd()+'\n'
}
export async function pack(dir){
  if(typeof dir!=='string'||!dir.trim())throw Error('请选择新空目录。')
  const files={'image.js':await source('collector74','image.js'),'capture.js':capture(await source('collector74','worker.js'))}
  for(const file of ['address.js','worker.js','panel.html','panel.js','manifest.json'])files[file]=await source('collector7e',file)
  await mkdir(dir,{recursive:true})
  if((await readdir(dir)).length)throw Error('请选择新空目录，不覆盖已有内容。')
  for(const [file,body] of Object.entries(files))await writeFile(join(dir,file),body,{flag:'wx'})
}
if(import.meta.main){
  if(process.argv.length!==3)throw Error('只接受一个输出目录，无须指定服务器地址。')
  await pack(process.argv[2])
}
