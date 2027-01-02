import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,randomBytes} from 'node:crypto'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,renameSync,readdirSync,rmSync,existsSync,symlinkSync,linkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {config7e,init7e,migrate7e,site7e,backupRoot7e,inspectRecovered7e} from '../server/spaces/site7e.mjs'

test('升级只收空的内置备用词库，有资料时保留现场并拒绝自动删除',async t=>{
 const root=mkdtempSync(join(tmpdir(),'swc-e7-')),config=config7e(root)
 t.after(()=>rmSync(root,{recursive:true,force:true,maxRetries:3}))
 const env=init7e(config,{names:['团队词库','备用词库']})
 assert.equal(env.libraries.length,2)
 const registry=join(config.base,'runtime','libraries.json')
 put(registry,{format:1,siteId:env.siteId,entries:env.libraries.map(({id,name})=>({id,name})),removed:[]})
 put(join(config.base,'runtime','library-required.json'),{format:1,siteId:env.siteId})
 assert.equal(migrate7e(config),true)
 assert.deepEqual(site7e(config).libraries.map(l=>l.name),['团队词库'])
 assert.equal(readdirSync(join(config.base,'libraries')).length,1)
 assert.deepEqual(readJson(registry).entries.map(e=>e.name),['团队词库'])
 assert.equal(migrate7e(config),false)
 const other=mkdtempSync(join(tmpdir(),'swc-e7-')),otherConfig=config7e(other)
 t.after(()=>rmSync(other,{recursive:true,force:true,maxRetries:3}))
 const older=init7e(otherConfig,{names:['团队词库','备用词库']}),file=join(older.libraries[1].root,'.spaces.json')
 put(file,{...readJson(file),files:{样本:'hash'}})
 assert.throws(()=>migrate7e(otherConfig),/资料/)
 assert.equal(readdirSync(join(otherConfig.base,'libraries')).length,2)
})
import {put,readJson} from '../server/spaces/site.mjs'
import {site711} from '../server/spaces/site711.mjs'
import {identity} from '../server/spaces/identity.mjs'
import {openStorage} from '../server/spaces/storage.mjs'
import {connect,approvedBatch,undoApprovedBatch} from '../server/spaces/service.mjs'
import {smartIntake} from '../server/spaces/smart.mjs'
import {termEditFields} from '../server/spaces/smart-terms.mjs'
import {materials} from '../server/spaces/material78.mjs'
import {fromSelection} from '../prototype7/plans7.mjs'
import {checkedTerms} from '../server/spaces/term-draft.mjs'

test('轻量化：偏好、已读和收藏值不变时不重复落盘，失效对象仍拒绝',t=>{
 const {run,id,store}=personalSpace(t);const {item}=run({op:'favorite',text:'示例'})
 let commits=0;const spy=connect({...store,commit(...args){commits++;return store.commit(...args)}},id,null,'person',undefined,{integrated:true})
 for(const req of [{op:'panel',key:'theme',value:'light'},{op:'panel',key:'plans',value:{x:[1]}},{op:'mark',id:item.id,seen:true},{op:'mark',id:item.id,star:true}]){
  const before=commits;spy(req);spy(structuredClone(req));assert.equal(commits,before+1)
 }
 run({op:'delete',id:item.id,version:item.version});assert.throws(()=>spy({op:'mark',id:item.id,star:true}))
})
test('批量候选：100 条带来源仅取一次可见列表，批准时重新核验版本与权限',t=>{
 const {run}=personalSpace(t),source=run({op:'favorite',text:'原句',title:'试验'}).item
 let reads=0
 const api=materials(req=>{if(req.op==='list'||req.op==='prompts')reads++;return run(req)})
 const rows=Array.from({length:100},(_,i)=>({title:'测试'+i,text:'texture '+i,quote:'原句',browseCategory:'材质',visualRole:'影响质感',sourcePromptId:source.id,sourcePromptVersion:source.version}))
 const {ready}=checkedTerms(rows,api);assert.equal(ready.length,100);assert.equal(reads,1)
 run({op:'metadata',id:source.id,version:source.version,title:'新版本'})
 assert.throws(()=>api.approveItems(ready),/版本/);assert.equal(reads,2);assert.equal(run({op:'list'}).items.length,1)
})
test('批量候选：复用索引不改变同批顺序、重复提示和字面文字，不跨批缓存',t=>{
 const {run}=personalSpace(t);let reads=0
 const api=materials(req=>{if(req.op==='list')reads++;return run(req)})
 const row={title:'测试',text:'soft light',quote:'原句',browseCategory:'光线',visualRole:'柔化光线'}
 const rows=[row,{...row,text:' SOFT  LIGHT '},{...row,text:'SOFT LIGHT',browseCategory:'字体与文字'},{...row,title:''}]
 const r=checkedTerms(rows,api);assert.deepEqual(r.accepted,[0,2]);assert.ok(rows[1].duplicate);assert.match(r.errors[0],/第 4 项/);assert.equal(reads,1)
 api.approveItems(r.ready);assert.equal(reads,2);assert.equal(checkedTerms([row],api).ready.length,0);assert.ok(row.duplicate);assert.equal(reads,3)
})

