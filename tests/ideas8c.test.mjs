import test from 'node:test'
import assert from 'node:assert/strict'
import {openingIdeas} from '../prototype7/model.mjs'
import {buildTools} from '../server/pi-sdk/tools.mjs'
import {createPiChat} from '../server/spaces/chat711.mjs'
import {connect} from '../server/spaces/service.mjs'
import {materials} from '../server/spaces/material78.mjs'
import {openStorage} from '../server/spaces/storage.mjs'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

test('候选工具按回调独立开放，保留待补字段与引文，不触发写库提案',async()=>{
 const {validateToolCall}=await import('../server/pi-sdk/node_modules/@earendil-works/pi-ai/dist/index.js')
 const find=(tools,name)=>tools.find(t=>t.name===name)
 const stored=[],tools=buildTools({propose:assert.fail,draftTerms:async items=>{stored.push(...items);return '候选待补，未入库'}})
 const draft=find(tools,'draft_terms')
 assert.ok(draft);assert.equal(find(tools,'propose_draft'),undefined)
 const item={title:'边光',text:'rim light',visualRole:'分离主体边缘',browseCategory:'',quote:'soft rim light',sourcePromptId:'p',sourcePromptVersion:'v'}
 const input=items=>validateToolCall(tools,{name:draft.name,arguments:{items}})
 for(const items of [[],Array(101).fill(item),[item,{...item,action:'save'}],[{...item,kind:'term'}]])assert.throws(()=>input(items),/items/)
 assert.equal(input(Array(100).fill(item)).items.length,100)
 const result=await draft.execute('a',input([item]))
 assert.deepEqual(stored,[item]);assert.equal(result.content[0].text,'候选待补，未入库')
})

test('复用候选仅传消息、版本及可选序号，过期错误原样反馈',async()=>{
 const {validateToolCall}=await import('../server/pi-sdk/node_modules/@earendil-works/pi-ai/dist/index.js')
 const ref={messageId:crypto.randomUUID(),revision:crypto.randomUUID()},calls=[]
 const tools=buildTools({propose:assert.fail,proposeDraft:async args=>{
  if(args.revision!==ref.revision)throw Error('第 2 条候选版本过期')
  calls.push(args);return '等待确认'
 }})
 const tool=tools.find(t=>t.name==='propose_draft')
 assert.ok(tool);assert.ok(!tools.some(t=>t.name==='draft_terms'))
 const input=args=>validateToolCall(tools,{name:tool.name,arguments:tool.prepareArguments(args)})
 for(const indices of [[],[0],[101],[1,1],[1.5],null])assert.throws(()=>input({...ref,indices}),/indices/)
 assert.throws(()=>input({...ref,items:[{}]}),/propose_draft/)
 const selected={...ref,indices:[100,1]}
 for(const args of [ref,selected])assert.equal((await tool.execute('a',input(args))).content[0].text,'等待确认')
 await assert.rejects(tool.execute('b',{...ref,revision:crypto.randomUUID()}),/第 2 条候选版本过期/)
 assert.deepEqual(calls,[ref,selected])
})

