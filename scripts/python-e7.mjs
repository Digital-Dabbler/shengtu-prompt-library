// 为发布包准备自带 Python：只保留项目用到的库，运行时不依赖 DSH 或外部安装。
import {execFileSync} from 'node:child_process'
import {cpSync,existsSync,readdirSync,rmSync,statSync} from 'node:fs'
import {homedir} from 'node:os'
import {dirname,join} from 'node:path'

export const libraries=['PIL','docx','pptx','openpyxl','lxml','pypdf','xlsxwriter','et_xmlfile','typing_extensions.py']
// 解析文档、读取工作簿和验证图片实际需要的导入；发布前用打包后的副本亲自执行一次。
export const imports='import PIL,docx,pptx,openpyxl,lxml,pypdf,xlsxwriter'
const unused=['tcl','include','libs','Scripts','Doc','Tools','Lib\\test','Lib\\idlelib','Lib\\tkinter']
const check=(ok,message)=>{if(!ok)throw Error(message)}
const file=path=>existsSync(path)&&statSync(path).isFile()

// 显式指定的优先；其次已装好全部库的本机 Python。这里只决定复制来源，不影响运行时。
// SWC_DOC_PYTHON 在运行期指向解释器，打包期也接受同一个值（自动取所在目录）。
const asDir=value=>value&&file(value)?dirname(value):value
function candidates(explicit){
 const runtime=join('dsh-runtimes','dsh-primary-runtime','dependencies','python')
 const list=[asDir(explicit),asDir(process.env.SWC_DOC_PYTHON)]
 if(process.env.LOCALAPPDATA)list.push(join(process.env.LOCALAPPDATA,'DeepSeek Harness',runtime))
 list.push(join(homedir(),'.dsh',runtime),'C:\\Python312','C:\\Python311','C:\\Python310')
 return [...new Set(list.filter(Boolean))]
}
function usable(dir,run){
 if(!file(join(dir,'python.exe')))return false
 try{run(join(dir,'python.exe'),['-IB','-c',imports],{stdio:'pipe',timeout:30000});return true}catch{return false}
}
export function pythonSource({explicit,run=execFileSync}={}){
 const found=candidates(explicit).find(dir=>usable(dir,run))
 if(found)return found
 try{
  const path=run('python',['-IB','-c',`${imports};import sys;print(sys.executable)`],{stdio:'pipe',timeout:30000}).toString().trim()
  if(file(path)&&usable(dirname(path),run))return dirname(path)
 }catch{}
 check(false,'找不到装齐解析库的 Python。请安装 Python 3.12，或用 SWC_DOC_PYTHON 指向已装好 lxml、openpyxl、Pillow、python-docx、python-pptx、pypdf 的目录')
}
function sizeOf(dir){
 let total=0
 for(const entry of readdirSync(dir,{withFileTypes:true})){
  const path=join(dir,entry.name)
  if(entry.isDirectory())total+=sizeOf(path)
  else if(entry.isFile())total+=statSync(path).size
 }
 return total
}

// 复制后删掉运行用不到的部分；最后用副本自身导入一次，坏了立刻失败，不产出半成品。
export async function preparePython(target,{source,run=execFileSync,log=console.log}={}){
 const from=source??pythonSource({run})
 check(file(join(from,'python.exe')),'源 Python 不完整，请重新指定：'+from)
 log('正在准备自带 Python 运行时（只保留项目需要的库）…')
 rmSync(target,{recursive:true,force:true})
 cpSync(from,target,{recursive:true})
 for(const name of unused)rmSync(join(target,name),{recursive:true,force:true})
 const site=join(target,'Lib','site-packages')
 if(existsSync(site))for(const entry of readdirSync(site)){
  if(!libraries.includes(entry)&&!entry.endsWith('.pth')&&!entry.endsWith('.dist-info'))rmSync(join(site,entry),{recursive:true,force:true})
 }
 const python=join(target,'python.exe')
 try{run(python,['-IB','-c',imports],{stdio:'pipe',timeout:60000})}
 catch{rmSync(target,{recursive:true,force:true});throw Error('自带的 Python 无法导入解析库，已停止打包')}
 const bytes=sizeOf(target)
 log(`自带 Python 已就绪：${Math.round(bytes/1024**2)} MB`)
 return {from,python,bytes}
}