function linked(t){
 const x=personalSpace(t),{run,id,store}=x,api=materials(run)
 const internal=connect(store,id,null,'person',undefined,{integrated:true,smart:true})
 const first=randomUUID(),second=randomUUID(),term={kind:'term',title:'窗光',text:'window light',quote:'窗光',status:'machine-only',browseCategory:'光线',visualRole:'照亮轮廓'}
 const a=internal({op:'smartSave',text:'窗光甲',title:'甲',terms:[term],sourceId:first,termOrigin:'文字提词'})
 const b=internal({op:'smartSave',text:'窗光乙',title:'乙',terms:[term],sourceId:second,termOrigin:'文字提词'})
 const used=['exact:window light','plain:window light'],path=`members/${id}/data/smart.json`
 const jobs=[a,b].map((r,i)=>({id:i?second:first,kind:'text',state:'done',savedId:r.item.id,group:i?'b':'a',batch:r.batch,used}))
 store.commit({[path]:{jobs,links:[{savedId:b.item.id,batch:b.batch,used}]}},()=>{})
 const row=run({op:'list'}).items.find(x=>x.kind==='term')
 return {...x,api,internal,a,b,first,row,path}
}
test('素材独立：历史使用不锁助手修改、删除和撤销，原提示词与版本保护不变',t=>{
 const {api,run,row,a,b,other}=linked(t),{kind,id,version}=row
 const edit=api.prepareItem({action:'edit',kind,id,version,text:'daylight'})
 api.approveItems([edit]);assert.throws(()=>api.approveItems([edit]),/版本/)
 const current=run({op:'detail',id});const del=api.prepareItem({action:'delete',kind,id,version:current.version})
 const {batch}=api.approveItems([del]);assert.throws(()=>run({op:'detail',id}));assert.throws(()=>other({op:'detail',id}))
 api.undoBatch(batch);assert.equal(run({op:'detail',id}).text,'daylight')
 for(const r of [a,b])assert.equal(run({op:'detail',id:r.item.id}).text,r.item.text)
})
test('素材独立：单项撤销与整组撤销不动其他收录，仍保护后续手改',t=>{
 for(const mode of ['item','batch','group','changed']){
  const {run,store,internal,row,first,id,a,b}=linked(t),smart=smartIntake();t.after(()=>smart.close())
  const act=body=>smart.dispatch(store,id,internal,body)
  if(mode==='item'){
   act({action:'removeTerm',id:first,termId:row.id});assert.throws(()=>run({op:'detail',id:row.id}));act({action:'restoreTerm',id:first,termId:row.id})
  }else if(mode==='batch')run({op:'undo',scope:'mine',batch:a.batch})
  else if(mode==='changed'){
   run({op:'save',items:[{...row,text:'新版本'}]});assert.throws(()=>act({action:'groupUndo',group:'a'}),/版本/);assert.equal(run({op:'detail',id:row.id}).text,'新版本')
  }else act({action:'groupUndo',group:'a'})
  assert.equal(run({op:'detail',id:b.item.id}).text,'窗光乙')
  if(['batch','group'].includes(mode))assert.throws(()=>run({op:'detail',id:row.id}))
 }
})
test('素材独立：新方案只存固定正文，不以来源编号或快照作为条件',t=>{
 const {run,row}=linked(t),plan=fromSelection([row]);assert.equal(plan.refs,undefined)
 run({op:'delete',id:row.id,version:row.version})
 const [saved]=run({op:'save',items:[{kind:'plan',title:'独立',...plan,refs:[row.id]}]}).items
 assert.deepEqual(saved.refs,[]);assert.deepEqual(saved.snapshots,[]);assert.equal(saved.text,'window light')
})
test('素材独立：旧方案先核对固定正文，禁止静默改词、过期确认和恢复悬空引用',t=>{
 const {store,id,run,row,api}=linked(t),path=`members/${id}/data/assets.json`
 const old={id:randomUUID(),version:randomUUID(),title:'旧方案',kind:'plan',text:'旧说明',refs:[row.id],snapshots:[{kind:'term',title:'历史',text:'旧快照'}]}
 store.commit({[path]:[...store.read(path),old]},()=>{})
 const del={action:'delete',kind:'term',id:row.id,version:row.version}
 assert.throws(()=>api.prepareItem(del),/旧方案/)
 assert.throws(()=>run({op:'save',items:[{...row,text:'替换'}]}),/旧方案/)
 const item={kind:'plan',id:old.id,version:old.version,title:old.title,text:'旧说明\nwindow light',frozen:true}
 assert.throws(()=>run({op:'save',items:[{...item,refVersions:['过期']}]}),/版本/)
 const r=run({op:'save',items:[{...item,refVersions:[row.version]}]})
 api.approveItems([api.prepareItem(del)])
 const saved=run({op:'detail',id:old.id});assert.equal(saved.text,item.text);assert.deepEqual(saved.refs,[]);assert.equal(saved.snapshots[0].text,'旧快照')
 assert.throws(()=>run({op:'undo',scope:'mine',batch:r.batch}),/旧方案/)
 assert.equal(run({op:'detail',id:old.id}).text,item.text)
})
test('旧方案引用未变时，助手修改、删除与手动固定均可原样撤销',t=>{
 for(const action of ['edit','delete','freeze']){
  const {store,id,run,row,api}=linked(t),path=`members/${id}/data/assets.json`
  const old={id:randomUUID(),version:randomUUID(),title:'旧方案',kind:'plan',text:'说明',refs:[row.id],snapshots:[]}
  store.commit({[path]:[...store.read(path),old]},()=>{})
  const result=action==='freeze'?run({op:'save',items:[{...old,text:'完整正文',frozen:true,refVersions:[row.version]}]}):api.approveItems([api.prepareItem({kind:'plan',action,id:old.id,version:old.version,title:'新标题'})])
  if(action==='freeze')run({op:'undo',scope:'mine',batch:result.batch});else api.undoBatch(result.batch)
  const restored=run({op:'detail',id:old.id});assert.equal(restored.text,'说明');assert.deepEqual(restored.refs,[row.id]);assert.equal(restored.title,old.title)
 }
})
test('素材独立：撤销固定、恢复旧方案都不得悄悄改绑到新词文',t=>{
 for(const action of ['freeze','delete']){
  const {store,id,run,row}=linked(t),path=`members/${id}/data/assets.json`
  const old={id:randomUUID(),version:randomUUID(),title:'旧方案',kind:'plan',text:'说明',refs:[row.id],snapshots:[]}
  store.commit({[path]:[...store.read(path),old]},()=>{})
  const result=action==='freeze'?run({op:'save',items:[{...old,text:'正文',frozen:true,refVersions:[row.version]}]}):run({op:'delete',id:old.id,version:old.version})
  run({op:'save',items:[{...row,text:'new light'}]})
  assert.throws(()=>run({op:'undo',scope:'mine',batch:result.batch}),/旧方案/)
  if(action==='freeze')assert.throws(()=>run({op:'restoreVersion',id:old.id,batch:result.batch,version:result.items[0].version}),/旧方案/)
 }
})
test('素材独立：旧版正文未固定时，历史预览保留当时词文，不凭当前名称恢复',t=>{
 const {store,id,run,row,api}=linked(t),path=`members/${id}/data/assets.json`
 const plan={id:randomUUID(),version:randomUUID(),title:'示例',kind:'plan',text:'独立说明',refs:[row.id],snapshots:[]}
 store.commit({[path]:[...store.read(path),plan]},()=>{})
 const {batch}=run({op:'delete',id:plan.id,version:plan.version})
 run({op:'save',items:[{...row,text:'new light'}]})
 const item=run({op:'trash'}).items[0].asset;assert.equal(item.legacyWords[0].text,'window light')
 assert.throws(()=>api.prepareItem({action:'restore',kind:'plan',id:plan.id,batch}),/旧方案/)
})
test('素材独立：源提示词删除后保留原始名称与依据，不再链接失效编号',t=>{
 const {run,row,a}=linked(t);run({op:'delete',id:a.item.id,version:a.item.version})
 const d=run({op:'detail',id:row.id});assert.equal(d.termQuote,'窗光');assert.equal(d.sourceTitle,'甲');assert.equal(d.promptId,undefined)
})
test('素材独立：新收录仅记录复用名称，清理记录不会另存锁；撤销复用批不删旧词',async t=>{
 const {id,store,run}=personalSpace(t),internal=connect(store,id,null,'person',undefined,{integrated:true,smart:true})
 const smart=smartIntake(async()=>({terms:[{title:'雾',text:'mist',quote:'雾',visualRole:'柔化远景',browseCategory:'场景'}]}));t.after(()=>smart.close())
 const act=body=>smart.dispatch(store,id,internal,body)
 for(const group of ['a','b','c']){
  act({action:'texts',group,texts:['雾'+group],auto:true});while(smart.busy())await new Promise(r=>setImmediate(r))
 }
 const jobs=act({action:'list'}).jobs;const job=jobs.find(j=>j.group==='b');assert.deepEqual(job.reusedTitles,['雾']);assert.equal(job.used,undefined)
 act({action:'remove',id:job.id});assert.equal(store.read(`members/${id}/data/smart.json`).links,undefined)
 act({action:'groupUndo',group:'c'});assert.equal(run({op:'list'}).items.filter(x=>x.kind==='term').length,1)
})

