// 日常调试直接加载 extension。仅在对外分发时需要复制这七个文件。
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {checkContent,codeFiles} from './guard-e7.mjs'
export async function pack(dir){
 if(typeof dir!=='string'||!dir.trim())throw Error('请选择新空目录。')
 await mkdir(dir,{recursive:true})
 if((await readdir(dir)).length)throw Error('请选择新空目录，不覆盖已有内容。')
 for(const path of codeFiles){
  if(!path.startsWith('extension/'))continue
  const bytes=await readFile(new URL('../'+path,import.meta.url))
  checkContent(path,bytes)
  await writeFile(join(dir,path.slice('extension/'.length)),bytes,{flag:'wx'})
 }
}
if(import.meta.main)await pack(process.argv[2])