test('批量精确查重只读一次列表，不传正文、依据和近义候选',async()=>{
 const {materials}=await import('../server/spaces/material78.mjs')
 let calls=0
 const rows=Array.from({length:12},(_,i)=>({kind:'term',title:'边光'+i,text:'rim light',id:'t'+i,version:'v',scope:'mine',private:'不需回传'}))
 const mat=materials(req=>{assert.equal(req.op,'list');calls++;return {items:rows}})
 const tool=buildTools({search:mat.search,checkDuplicates:mat.checkDuplicates}).find(t=>t.name==='check_duplicates')
 const result=JSON.parse((await tool.execute('x',{texts:[' rim light ','rim','rim light','RIM LIGHT']})).content[0].text)
 assert.equal(calls,1);assert.deepEqual(result.map(x=>x.matches.length),[10,0,10,0]);assert.deepEqual(Object.keys(result[0].matches[0]).sort(),['id','kind','scope','title','version'])
})
test('批量查重只返回可见重复项摘要，同批重复查询保留原序号，错误定位到项',async()=>{
 const row={kind:'term',title:'边光',id:'t',version:'v',scope:'mine'},calls=[]
 const tools=buildTools({search:q=>{
  calls.push(q)
  if(q==='出错')throw Error('查询失败')
  return [{match:'相似'},...q==='边光'?[{...row,match:'重复',text:q,origin:'不需回传'}]:[]]
 }})
 const batch=tools.find(t=>t.name==='check_duplicates')
 assert.ok(batch)
 const result=await batch.execute('x',{texts:['边光','逆光','边光']})
 assert.deepEqual(JSON.parse(result.content[0].text),[{index:1,matches:[row]},{index:2,matches:[]},{index:3,matches:[row]}])
 assert.deepEqual(calls,['边光','逆光'])
 await assert.rejects(batch.execute('y',{texts:['边光','出错']}),/第 2 条.*查询失败/)
})

test('候选、复用与批量查重沿用原生进度，失败不报成功',async()=>{
 const {watchTools}=await import('../server/pi-sdk/native.mjs')
 let send;const events=[],steps=[['draft_terms','draft'],['propose_draft','proposal'],['check_duplicates','duplicate']]
 const stop=watchTools({subscribe(fn){send=fn;return ()=>{}}},steps.map(([name])=>name),event=>events.push(event))
 for(const [toolName,kind] of steps){
  send({type:'tool_execution_start',toolName,toolCallId:kind})
  send({type:'tool_execution_end',toolName,toolCallId:kind,isError:true})
  assert.deepEqual(events.splice(0),[{kind,state:'active'},{kind,state:'failed'}])
 }
 stop()
})

test('普通提案转交服务端反馈，不用固定成功文案覆盖',async()=>{
 const tools=buildTools({query:()=>{},propose:()=> '本轮仍需核对第 1 条'})
 for(const name of ['propose','propose_batch']){
  const result=await tools.find(t=>t.name===name).execute('a',{items:[{}]})
  assert.equal(result.content[0].text,'本轮仍需核对第 1 条')
 }
 const legacy=buildTools({propose:()=>{}}).find(t=>t.name==='propose')
 assert.match((await legacy.execute('b',{})).content[0].text,/待本人确认/)
})

test('原生 read 能按需读到候选复用和逐字引文示例',async()=>{
 const tool=buildTools({}).find(t=>t.name==='read')
 const read=async path=>(await tool.execute('skill',{path:'skills/'+path})).content[0].text
 const skill=await read('library-standard/SKILL.md')
 for(const name of ['draft_terms','propose_draft','termDrafts'])assert.ok(skill.includes(name),name)
 const example=await read('library-standard/references/examples.md')
 const {source,terms}=JSON.parse(example.match(/```json\s*([\s\S]*?)```/)[1])
 for(const term of terms)assert.ok(term.quote&&source.includes(term.quote))
 assert.match(await read('term-reuse/SKILL.md'),/check_duplicates/)
})