function personalSpace(t){
 const dir=mkdtempSync(join(tmpdir(),'swc-spaces-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const store=openStorage(dir),owner=randomUUID(),id=randomUUID()
 const personal=account=>connect(store,account,owner,'person',undefined,{integrated:true})
 return {dir,store,run:personal(id),other:personal(owner),id}
}
test('仅本人能查小词画面作用与来源，引文仅在单项详情显示，同名及公共提示词不可冒充来源',t=>{
 const {run,other,id,store}=personalSpace(t),path=`members/${id}/data/assets.json`
 const row={kind:'term',id:randomUUID(),version:randomUUID(),title:'侧光',text:'side light',refs:[],snapshots:[],
  browseCategory:'光线',visualRole:'从侧面塑造立体感',status:'approved',source:{origin:'小库拆词',quote:'原句只在详情可见',promptId:randomUUID(),promptVersion:randomUUID()}}
 const prompt={kind:'prompt',id:row.source.promptId,version:row.source.promptVersion,title:'侧光',text:'完整提示词',refs:[],snapshots:[]}
 const published={...row,id:randomUUID()}
 store.commit({[path]:[row,prompt],'data/assets.json':[published]},()=>{})
 const [term,ready,shared]=run({op:'list'}).items
 assert.equal(term.visualRole,row.visualRole);assert.equal(term.termStatus,'approved');assert.equal(term.termMetadata,true)
 assert.equal(term.termOrigin,'小库拆词');assert.equal(term.hasQuote,true);assert.equal(term.promptId,ready.id)
 assert.equal(term.sourcePromptVersion,prompt.version);assert.equal(term.termQuote,undefined)
 const detail=run({op:'detail',id:term.id});assert.equal(detail.termQuote,row.source.quote);assert.equal(detail.promptId,prompt.id)
 assert.equal(detail.termMetadata,true);assert.equal(detail.visualRole,row.visualRole)
 assert.throws(()=>other({op:'detail',id:term.id}))
 for(const result of [shared,other({op:'detail',id:published.id}),run({op:'assistant'}).items[0],run({op:'export'}).items[0]]){
  for(const key of ['visualRole','termQuote','termMetadata','termOrigin','hasQuote','termStatus','promptId','source'])assert.ok(!(key in result))
 }
 store.commit({[path]:[row],'data/assets.json':[prompt]},()=>{})
 assert.equal(run({op:'list'}).items[0].promptId,undefined);assert.equal(run({op:'detail',id:term.id}).promptId,undefined)
 const edit={kind:'term',id:row.id,version:row.version,title:row.title,text:row.text,browseCategory:'构图',visualRole:'  突出画面中心  ',source:{quote:'伪造'}}
 run({op:'save',items:[edit]});assert.throws(()=>run({op:'save',items:[edit]}))
 const updated=run({op:'detail',id:row.id});assert.equal(updated.termQuote,row.source.quote)
 assert.equal(updated.visualRole,'突出画面中心');assert.equal(updated.browseCategory,'构图');assert.equal(updated.termStatus,'machine-only')
 const old=run({op:'versions',id:row.id}).items[0].asset;assert.equal(old.visualRole,row.visualRole);assert.equal(old.termQuote,undefined)
 run({op:'share',items:[{id:row.id,version:updated.version}]})
 const [copy]=store.read('submissions/queue.json');assert.equal(copy.visualRole,undefined);assert.equal(copy.termQuote,undefined);assert.ok(!JSON.stringify(copy).includes(row.source.quote))
 run({op:'delete',id:row.id,version:updated.version});assert.equal(run({op:'trash'}).items[0].asset.visualRole,updated.visualRole)
})
test('旧词分类、作用未修改时不强制修复，新增无效值仍拒绝',()=>{
 const previous={title:'侧光',browseCategory:'旧分类',visualRole:'侧光'}
 assert.deepEqual(termEditFields({...previous,browseCategory:'光线'},previous),{browseCategory:'光线',visualRole:'侧光'})
 assert.deepEqual(termEditFields({...previous,visualRole:'光从侧面照入'},previous),{browseCategory:'旧分类',visualRole:'光从侧面照入'})
 assert.throws(()=>termEditFields({title:'明暗过渡'},{title:'柔光',visualRole:'明暗过渡'}),/画面作用/)
})
test('旧小词缺项可保留；手动新增标明来源，编辑校验分类与画面作用',t=>{
 const {run,id,store}=personalSpace(t)
 const old={kind:'term',title:'冷光',text:'cool illumination'}
 const [initial]=run({op:'save',items:[old]}).items
 run({op:'save',items:[{...initial,title:'冷光测试'}]})
 const row=run({op:'detail',id:initial.id})
 assert.equal(row.termMetadata,true);assert.equal(row.hasQuote,false);assert.equal(row.termOrigin,'')
 const edit=fields=>run({op:'save',items:[{kind:'term',id:row.id,version:row.version,title:row.title,text:row.text,...fields}]})
  for(const visualRole of [null,'','   ','光线','。。。','冷光测试','字'.repeat(501)])assert.throws(()=>edit({visualRole}),/画面作用/)
 assert.throws(()=>edit({browseCategory:'错误分类'}),/分类/)
 edit({visualRole:'使画面呈冷色'})
 const smart=smartIntake();t.after(()=>smart.close())
 const internal=connect(store,id,null,'person',undefined,{integrated:true,smart:true})
  assert.throws(()=>smart.dispatch(store,id,internal,{action:'manual',title:'轮廓光',text:'rim light'}),/分类|画面作用/)
  smart.dispatch(store,id,internal,{action:'manual',title:'轮廓光',text:'rim light',browseCategory:'光线',visualRole:'用亮边勾勒主体轮廓'})
 const [,manual]=run({op:'list'}).items;assert.equal(manual.termOrigin,'手动新增');assert.equal(manual.hasQuote,false)
 assert.equal(manual.visualRole,'用亮边勾勒主体轮廓')
})
test('智能收录只给新小词记录原提示词版本，改名后保留原版本，按作用可搜到本人小词',t=>{
 const {run,id,store}=personalSpace(t)
 const internal=connect(store,id,null,'person',undefined,{integrated:true,smart:true})
 const term={kind:'term',title:'侧光',text:'side lighting',visualRole:'使面部轮廓立体',browseCategory:'光线',status:'machine-only',quote:'原文依据'}
 internal({op:'smartSave',text:'包含原文依据',terms:[term],sourceId:randomUUID(),termOrigin:'文字提词'})
 const [prompt,row]=run({op:'list'}).items
 assert.equal(row.sourcePromptVersion,prompt.version);assert.equal(row.promptId,prompt.id);assert.equal(row.termOrigin,'文字提词')
 run({op:'metadata',id:prompt.id,version:prompt.version,title:'修改标题'})
 const [hit]=run({op:'list',q:'轮廓立体'}).items
 assert.equal(hit.sourcePromptVersion,prompt.version);assert.equal(hit.id,row.id)
 assert.equal(run({op:'list',q:'原文依据'}).items.length,1)
})
// 与服务器 JPEG 封装校验相同的单分量帧，仅用于存储测试。
const photo=n=>'data:image/jpeg;base64,'+Buffer.from([255,216,255,192,0,11,8,0,1,0,1,1,1,17,0,255,218,0,8,1,1,0,0,63,0,n,255,217]).toString('base64')
test('批准后封面、配图和内容同批写入，支持换图、移除、撤销，图片不随文字投稿',t=>{
 const {run,other,store}=personalSpace(t)
 const items=['plan','prompt'].map(kind=>({action:'save',kind,title:kind,text:'原文',media:photo(1)}))
 const {items:[plan,prompt]}=approvedBatch(run,items)
 const detail=({id})=>run({op:'detail',id})
 const img=()=>run({op:'image',id:prompt.id,version:detail(prompt).version}).image
 assert.equal(detail(plan).cover,photo(1));assert.equal(img(),photo(1))
 assert.throws(()=>other({op:'image',id:prompt.id,version:detail(prompt).version}))
 const update=media=>[plan,prompt].map(x=>({...detail(x),action:'edit',media}))
 const change=approvedBatch(run,update(photo(2)))
 assert.equal(detail(plan).cover,photo(2));assert.equal(img(),photo(2))
 const removal=approvedBatch(run,update(null))
 assert.equal(detail(plan).cover,undefined);assert.equal(img(),null)
 undoApprovedBatch(run,removal.batch);assert.equal(detail(plan).cover,photo(2));assert.equal(img(),photo(2))
 undoApprovedBatch(run,change.batch);assert.equal(detail(plan).cover,photo(1));assert.equal(img(),photo(1))
 approvedBatch(run,[plan,prompt].map(x=>({...detail(x),action:'share'})))
 const queue=store.read('submissions/queue.json');assert.equal(queue.length,2)
 for(const x of queue)assert.ok(!x.imageId&&!x.cover&&!x.media)
})
test('个人收藏和偏好按旧值校验，失败批次不留下图片、设置或素材',t=>{
 const {run,other,dir,id}=personalSpace(t)
 const {items:[plan]}=run({op:'save',items:[{kind:'plan',title:'测试',text:'原文'}]})
 const star={action:'star',id:plan.id,version:plan.version,title:plan.title,kind:'plan',star:true,before:{star:false}}
 const preference={action:'preference',title:'我的创作偏好',text:'清晰',before:{text:''}}
 const prompt={kind:'prompt',action:'save',title:'示例',text:'配图',media:photo(3)}
 const bad={kind:'plan',action:'save',title:'无效封面',text:'示例',media:'bad'}
 assert.throws(()=>approvedBatch(run,[star,prompt,preference,bad]))
 assert.equal(existsSync(join(dir,'members',id,'media')),false)
 assert.equal(run({op:'readPreference'}).preference,'');assert.equal(run({op:'list'}).items.length,1)
 const result=approvedBatch(run,[star,prompt,preference]);assert.equal(result.undoable,false)
 assert.deepEqual(result.items.map(x=>x.action),['star','save','preference'])
 assert.equal(run({op:'readPreference'}).preference,'清晰');assert.equal(run({op:'list'}).items[0].star,true)
 assert.equal(other({op:'readPreference'}).preference,'');assert.throws(()=>approvedBatch(other,[star]))
 assert.throws(()=>approvedBatch(run,[star]));assert.throws(()=>approvedBatch(run,[preference]))
 assert.throws(()=>approvedBatch(run,[{...star,star:false,before:{star:true},version:randomUUID()}]))
 approvedBatch(run,[{...star,star:false,before:{star:true}},{...preference,text:'',before:{text:'清晰'}}])
 assert.equal(run({op:'list'}).items[0].star,false);assert.equal(run({op:'readPreference'}).preference,'')
})
test('收藏公共素材仅影响自己，保留已读状态',t=>{
 const {run,other,store}=personalSpace(t)
 const raw={kind:'term',title:'侧光',text:'side light',id:randomUUID(),version:randomUUID(),refs:[],snapshots:[]}
 store.commit({'data/assets.json':[raw]},()=>assert.deepEqual(store.read('data/assets.json'),[raw]))
 run({op:'mark',id:raw.id,seen:true})
 approvedBatch(run,[{action:'star',id:raw.id,version:raw.version,kind:raw.kind,title:raw.title,before:{star:false},star:true}])
 const [mine]=run({op:'list'}).items
 assert.equal(mine.star,true);assert.equal(mine.seen,true);assert.equal(mine.scope,'public')
 assert.equal(other({op:'list'}).items[0].star,undefined);assert.deepEqual(store.read('data/assets.json'),[raw])
})

function fixture(t){
 const parent=mkdtempSync(join(tmpdir(),'swc-e7-'))
 t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:3}))
 const config=config7e(parent)
 return {config,parent,base:config.base}
}
function source(parent){
 const dir=join(parent,'swc-pi711'),runtime=join(dir,'runtime')
 mkdirSync(dir);mkdirSync(runtime)
 put(join(dir,'.swc-pi711.json'),{format:'swc-pi711-1'})
 const bytes=randomBytes(128),file=join(runtime,'vault712.dpapi')
 writeFileSync(file,bytes);writeFileSync(join(runtime,'spaces-identity.json'),'不应被复制')
 return {file,bytes,runtime}
}

