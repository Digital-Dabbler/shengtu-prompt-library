import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {checkContent} from '../scripts/guard-e7.mjs'
import {allowed,entrypoints} from '../scripts/release-e7.mjs'
import {categorySlots,previewText,results} from '../prototype7/model.mjs'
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

test('小词预览只显示分类、正文、备注；提示词仍保留有意义的标题',()=>{
 const row={kind:0,title:'标题',text:'正文<1>',note:'含义',category:'道具'}
 const html=previewText(row)
 assert.match(html,/道具.*正文&lt;1&gt;.*含义/s);assert.doesNotMatch(html,/标题/)
 assert.match(previewText({...row,category:''}),/未分类/)
 assert.match(previewText({...row,kind:2}),/标题/)
})
test('两行分类保留全部、当前选择和更多，宽屏放得下就显示全部',()=>{
 const widths=Array(18).fill(56)
 assert.deepEqual(categorySlots(widths,300,56,17),[0,1,2,3,4,5,6,7,17])
 assert.deepEqual(categorySlots(widths,300,56,3),[0,1,2,3,4,5,6,7,8])
 assert.equal(categorySlots(widths,600,56,17).length,18)
 assert.deepEqual(categorySlots([50,80,60,54,84],150,56,4),[0,1,4])
 const rows=[{kind:0,category:'材质',star:true,source:'个人',text:'wood'},{kind:0,category:'材质',source:'公共',text:'wood'}]
 assert.deepEqual(results(rows,{category:'材质',stars:true,q:'woo',source:'个人'})[0],[rows[0]])
})