test('Pi 离线会话统计提案参数和执行失败，不计只读失败或成功提案，无进度订阅也有效',async t=>{
 const {ModelRuntime}=await import('../server/pi-sdk/node_modules/@earendil-works/pi-coding-agent/dist/index.js')
 const {createAssistantMessageEventStream,getSystemMessageText}=await import('../server/pi-sdk/node_modules/@earendil-works/pi-ai/dist/index.js')
 const {runNative}=await import('../server/pi-sdk/native.mjs')
 const root=mkdtempSync(join(tmpdir(),'pi-proposals-'));t.after(()=>rmSync(root,{recursive:true,force:true}))
 const runtime=await ModelRuntime.create({modelsPath:null,authPath:join(root,'empty.json'),allowModelNetwork:false})
 t.after(()=>runtime.dispose?.())
 const cost={input:0,output:0,cacheRead:0,cacheWrite:0},model={id:'offline',name:'test',provider:'offline',api:'mock',input:['text'],contextWindow:64000,maxTokens:4096,cost}
 const ref={messageId:crypto.randomUUID(),revision:crypto.randomUUID()}
 const calls=[['propose',{}],['propose_batch',{items:[{action:'save'}]}],['propose_draft',{...ref,indices:[1.5]}],['read_image',{index:3}],['propose_draft',ref]]
 const accepted=[]
 const tools=buildTools({query:()=>{},propose:()=>{throw Error('第 1 条缺正文')},proposeDraft:args=>{accepted.push(args);return '待确认'}})
 let system
 Object.assign(runtime,{hasConfiguredAuth:()=>true,getModel:()=>model,getPhysicalModel:()=>model,streamSimple(_,context){
  system=getSystemMessageText(context.messages.find(m=>m.role==='system'))
  const call=calls.shift(),reason=call?'toolUse':'stop',stream=createAssistantMessageEventStream()
  const part=call?{type:'toolCall',name:call[0],arguments:call[1],id:crypto.randomUUID()}:{type:'text',text:'请检查'}
  const message={role:'assistant',model:model.id,api:model.api,provider:model.provider,timestamp:Date.now(),stopReason:reason,content:[part],usage:{...cost,totalTokens:0,cost:{...cost,total:0}}}
  stream.push({type:'done',reason,message});stream.end(message);return stream
 }})
 const result=await runNative({root,sessionId:crypto.randomUUID(),runtime,model,prompt:'离线',tools})
 assert.deepEqual(accepted,[ref]);assert.equal(result.failedProposals,3)
 assert.match(system,/专业词库助手/);assert.match(system,/termDrafts/);assert.match(system,/服务端回执/)
})

test('重新生成期间追加的要求不进入旧回复分支，分支内重试各用自己的追加快照',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'swc-spaces-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const store=openStorage(dir),account=crypto.randomUUID(),prompts=[],gate=Promise.withResolvers(),ready=Promise.withResolvers()
 const chat=createPiChat({models:['mock'],provider:'offline',open:async()=>({model:{}}),buildTools,run:async({prompt,onReady,entries})=>{
  prompts.push(JSON.parse(prompt));const leaf=String(prompts.length)
  if(leaf==='2'){onReady({steer:()=>gate.resolve()});ready.resolve();await gate.promise}
  return {entries:[...entries,{id:leaf,parentId:null}],leaf,text:'版本'+leaf}
 }})
 t.after(()=>chat.close())
 const call=(action,sessionId,messageId,text='示例')=>chat.dispatch(store,account,{pick:()=>[]},{action,sessionId,messageId,text,notice:'["offline","mock",4,"term-role"]'}).session
 const flush=()=>new Promise(resolve=>setImmediate(resolve))
 const {id}=call('send');await flush();const first=call('list',id).messages.at(-1)
 call('retry',id,first.id);await ready.promise;call('steer',id,undefined,'追加蓝色');await flush()
 const next=call('list',id).messages.at(-1)
 for(const [reply,expected] of [[first,undefined],[next,['追加蓝色']]]){
  const child=call('fork',id,reply.id);call('retry',child.id,child.messages.at(-1).id);await flush()
  assert.deepEqual(prompts.at(-1).additional,expected)
 }
})

