// 日常调试直接加载 extension。仅在对外分发时需要复制这七个文件。
// 分发时可写入默认服务器地址：打开侧栏即自动连接，不用手填。
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {checkContent,codeFiles} from './guard-e7.mjs'
export async function pack(dir,{address}={}){
 if(typeof dir!=='string'||!dir.trim())throw Error('请选择新空目录。')
 await mkdir(dir,{recursive:true})
 if((await readdir(dir)).length)throw Error('请选择新空目录，不覆盖已有内容。')
 for(const path of codeFiles){
  if(!path.startsWith('extension/'))continue
  const bytes=await readFile(new URL('../'+path,import.meta.url))
  checkContent(path,bytes)
  const name=path.slice('extension/'.length)
  // 默认地址只写进发布副本，不进 Git；address.js 自身的校验保持不变。
  const preset=address&&name==='address.js'?`\nconst defaultServer='http://${address}:47823/';\n`:''
  await writeFile(join(dir,name),preset?Buffer.concat([bytes,Buffer.from(preset)]):bytes,{flag:'wx'})
 }
}
if(import.meta.main)await pack(process.argv[2],{address:process.argv[3]})
