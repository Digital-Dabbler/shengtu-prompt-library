import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync,readdirSync} from 'node:fs'
import {checkContent} from '../scripts/guard-e7.mjs'
import {allowed,entrypoints} from '../scripts/release-e7.mjs'
import {categorySlots,previewText,results} from '../prototype7/model.mjs'
import * as model from '../prototype7/model.mjs'
import {client7} from '../prototype7/client7.mjs'
import * as icons from '../prototype7/icons.mjs'
import {planTools} from '../prototype7/plans7.mjs'
const root=new URL('../',import.meta.url)
test('个人画面作用可检索、预览且复制只含正文；公共条目不混入私人说明',async()=>{
 const item={kind:'term',id:'a',scope:'mine',title:'轮廓光',text:'rim light',visualRole:'勾勒<轮廓>',browseCategory:'光线',termMetadata:true}
 const client=client7(async(url,options)=>({ok:true,json:async()=>url==='/session'?{current:'test'}:{items:JSON.parse(options.body).op==='list'?[item,{...item,id:'b',scope:'public',text:'other'}]:[]}}),{key:'test'})
 await client.start();const rows=await client.rows()
 assert.deepEqual(results(rows,{q:'勾勒'})[0].map(x=>x.id),['a']);assert.match(previewText(rows[0]),/勾勒&lt;轮廓&gt;/)
 assert.equal(model.itemCopyText(rows[0]),'rim light');assert.doesNotMatch(previewText(rows[1]),/勾勒/)
})
test('小词信息检查限定本人，旧词按缺项标注，不把缺少来源当作不合格',()=>{
 const raw={kind:'term',scope:'mine',termMetadata:true,title:'柔光',text:'soft light',browseCategory:'光线',visualRole:'柔化光线'}
 const rows=[raw,{...raw,visualRole:' '},{...raw,browseCategory:undefined,visualRole:undefined},{...raw,scope:'public',visualRole:''},{...raw,kind:'prompt'}].map((raw,i)=>Object.freeze({id:String(i),raw}))
 const report=model.termReport(rows,['光线']);assert.equal(report.total,3)
 assert.deepEqual(report.gaps.map(x=>x.missing),[['画面作用'],['分类','画面作用']]);assert.equal(rows[1].raw.visualRole,' ')
 assert.equal(model.termReport([{raw:{kind:'term',scope:'mine'}}],[]).unavailable,true)
})
test('私人来源只关联本人可见的准确编号，保留版本变化提醒，依据转义并标出原句',()=>{
 const term={raw:{scope:'mine',promptId:'a',sourcePromptVersion:'old'}},prompt={id:'a',kind:2,raw:{scope:'mine'},version:'new',title:'样例',text:'窗前的<柔光>照亮室内'}
 assert.equal(model.termSource(term,[{...prompt,raw:{scope:'public'}}]),undefined)
 assert.equal(model.termSource(term,[{...prompt,id:'other'}]),undefined)
 assert.equal(model.termSource(term,[prompt]),prompt)
 assert.match(model.termEvidence('<柔光>',prompt.text),/窗前的<mark>&lt;柔光&gt;<\/mark>照亮室内/)
 assert.equal(model.termEvidence('不同依据',prompt.text),'不同依据')
})
test('引用动作使用独立对话图标，选中后为对勾；仅新建使用方框加号',()=>{
 const {icon,reference}=icons
 assert.equal(new Set(['plus','spark','quote','create','browser','check'].map(icon)).size,6)
 assert.deepEqual(reference(false),{glyph:'quote',label:'引用到小库'})
 assert.deepEqual(reference(true),{glyph:'check',label:'已引用到小库'})
 for(const file of ['prototype7/app','prototype7/intake7','prototype7/reverse','shared/prompts','shared/reverse','shared/workshop','prototype7/dock']){
  const code=readFileSync(new URL(file+'.mjs',root),'utf8')
  assert.doesNotMatch(code,/添加到小库|给小库['"]|复用已有方案|['"]add['"],['"]plus['"]/)
 }
})
test('新建方案在列表刷新后返回保存结果，保持原有编辑路径',async t=>{
 const old=globalThis.document,fields={},calls=[]
 t.after(()=>{if(old)globalThis.document=old;else delete globalThis.document})
 globalThis.document={createElement(tag){const el={append(){},setAttribute(){},showModal(){},focus(){},close(){},remove(){},set name(key){fields[key]=this}}
  if(tag==='form')fields.form=el;return el},body:{append(){}}}
 const ctx={epoch:()=>1,api:async body=>{calls.push(body);return {items:[{id:'plan1'}],batch:'b'}},refresh:async()=>calls.push('refresh')}
 planTools(ctx).edit({},undefined,(id,result)=>calls.push([id,result.batch]))
 fields.title.value='方案';fields.text.value='正文';await fields.form.onsubmit({preventDefault(){}})
 assert.equal(calls[0].items[0].kind,'plan');assert.deepEqual(calls.slice(1),['refresh',['plan1','b']])
})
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

test('方案悬浮预览只显示转义后的正文，不重复标题或附带新旧说明',()=>{
 const plan={kind:1,title:'摄影配方',text:'闪光<1>。',note:'夜景',avoid:'逆光'}
 const expected='<p>闪光&lt;1&gt;。</p>'
 assert.equal(previewText({...plan,text:plan.text+'关联小词：硬光。来源：「样片」'}),expected)
 assert.equal(previewText({...plan,raw:{relatedTerms:'硬光',planSources:'样片'}}),expected)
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