test('会话分支只复制所选祖先、附件和模型，不带写库授权，支持返回、独立续聊和安全删除',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'swc-spaces-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const store=openStorage(dir),id=()=>crypto.randomUUID(),account=id(),file=`members/${account}/data/pi711.json`
 const upload=mkdtempSync(join(tmpdir(),'fork-upload-'));t.after(()=>rmSync(upload,{recursive:true,force:true}))
 const tmp=join(upload,'demo.xlsx');writeFileSync(tmp,'mock workbook')
 const bookId=store.importBook(account,tmp),a=id(),b=id(),c=id(),d=id(),e=id(),f=id(),sessionId=id()
 const proposal={action:'batch',items:[{action:'save',kind:'plan',title:'原提案',text:'不能批准'}]}
 const messages=[{role:'user',id:a,text:'参考',materials:[{title:'引用'}],files:[{name:'示例.xlsx',bookId}]},
  {role:'assistant',id:b,parentId:a,leaf:'one',text:'旁支'},
  {role:'assistant',id:c,parentId:a,leaf:'two',text:'选中',manual:true,proposal,approved:true,approvedBatch:id(),selected:[0]},
  {role:'user',id:d,parentId:c,text:'后来'}, {role:'assistant',id:e,parentId:d,leaf:'three',text:'后续'},
  {role:'assistant',id:f,parentId:a,leaf:'four',text:'其他',proposal}]
 const entries=[['root',null],['one','root'],['two','root'],['three','two'],['four','root']].map(([id,parentId])=>({id,parentId}))
 const source={id:sessionId,title:'夜景',model:'second',entries,messages,workspace:{late:'后续草稿'}}
 store.commit({[file]:{account,sessions:[source]}},()=>{})
 const calls=[],chat=createPiChat({models:['first','second'],provider:'local',buildTools,open:async model=>{calls.push(model);return {model:{}}},
  run:async ctx=>{calls.push(ctx);return {entries:[...ctx.entries,{id:'next',parentId:ctx.parentLeaf}],leaf:'next',text:'分支回复'}}})
 t.after(()=>chat.close())
 const call=(action,args={},user=account)=>chat.dispatch(store,user,{pick:()=>[]},{sessionId,action,...args})
 assert.throws(()=>call('fork',{messageId:a}));assert.throws(()=>call('fork',{messageId:c},id()))
 const fork=call('fork',{messageId:c}).session,other=call('fork',{messageId:f}).session
 assert.notEqual(fork.id,sessionId);assert.equal(fork.title,'夜景 · 分支');assert.equal(other.title,'夜景 · 分支 2')
 assert.deepEqual(fork.forkedFrom,{sessionId,messageId:c,title:'夜景'})
 assert.deepEqual(fork.messages.map(m=>m.text),['参考','选中']);assert.equal(fork.messages[0].materials[0].title,'引用')
 assert.ok(fork.messages.every(m=>!messages.some(old=>old.id===m.id)));assert.equal(fork.messages[1].parentId,fork.messages[0].id)
 for(const child of [fork,other])for(const key of ['proposal','approved','approvedBatch','selected'])assert.ok(!(key in child.messages[1]))
 assert.throws(()=>call('approve',{sessionId:other.id,messageId:other.messages[1].id,selected:[0]}))
 assert.deepEqual(store.read(file).sessions.find(x=>x.id===sessionId),source);assert.deepEqual(calls,[])
 call('rename',{title:'原会话新名',previous:'夜景'});assert.equal(call('list',{sessionId:fork.id}).session.forkedFrom.title,'原会话新名')
 call('deleteSession');assert.ok(store.bookPath(account,bookId));assert.equal(call('list',{sessionId:fork.id}).session.forkedFrom,undefined)
 call('send',{sessionId:fork.id,text:'继续',notice:'["local","second",4,"term-role"]'})
 await new Promise(resolve=>setImmediate(resolve));assert.equal(calls[0],'second')
 assert.deepEqual(calls[1].entries.map(e=>e.id),['root','two']);assert.equal(calls[1].parentLeaf,'two')
 assert.equal(JSON.parse(calls[1].prompt).manualParent,'选中')
 assert.deepEqual(store.read(file).sessions.find(x=>x.id===fork.id).workspace,{})
 assert.equal(call('list',{sessionId:fork.id}).session.messages.at(-1).text,'分支回复')
 call('deleteSession',{sessionId:fork.id});assert.ok(store.bookPath(account,bookId))
 call('deleteSession',{sessionId:other.id});assert.throws(()=>store.bookPath(account,bookId))
})