test('7E 初始化与打开分开，双空库各自独立、切库不改变站点编号',t=>{
 const {parent,base,config}=fixture(t)
 assert.deepEqual(config,{base:join(parent,'site'),port:0,release:true})
 assert.throws(()=>site7e(config));assert.throws(()=>backupRoot7e(config))
 const env=init7e(config,{names:['团队词库','备用词库']})
 assert.equal(backupRoot7e(config),parent);assert.equal(env.defaultAdminOwner,true)
 assert.deepEqual(env.libraries.map(l=>l.name),['团队词库','备用词库'])
 assert.deepEqual(readdirSync(env.runtime),[])
 for(const lib of env.libraries)assert.deepEqual(readJson(join(lib.root,'.spaces.json')).files,{})
 assert.throws(()=>init7e(config));assert.throws(()=>site711(config))
 const second=env.libraries[1].id
 assert.throws(()=>env.select(randomUUID()));env.select(second)
 assert.equal(site7e(config).current.id,second);assert.equal(site7e(config).siteId,env.siteId)
 assert.notEqual(init7e(fixture(t).config).siteId,env.siteId)
 renameSync(base,base+'-lost');assert.throws(()=>site7e(config));assert.throws(()=>init7e(config))
 assert.equal(backupRoot7e(config),parent)
})

