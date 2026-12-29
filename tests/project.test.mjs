import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {checkContent} from '../scripts/guard-e7.mjs'
import {allowed,entrypoints} from '../scripts/release-e7.mjs'
const root=new URL('../',import.meta.url)
test('插件目录即完整可加载包，服务端共享代码另存',()=>{
 const files=readdirSync(new URL('extension/',root)).sort()
 assert.deepEqual(files,['address.js','capture.js','image.js','manifest.json','panel.html','panel.js','worker.js'])
 assert.equal(JSON.parse(readFileSync(new URL('extension/manifest.json',root))).manifest_version,3)
 assert.ok(allowed('shared/prompts.mjs'))
})
test('四个启动入口与程序一致，PowerShell 使用带签名的 UTF-8 编码',()=>{
 for(const [name,cmd] of Object.entries(entrypoints()))assert.equal(readFileSync(new URL(name,root),'utf8').replaceAll('\r\n','\n'),cmd.replaceAll('\r\n','\n'))
 assert.equal(readFileSync(new URL('scripts/startup-e7.ps1',root),'utf8').charCodeAt(0),0xfeff)
})
test('拒绝资源库、私人备份及贴在说明中的模拟凭据',()=>{
 for(const name of ['libraries/a/data/terms.json','runtime/users.json','backups/index.json','data/prompts.json','other.zip'])assert.throws(()=>checkContent(name,Buffer.from('test')))
 assert.throws(()=>checkContent('README.md',Buffer.from('sk-'+'z'.repeat(35))))
})