test('小库能力合同：创作不依赖写库，工具仅提供图片编号、授权读图和收录分析',async()=>{
 const tools=buildTools({query:()=>({items:[]}),libraryImage:()=>assert.fail(),analyzeIntake:()=>assert.fail()})
 const fields=name=>tools.find(t=>t.name===name)?.parameters.properties
 assert.ok(fields('read_material_image')&&fields('analyze_intake'))
 const p=fields('propose_batch').items.items.properties
 for(const action of ['star','preference','save','edit','share','restore','undo'])assert.ok(p.action.enum.includes(action))
 for(const key of ['imageIndex','removeImage','star','relatedTerms','planSources'])assert.ok(p[key])
 for(const key of ['media','image','cover','account','path'])assert.equal(p[key],undefined)
 await assert.rejects(tools.find(t=>t.name==='read_material_image').execute('a',{}),/看图/)
})

test('从当前分支图到方案封面：待确认不写，批准忽略客户端替换，重复确认失败',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'swc-spaces-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const store=openStorage(dir),account=crypto.randomUUID(),run=connect(store,account,account,'person',undefined,{integrated:true})
 const lib=materials(run),plan={kind:'plan',title:'测试方案',text:'正文'}
 run({op:'save',items:[plan]});const [{id,version}]=run({op:'list'}).items
 const jpeg=Buffer.from([255,216,255,192,0,11,8,0,1,0,1,1,1,17,0,255,218,0,8,1,1,0,0,63,0,1,255,217]).toString('base64')
 const image='data:image/jpeg;base64,'+jpeg,done=Promise.withResolvers()
 const chat=createPiChat({models:['mock'],provider:'offline',open:async()=>({model:{input:['image']}}),buildTools,run:async({tools})=>{
  const propose=args=>tools.find(t=>t.name==='propose').execute('a',{action:'edit',kind:'plan',id,version,...args})
  try{
   await assert.rejects(propose({media:image}),/图片/)
   await assert.rejects(propose({imageIndex:2}),/编号/)
   await propose({imageIndex:1});done.resolve()
  }catch(e){done.reject(e);throw e}
  return {text:'待确认',entries:[{id:'leaf',parentId:null}],leaf:'leaf'}
 }})
 t.after(()=>chat.close())
 const call=(action,args={})=>chat.dispatch(store,account,lib,{action,...args})
 const {privacy:p}=call('privacy')
 assert.equal(p.version,4)
 assert.throws(()=>call('send',{text:'未更新的页面',notice:JSON.stringify([p.provider,p.model,p.version])}),/刷新/)
 const sessionId=call('send',{text:'将这张图设为方案封面',ids:[id],images:[image],imageFiles:[{name:'a.jpg',data:jpeg}],notice:JSON.stringify([p.provider,p.model,p.version,'term-role'])}).session.id
 await done.promise;await new Promise(resolve=>setImmediate(resolve))
 const m=call('list',{sessionId}).session.messages.at(-1)
 assert.equal(m.proposal.items[0].media,image);assert.equal(run({op:'detail',id}).cover,undefined)
 const args={sessionId,messageId:m.id,selected:[0],media:null}
 assert.throws(()=>call('approve',args),/刷新/)
  args.previewVersion=3
  assert.throws(()=>call('approve',args),/刷新/)
  args.previewVersion=4
 call('approve',args);assert.equal(run({op:'detail',id}).cover,image);assert.throws(()=>call('approve',args))
 const tool=buildTools({vision:true,libraryImage:lib.libraryImage}).find(t=>t.name==='read_material_image')
 const row=run({op:'detail',id});assert.equal((await tool.execute('x',{id,version:row.version})).content[0].data,jpeg)
 call('undoApproved',args);assert.equal(run({op:'detail',id}).cover,undefined)
})