test('7E 首位管理员封存后账号缺失或被另一站点替换时拒绝重新开放注册',async t=>{
 const {config}=fixture(t),env=init7e(config)
 const auth=identity(env.runtime),{user}=await auth.register('甲方',randomUUID())
 assert.throws(()=>env.sealAdmin({...user,id:randomUUID()}))
 env.sealAdmin(user);env.sealAdmin(user);assert.equal(site7e(config).siteId,env.siteId)
 const file=join(env.runtime,'spaces-identity.json')
 renameSync(file,file+'.lost');assert.throws(()=>site7e(config),/账号/)
 await auth.register('乙方',randomUUID());assert.throws(()=>site7e(config),/账号/)
})

test('7E 默认不读旧配置；显式继承仅带模拟保险箱，隔离旧账号及旧库',t=>{
 const a=fixture(t);source(a.parent)
 assert.deepEqual(readdirSync(init7e(a.config).runtime),[])
 const b=fixture(t),{bytes,file}=source(b.parent),env=init7e(b.config,{inheritVault:true})
 assert.deepEqual(readdirSync(env.runtime),['vault712.dpapi']);assert.deepEqual(identity(env.runtime).users(),[])
 const dest=join(env.runtime,'vault712.dpapi')
 assert.ok(readFileSync(dest).equals(bytes));writeFileSync(dest,'changed');assert.ok(readFileSync(file).equals(bytes))
})

