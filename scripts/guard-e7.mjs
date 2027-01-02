// 只读取清单中的 Git 对象，不扫描私人目录；提交时核验真正进入索引的内容。
import {execFileSync} from 'node:child_process'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
const groups={
 'data':'categories.json',
 'extension':'address.js capture.js image.js manifest.json panel.html panel.js worker.js',
 'shared':'adjust.mjs compose.mjs plan-editor.mjs prompts.mjs protect.mjs reverse.mjs samples.mjs studio.mjs suggest.mjs workshop.mjs',
 'prototype7':'app.mjs attachments79.mjs bulk7.css bulk7.mjs chat78.css chat78.mjs client7.mjs collect74.css collect74.mjs creative7.css creative7.mjs dock.css dock.mjs icons.mjs intake7.css intake7.mjs live7.mjs markdown713.mjs model-admin712.mjs model.mjs panel.css panel.html partition75.mjs pics74.css pics74.mjs plans7.mjs reverse.css reverse.mjs share-key.mjs share.css share.mjs sharing7.css sharing7.mjs smart7.css smart7.mjs sync74.mjs workspace7.mjs',
 'prototype7/art':'1.svg 2.svg 3.svg 4.svg 5.svg 6.svg',
 'scripts':'backup-core7.mjs backup-d75.mjs backup-e7.mjs c71-backup.mjs compile.mjs launch-e7.mjs library-paths.mjs site-d75.mjs snapshot-core7.mjs supervisor-d75.mjs supervisor-e7.mjs worker-d75.mjs worker-e7.mjs release-e7.mjs pack-e7.mjs python-e7.mjs startup-e7.ps1 guard-e7.mjs',
 'server/pi-sdk':'native.mjs package-lock.json package.json providers713.mjs runtime.mjs skills72.mjs tools.mjs',
 'server/pi-sdk/skills':'art-prompt/SKILL.md game-art/SKILL.md game-art/references/readability.md image-analysis/SKILL.md library-standard/SKILL.md library-standard/references/examples.md library-standard/references/provenance.md office-documents/SKILL.md office-documents/references/workbook.md plan-summary/SKILL.md term-reuse/SKILL.md',
 'server':'reverse-prompt.mjs',
  'server/spaces':'admin712.mjs batch72.mjs blob713.mjs book713.mjs book713.py changes74.mjs chat711.mjs chat78.mjs context79.mjs durable.mjs files79.mjs files79.py finish75.mjs folder7.mjs handoff7d.mjs identity.mjs invite7e.mjs ledger.mjs libraries.mjs live.mjs live711.mjs material78.mjs media.mjs network7d.mjs organize.mjs original711.mjs personal.mjs photo72.mjs plans.mjs review.mjs service.mjs site.mjs site711.mjs site7e.mjs smart-model.mjs smart-terms.mjs smart.mjs storage.mjs submissions.mjs term-draft.mjs upload713.mjs vault712.mjs'
}
export const codeFiles=new Set(Object.entries(groups).flatMap(([dir,list])=>list.split(' ').map(name=>dir+'/'+name)))
export const safeFiles=new Set([...codeFiles,'.gitignore','.gitattributes','.githooks/pre-commit','README.md','AGENTS.md','docs/维护说明.md',
 '启动词库服务.bat','重启词库服务.bat','设置开机自动启动.bat','取消开机自动启动.bat',
  ...['e7-backup','e7-client','e7-invite','e7-invite-ui','e7-release','e7-site','e7-supervisor','project','chat8a','copy8a','history8b','receipt8b','ideas8c','markdown8c','folder7','libraries'].map(name=>'tests/'+name+'.test.mjs')])
export function checkContent(name,bytes){
 if(!safeFiles.has(name))throw Error('文件不在纯代码清单内')
 if(bytes.length>2*1024**2||bytes.includes(0))throw Error('拒绝二进制或超大文件：'+name)
 const s=new TextDecoder('utf8',{fatal:true}).decode(bytes)
 const risky=[/\bsk-[a-zA-Z0-9_-]{16,}/,/-----BEGIN [\w ]*PRIVATE KEY-----/,/\bBearer\s+[a-z\d_.-]{20,}/i,
  /[a-z]:[\\/]+Users[\\/]|\/(?:home|Users)\/[\w.-]+\//i,/\b(?:192\.168|172\.(?:1[6-9]|2\d|3[01])|10\.\d{1,3})\.\d{1,3}\.\d{1,3}\b/,
  /data:image\/\w+;base64,[\w+/]{100}/i,/['"](?:tokens|users|password|apiKey|access_token|secret|invite|inviteCode|privateKey)['"]\s*:\s*['"[{]/i,
  /"(?:kind|role)"\s*:\s*"(?:prompt|plan|term|user|assistant)"[^{}]{0,4096}"text"\s*:/i,
  /"format"\s*:\s*"(?:invite-e7-|swc-team7-|spaces-identity-|swc-spaces-|e7-index-)/i,
  /\b(?:apiKey|password|inviteCode|accessToken|secret)\s*[:=]\s*['"`][^'"`\r\n]{6,}['"`]/i,
  /(?:^|\n)\s*(?:export\s+)?[A-Z_]*(?:API_KEY|PASSWORD|ACCESS_TOKEN)\s*=\s*\S+/m]
 if(risky.some(re=>re.test(s)))throw Error('疑似凭据、本机信息或数据，请先人工检查：'+name)
}
export function checkedIndex(cwd,only=undefined){
 const run=(args,input)=>execFileSync('git',args,{cwd,input,maxBuffer:32*1024**2,stdio:['pipe','pipe','pipe']})
 const entries=[]
 for(const line of run(['ls-files','-s','-z']).toString().split('\0').filter(Boolean)){
  const name=line.slice(line.indexOf('\t')+1)
  if(only&&!only.has(name))continue
  if(!safeFiles.has(name))throw Error('提交被阻止：包含清单外文件，禁止提交业务资料')
  const match=/^100(?:644|755) ([a-f0-9]+) 0\t/.exec(line)
  if(!match)throw Error('不允许链接、子仓库或未解决的冲突')
  entries.push([name,match[1]])
 }
 if(entries.length!==(only??safeFiles).size)throw Error('纯代码清单不完整，请核对必需文件')
 const batch=run(['cat-file','--batch'],entries.map(([,id])=>id+'\n').join(''))
 let offset=0
 return new Map(entries.map(([name,id])=>{
  const end=batch.indexOf(10,offset),[oid,type,n]=batch.toString('ascii',offset,end).split(' ')
  if(end<offset||oid!==id||type!=='blob'||!/^\d+$/.test(n))throw Error('索引读取失败')
  const data=batch.subarray(end+1,end+1+Number(n));offset=end+2+Number(n)
  if(data.length!==Number(n)||batch[offset-1]!==10)throw Error('文件内容不完整')
  checkContent(name,data);return [name,data]
 }))
}
if(import.meta.main){
 try{
  const cwd=fileURLToPath(new URL('../',import.meta.url))
  if(resolve(cwd)!==resolve(process.cwd()))throw Error('请在纯代码仓库根目录运行')
  const files=checkedIndex(cwd)
  console.log('纯代码清单检查通过：'+files.size+' 个文件')
 }catch(e){console.error(e.status===undefined?e.message:'无法核验提交，已停止');process.exitCode=1}
}