test('专用分析等待时仅任务本人能见，未同意不调用，拒绝不重放',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'swc-spaces-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const store=openStorage(dir),account=crypto.randomUUID(),ready=Promise.withResolvers(),done=Promise.withResolvers()
 const chat=createPiChat({models:['mock'],provider:'offline',textModel:'offline/mock',analyze:assert.fail,open:async()=>({model:{}}),buildTools,run:async({tools})=>{
  const result=tools.find(t=>t.name==='analyze_intake').execute('a',{text:'待分析材料'})
  ready.resolve();await assert.rejects(result,/未获同意/);done.resolve()
  return {text:'只给草稿',entries:[{id:'leaf',parentId:null}],leaf:'leaf'}
 }})
 t.after(()=>chat.close())
 const call=(action,args={},user=account)=>chat.dispatch(store,user,{pick:()=>[]},{action,...args})
 const sessionId=call('send',{text:'专用提词',notice:'["offline","mock",4,"term-role"]'}).session.id
 await ready.promise
 const {analysis}=call('list',{sessionId}).session
 assert.equal(analysis.text,'待分析材料');assert.throws(()=>call('list',{sessionId},crypto.randomUUID()))
 const args={sessionId,requestId:analysis.id,accepted:false}
 assert.throws(()=>call('decideAnalysis',args,crypto.randomUUID()))
 call('decideAnalysis',args);assert.throws(()=>call('decideAnalysis',{...args,accepted:true}))
 await done.promise;await new Promise(resolve=>setImmediate(resolve))
 assert.equal(call('list',{sessionId}).session.messages.at(-1).text,'只给草稿')
})

test('同一空会话稳定，不同会话换方向，重新挂载不继承建议进度',()=>{
 const ideas=openingIdeas(),first=ideas({sessionId:'a'})
 assert.equal(first.length,3)
 assert.deepEqual(ideas({sessionId:'a'}),first)
 assert.ok(ideas({sessionId:'b'}).some(x=>!first.some(y=>x.label===y.label)))
 assert.deepEqual(ideas({sessionId:'a'}),first)
 assert.deepEqual(openingIdeas()({sessionId:'b'}),first)
})

test('按素材、参考图、文档和混合输入提供对应建议，不读取素材和附件内容',()=>{
 const ideas=openingIdeas(),item={get title(){assert.fail()},get text(){assert.fail()},get data(){assert.fail()}}
 const inputs={items:[item],images:[item],files:[item]}
 for(const [key,pattern] of [['items',/素材/],['images',/图片|参考图/],['files',/文档/]]){
  const options=ideas({[key]:[item]})
  assert.equal(options.length,3);assert.ok(options.every(x=>pattern.test(x.prompt)))
 }
 const all=ideas(inputs)
 assert.equal(new Set(all.map(x=>x.label)).size,3)
 assert.ok(all.every(x=>x.prompt&&x.label&&x.icon))
 for(const type of ['素材','参考图','文档'])assert.ok(all.some(x=>x.prompt.includes(type)))
 assert.deepEqual(ideas(inputs),all)
})

test('只依据允许查看的收藏和最近个人记录调整建议，无标题、文件名或正文泄露',()=>{
 const ideas=openingIdeas(),row={star:true,source:'个人',added:Date.now(),get title(){assert.fail()},get text(){assert.fail()}}
 const overview=rows=>ideas({rows}).map(x=>x.label).join(' ')
 assert.match(overview([row]),/收藏/);assert.match(overview([row]),/最近/)
 assert.doesNotMatch(overview([{source:'公共',added:Date.now()},{source:'个人',added:1}]),/收藏|最近/)
 assert.doesNotMatch(overview([]),/收藏|最近/)
})