test('7E 拒绝越界端口、混用标记、目录链接和可疑配置源，不留下可启动目录',t=>{
 const {parent,config}=fixture(t)
 for(const bad of [{port:47823},{release:false},{base:join(parent,'swc-pi711')},{base:join(parent,'site','..','other')}])assert.throws(()=>init7e({...config,...bad}))
 writeFileSync(join(parent,'.d74'),'offline-74');assert.throws(()=>init7e(config))
 const b=fixture(t),c=fixture(t),{file}=source(b.parent)
 linkSync(file,join(c.parent,'linked'));assert.throws(()=>init7e(b.config,{inheritVault:true}));assert.ok(!existsSync(b.base))
 const d=fixture(t);symlinkSync(c.parent,d.base,'junction');assert.throws(()=>init7e(d.config));assert.throws(()=>site7e(d.config))
 const e=fixture(t);assert.throws(()=>init7e(e.config,{inheritVault:true}));assert.ok(!existsSync(e.base))
})

test('7E 备份副本只供检查，不能凭改路径直接启动或覆盖原站点',async t=>{
 const {parent,config,base}=fixture(t),env=init7e(config,{names:['团队词库','备用词库']})
 const {user}=await identity(env.runtime).register('测试',randomUUID());env.sealAdmin(user)
 const copy=join(parent,'recovered-'+randomUUID());mkdirSync(copy)
 const other=join(copy,'site');renameSync(base,other)
 assert.equal(inspectRecovered7e(config,other).siteId,env.siteId)
 assert.throws(()=>site7e({...config,base:other}));assert.throws(()=>inspectRecovered7e(config,base))
 const marker=join(other,'.swc-team7.json'),stamp=readJson(marker)
 stamp.ids.reverse();put(marker,stamp);assert.throws(()=>inspectRecovered7e(config,other))
})

test('7E 演练和正式父标记不可混用；运行区若被替换为链接则拒绝读取',t=>{
 const {parent,config}=fixture(t),other=fixture(t),env=init7e(config)
 const file=join(parent,'.swc-team7-root.json'),prior=readJson(file)
 put(file,{...prior,deployment:'local'});assert.throws(()=>site7e(config));assert.throws(()=>backupRoot7e(config))
 put(file,prior);renameSync(env.runtime,env.runtime+'-old');symlinkSync(other.parent,env.runtime,'junction')
 assert.throws(()=>site7e(config));assert.deepEqual(readdirSync(other.parent),[])
})

test('7E 模拟配置继承不运行外部设置验证，正式路径模拟仅用假目录检查预检失败',t=>{
 const trial=fixture(t);source(trial.parent)
 assert.throws(()=>init7e(trial.config,{inheritVault:true,validateSettings:assert.fail}),/演练/)
 const old=process.env.LOCALAPPDATA,base=mkdtempSync(join(tmpdir(),'e7-local-fixture-'))
 try{
  process.env.LOCALAPPDATA=base
  const config=config7e();source(base)
  assert.throws(()=>init7e(config,{inheritVault:true}),/预检/)
  assert.ok(!existsSync(config.base))
 }finally{
  if(old===undefined)delete process.env.LOCALAPPDATA;else process.env.LOCALAPPDATA=old
  rmSync(base,{recursive:true,force:true,maxRetries:3})
 }
})
