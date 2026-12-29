import test from 'node:test'
import assert from 'node:assert/strict'
import {mountChat} from '../prototype7/chat78.mjs'
import {icon} from '../prototype7/icons.mjs'
import {escapeHTML as esc} from '../prototype7/model.mjs'
import {createPiChat} from '../server/spaces/chat711.mjs'
import {openStorage} from '../server/spaces/storage.mjs'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

const reply={id:'answer',role:'assistant',text:'一条演练回复'}
function mount(messages=[]){
 const events={},work={},requests=[],copies=[],log={scrollTop:0,scrollHeight:500,clientHeight:100}
 const doc={getElementById:()=>work,addEventListener:(name,fn)=>events[name]=fn}
 let input={name:'text',focus(){doc.activeElement=input},setSelectionRange(start,end){Object.assign(input,{selectionStart:start,selectionEnd:end})}}
 const root={ownerDocument:doc,dataset:{},contains:el=>el===input||el===root,
  querySelector:q=>q==='.dk-log'?root.dataset.mode==='mini'?null:log:q==='textarea'?input:null}
 const ctx={icon,esc,toast(){},epoch:()=>0,changed(){},copy:(...args)=>copies.push(args),confirm:async()=>true,
  api:async req=>{requests.push(req);if(req.action==='new')messages=[]
   if(req.action==='send')messages=[{id:'sent',role:'user',text:req.text}]
  const session={id:'s',title:'测试',messages};return {session,sessions:[session],enabled:true,canRename:true}}}
 const dock=mountChat(root,ctx)
 function click(chat,i='0'){
  const button=chat?{dataset:{chat,i}}:null
  input.closest=()=>button
  return root.onclick({target:input})
 }
 const outside=(target={})=>events.click?.({target,composedPath:()=>[target,doc]})
 return {root,work,dock,requests,click,outside,copies,ctx,log,doc,input,
  text(value){input.value=value;root.oninput({target:input})}}
}

test('原生 Pi 会话只上报真实工具阶段，不转发参数、返回正文或模型消息',async t=>{
 const {ModelRuntime}=await import('../server/pi-sdk/node_modules/@earendil-works/pi-coding-agent/dist/index.js')
 const {createAssistantMessageEventStream}=await import('../server/pi-sdk/node_modules/@earendil-works/pi-ai/dist/index.js')
 const {runNative}=await import('../server/pi-sdk/native.mjs')
 const root=mkdtempSync(join(tmpdir(),'pi-events-'));t.after(()=>rmSync(root,{recursive:true,force:true}))
 const runtime=await ModelRuntime.create({modelsPath:null,authPath:join(root,'empty.json'),allowModelNetwork:false})
 t.after(()=>runtime.dispose?.())
 const cost={input:0,output:0,cacheRead:0,cacheWrite:0},model={id:'offline',name:'test',provider:'offline',api:'mock',input:['text'],contextWindow:64000,maxTokens:4096,cost}
 const parts=[{type:'toolCall',id:crypto.randomUUID(),name:'read',arguments:{path:'skills/synthetic/SKILL.md'}},{type:'toolCall',id:crypto.randomUUID(),name:'read',arguments:{path:'file:1'}},{type:'text',text:'模拟回复'}]
 Object.assign(runtime,{hasConfiguredAuth:()=>true,getModel:()=>model,getPhysicalModel:()=>model,streamSimple(){
  const part=parts.shift(),reason=part.type==='toolCall'?'toolUse':'stop',stream=createAssistantMessageEventStream()
  const message={role:'assistant',model:model.id,api:model.api,provider:model.provider,timestamp:Date.now(),stopReason:reason,content:[part],usage:{...cost,totalTokens:0,cost:{...cost,total:0}}}
  stream.push({type:'done',reason,message});stream.end(message);return stream
 }})
 const events=[],read={name:'read',label:'读',description:'模拟',parameters:{type:'object',properties:{path:{type:'string'}}},execute:async(_,args)=>{
  if(args.path==='file:1')throw Error('模拟失败细节')
  return {content:[{type:'text',text:'模拟内容'}],details:{}}
 }}
 const result=await runNative({root,sessionId:crypto.randomUUID(),runtime,model,prompt:'离线',tools:[read],onProgress:event=>events.push(event)})
 assert.equal(result.text,'模拟回复');assert.deepEqual(events,[{kind:'skill',state:'active'},{kind:'skill',state:'done'},{kind:'document',state:'active'},{kind:'document',state:'failed'}])
})

test('同时执行工具时优先显示最近仍在运行的动作，忽略未知事件，结束后退订',async()=>{
 const {watchTools}=await import('../server/pi-sdk/native.mjs')
 let listener;const events=[],controller=new AbortController()
 const unwatch=watchTools({subscribe(fn){listener=fn;return ()=>{listener=null}}},['search_materials','read_image'],e=>events.push(e),controller.signal)
 const send=(id,toolName,kind)=>listener({type:'tool_execution_'+kind,toolName,toolCallId:id,args:{text:'不可见'},result:'不可见'})
 send(1,'search_materials','start');send(2,'read_image','start');send(3,'unknown','start');send(2,'read_image','end');send(1,'search_materials','end')
 controller.abort();send(4,'read_image','start');unwatch();assert.equal(listener,null)
 assert.deepEqual(events.map(e=>[e.kind,e.state]),[['search','active'],['image','active'],['search','active'],['search','done']])
})

test('进度仅同库同账号当前会话可见，取消后迟到事件不生效且不写历史',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'swc-spaces-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const store=openStorage(dir),a=crypto.randomUUID(),b=crypto.randomUUID(),gate=Promise.withResolvers(),ready=Promise.withResolvers()
 const chat=createPiChat({models:['mock'],provider:'offline',open:async()=>({model:{}}),buildTools:()=>[],run:async({onProgress})=>{ready.resolve(onProgress);await gate.promise;return {text:'已完成',leaf:'a',entries:[{id:'a',parentId:null}]}}})
 const call=(action,sessionId,user=a)=>chat.dispatch(store,user,{pick:()=>[]},{action,sessionId,notice:'["offline","mock",2]',text:'测试'})
 const old=call('new').session.id,id=call('send').session.id,update=await ready.promise
 try{
  update({kind:'search',state:'active',args:'不应透传'})
  assert.deepEqual(call('list',id).session.progress,{kind:'search',state:'active'})
  assert.ok(!call('list',old).session.progress);assert.throws(()=>call('list',id,b))
  assert.ok(!JSON.stringify(store.read('members/'+a+'/data/pi711.json')).includes('progress'))
  t.mock.timers.enable({apis:['Date'],now:Date.now()});update({kind:'search',state:'done'})
  assert.equal(call('list',id).session.progress.state,'done');t.mock.timers.tick(4500);assert.ok(!call('list',id).session.progress)
  call('stop',id);update({kind:'search',state:'done'});assert.ok(!call('list',id).session.progress)
 }finally{gate.resolve();await new Promise(r=>setImmediate(r));chat.close()}
})

test('轮询直接更新工具短句，保留追加输入，完成后不残留',async t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval','Date'],now:1000})
 const ui=mount(),status={};const query=ui.root.querySelector;ui.root.querySelector=q=>q==='[data-elapsed]'?status:query(q)
 let step=0
 ui.ctx.api=async()=>({session:{id:'s',running:step<2,messages:[reply],progress:[{kind:'search',state:'active'},{kind:'search',state:'done'}][step++]},sessions:[],privacy:{native:true},enabled:true})
 await ui.click('open');assert.match(ui.root.innerHTML,/正在翻词库/);ui.text('补充要求')
 t.mock.timers.tick(1500);await new Promise(r=>setImmediate(r));assert.match(status.textContent,/刚查过词库/);assert.equal(ui.input.value,'补充要求')
 t.mock.timers.tick(1500);await new Promise(r=>setImmediate(r));assert.doesNotMatch(ui.root.innerHTML,/刚查过词库|正在翻词库/);ui.dock.reset()
})

test('计时从确认发送开始，等待时不猜测模型动作，完成后显示本轮用时',async t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval','Date'],now:1000})
 const ui=mount(),status={};const query=ui.root.querySelector;ui.root.querySelector=q=>q==='[data-elapsed]'?status:query(q)
 let n=0
 ui.ctx.api=async req=>{n++;const running=req.action==='send';const session={id:'s',messages:n===1?[]:running?[{role:'user',text:'主题'}]:[reply],running};return {session,sessions:[session],enabled:true}}
 await ui.click('open');ui.text('主题');const sending=ui.click('send');t.mock.timers.tick(10000)
 await ui.click('confirmNotice');await sending;t.mock.timers.tick(1000);assert.match(status.textContent,/已用 1 秒/)
 t.mock.timers.tick(500);await new Promise(r=>setImmediate(r));assert.match(ui.root.innerHTML,/用时 2 秒/);assert.doesNotMatch(ui.root.innerHTML,/思考中/)
 ui.dock.reset()
})
test('思考状态在消息尾部，警告在输入框外，关闭不发请求',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const ui=mount();ui.ctx.api=async()=>({session:{id:'s',running:true,messages:[{role:'user',text:'第一条'}]},sessions:[],privacy:{native:true},enabled:true})
 await ui.click('open');assert.match(ui.root.innerHTML,/第一条[\s\S]*思考中[\s\S]*dk-composer/)
 assert.doesNotMatch(ui.root.innerHTML,/生成中，停止后|>停止<|>追加</)
 ui.ctx.api=async()=>{throw Error('无法连接')};await ui.click('stop')
 assert.match(ui.root.innerHTML,/ch-notice[\s\S]*无法连接[\s\S]*dk-composer/)
 assert.doesNotMatch(ui.root.innerHTML,/思考中/);await ui.click('dismissNotice');assert.doesNotMatch(ui.root.innerHTML,/无法连接/)
 assert.match(ui.root.innerHTML,/重新读取会话/);ui.ctx.api=async req=>{assert.equal(req.action,'list');return {sessions:[],session:null,enabled:true}}
 await ui.click('refreshChat');assert.doesNotMatch(ui.root.innerHTML,/进度暂时未知/)
 ui.dock.reset()
})
test('费用提示与删除在输入区上方确认，取消或折叠不执行，确认只发送一次',async()=>{
 const ui=mount();ui.ctx.confirm=assert.fail;const calls=[]
 ui.ctx.api=async req=>{calls.push(req.action);return {session:{id:'s',title:'示例',messages:[]},sessions:[],privacy:{native:true,model:'demo',provider:'local'},enabled:true}}
 await ui.click('open');ui.text('一段文字');const first=ui.click('send')
 assert.match(ui.root.innerHTML,/模型费用[\s\S]*dk-composer/);assert.deepEqual(calls,['list'])
 await ui.click('dismissNotice');await first;assert.match(ui.root.innerHTML,/一段文字/)
 const second=ui.click('send');await ui.click('confirmNotice');await second
 assert.deepEqual(calls,['list','send']);const deletion=ui.click('deleteSession');assert.match(ui.root.innerHTML,/确认删除/)
 ui.outside();await deletion;assert.deepEqual(calls,['list','send'])
})
test('写库提案先在本页核对，取消不执行，确认只提交一次',async()=>{
 const ui=mount([{...reply,proposal:{action:'save',kind:'prompt',title:'标题',text:'<原文>'}}]);ui.ctx.confirm=assert.fail
 await ui.click('open');const cancelled=ui.click('approve');assert.match(ui.root.innerHTML,/确认新增/);assert.doesNotMatch(ui.root.innerHTML,/<原文>/)
 await ui.click('dismissNotice');await cancelled;assert.equal(ui.requests.length,1)
 const approval=ui.click('approve');await ui.click('confirmNotice');await approval
 assert.equal(ui.requests.filter(r=>r.action==='approve').length,1)
})
test('核对批量提案期间锁定勾选，提交与核对内容一致',async()=>{
 const ui=mount([{...reply,proposal:{action:'batch',items:[{action:'save',kind:'prompt',title:'标题',text:'内容'}]}}]);await ui.click('open')
 const pending=ui.click('approve');assert.match(ui.root.innerHTML,/name="proposalItem"[^>]*disabled/)
 await ui.click('confirmNotice');await pending;assert.deepEqual(ui.requests.at(-1).selected,[0])
})
test('关闭一条警告不会让其他会话的相同错误消失',async()=>{
 const ui=mount();let id='one';ui.ctx.api=async()=>({session:{id,error:'请检查配置',messages:[]},sessions:[],enabled:true})
 await ui.click('open');await ui.click('dismissNotice');assert.doesNotMatch(ui.root.innerHTML,/请检查配置/)
 id='two';await ui.click('new');assert.match(ui.root.innerHTML,/请检查配置/)
})
test('回复操作使用紧凑图标，反馈仅在当前面板标记',async()=>{
 const ui=mount([reply]);await ui.click('open');assert.match(ui.root.innerHTML,/aria-label="有帮助"/)
 await ui.click('like');assert.match(ui.root.innerHTML,/data-chat="like"[^>]*aria-pressed="true"/)
 await ui.click('dislike');assert.match(ui.root.innerHTML,/data-chat="like"[^>]*aria-pressed="false"/);assert.equal(ui.requests.length,1)
})
test('空会话显示账号与本地建议，点击只填写，草稿不被覆盖',async()=>{
 const ui=mount();ui.ctx.context=()=>({user:0,accounts:['示例用户']})
 await ui.click('open');assert.match(ui.root.innerHTML,/你好，示例用户/)
 const count=ui.root.innerHTML.match(/data-chat="idea"/g)?.length
 assert.ok(count>0&&count<=3);await ui.click('idea');assert.ok(ui.input.value.trim())
 assert.deepEqual(ui.requests.map(r=>r.action),['list'])
 ui.text('保留草稿');await ui.click('idea');assert.equal(ui.input.value,'保留草稿')
 ui.outside();await ui.click();assert.match(ui.root.innerHTML,/保留草稿/);assert.doesNotMatch(ui.root.innerHTML,/data-chat="idea"/)
})
test('工具栏使用图标，会话与模型分开，消息操作保留索引和确认',async()=>{
 const ui=mount();const model='demo/qwen4-max'
 ui.ctx.api=async()=>({session:{id:'s',title:'对话',messages:[{role:'user',id:'q',text:'问题'},reply]},sessions:[{id:'s',title:'对话'}],privacy:{native:true,model,models:[model]},enabled:true})
 await ui.click('open');const html=ui.root.innerHTML
 assert.doesNotMatch(html,/data-chat="idea"/);assert.match(html,/data-chat="new"[^>]*aria-label="新对话"/)
 assert.match(html,/data-chat="history"[\s\S]*dk-composer[\s\S]*name="model"/);assert.match(html,/qwen4-max/i)
 for(const a of ['copy','edit','retry','branch'])assert.match(html,new RegExp(`data-chat="${a}"[^>]*data-i="1"`))
 await ui.click('branch','1');assert.match(ui.root.innerHTML,/接第 2 条继续/)
})
test('面板内浏览与返回保留输入和阅读位置，标题可编辑且不会触发发送',async()=>{
 const ui=mount([reply]);await ui.click('open');ui.text('草稿');ui.log.scrollTop=42
 await ui.click('history');assert.match(ui.root.innerHTML,/聊天记录[\s\S]*以往对话[\s\S]*测试/);assert.doesNotMatch(ui.root.innerHTML,/dk-composer/)
 await ui.click('backChat');assert.equal(ui.log.scrollTop,42);assert.match(ui.root.innerHTML,/草稿/)
 await ui.click('rename');assert.match(ui.root.innerHTML,/name="chatTitle"/)
 const key=k=>ui.root.onkeydown({target:{name:'chatTitle',value:'  画面方向  '},key:k,preventDefault(){}})
 await key('Escape');assert.doesNotMatch(ui.root.innerHTML,/name="chatTitle"/);assert.equal(ui.root.dataset.mode,'focus')
 await ui.click('rename');await key('Enter');assert.equal(ui.requests.at(-1).action,'rename');assert.equal(ui.requests.at(-1).title,'画面方向');assert.match(ui.root.innerHTML,/草稿/)
})
test('新会话改名持久化，拒绝错账号、过时及无效改名，首条消息不覆盖自定义标题',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'swc-spaces-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const a=crypto.randomUUID(),b=crypto.randomUUID(),store=openStorage(dir)
 const chat=createPiChat({models:['mock'],provider:'offline',open:async()=>({model:{}}),buildTools:()=>[],run:async()=>({entries:[{id:'one',parentId:null}],leaf:'one',text:'已生成'})})
 const call=(action,fields={},user=a)=>chat.dispatch(store,user,{pick:()=>[]},{action,...fields})
 const {session,canRename}=call('new');assert.ok(canRename)
 const change={sessionId:session.id,previous:session.title,title:'稿件甲'}
 assert.throws(()=>call('rename',change,b));for(const title of [' ','x'.repeat(81),'a\nb'])assert.throws(()=>call('rename',{...change,title}))
 assert.equal(call('rename',change).session.title,'稿件甲');assert.throws(()=>call('rename',{...change,title:'旧窗口'}))
 const sent=call('send',{sessionId:session.id,text:'第一条消息',notice:'["offline","mock",2]'})
 assert.equal(sent.session.title,'稿件甲');assert.ok(sent.sessions[0].updatedAt>0)
 await new Promise(r=>setImmediate(r));const reopened=createPiChat({models:[]}).dispatch(openStorage(dir),a,{},{action:'list'})
 assert.equal(reopened.session.title,'稿件甲');assert.equal(reopened.session.messages.length,2)
})
test('在历史列表点击外部再回输入框，仍恢复对话而非留在历史页',async()=>{
 const ui=mount([reply]);await ui.click('open');ui.text('未发内容');ui.log.scrollTop=31
 await ui.click('history');ui.outside();await ui.click()
 assert.match(ui.root.innerHTML,/未发内容/);assert.equal(ui.log.scrollTop,31)
})
test('改名失败保留输入；历史页拖入文件不触发浏览器导航',async()=>{
 const ui=mount([reply]);await ui.click('open');await ui.click('rename')
 ui.ctx.api=async()=>{throw Error('标题已经变化')}
 await ui.root.onkeydown({target:{name:'chatTitle',value:'我的新标题'},key:'Enter',preventDefault(){}})
 assert.match(ui.root.innerHTML,/value="我的新标题"/);assert.match(ui.root.innerHTML,/标题已经变化/)
 await ui.click('cancelTitle');await ui.click('history');let prevented=false
 ui.root.ondrop({dataTransfer:{files:[{}]},preventDefault(){prevented=true}});assert.ok(prevented)
})
test('第一次使用也可切换模型，先建空会话且保留草稿，不发送',async()=>{
 const ui=mount(),actions=[]
 ui.ctx.api=async req=>{
  actions.push(req.action)
  const session=req.action==='list'?null:{id:'first',title:'新会话',messages:[]}
  return {session,sessions:session?[session]:[],enabled:true,privacy:{native:true,model:req.model||'demo/a',models:['demo/a','demo/b']}}
 }
 await ui.click('open');assert.match(ui.root.innerHTML,/name="model"/)
 ui.text('草稿');await ui.root.onchange({target:{name:'model',value:'demo/b'}})
 assert.deepEqual(actions,['list','new','switchModel']);assert.match(ui.root.innerHTML,/草稿/);assert.match(ui.root.innerHTML,/value="demo\/b" selected/)
})
test('无消息只在迷你和完整之间切换，选材草稿不算聊天记录',async()=>{
 const ui=mount();ui.dock.add({id:'x',title:'素材'})
 assert.equal(ui.root.dataset.mode,'mini');assert.doesNotMatch(ui.root.innerHTML,/data-chat="quick"/)
 await ui.click('open');assert.equal(ui.root.dataset.mode,'focus');assert.ok(ui.work.inert)
 assert.match(ui.root.innerHTML,/aria-label="缩回迷你输入框"/);assert.doesNotMatch(ui.root.innerHTML,/>收起<|data-chat="quick"/)
 await ui.click('min');assert.equal(ui.root.dataset.mode,'mini');assert.equal(ui.work.inert,false)
 await ui.click();assert.equal(ui.root.dataset.mode,'mini');assert.ok(ui.dock.has('x'))
})
test('有消息时收放图标切换完整和快捷；点击外部才临时折叠，再点击原位恢复',async()=>{
 const ui=mount([reply]);await ui.click('open')
 assert.match(ui.root.innerHTML,/aria-label="切换到快捷对话"/);assert.doesNotMatch(ui.root.innerHTML,/data-chat="min"/)
 await ui.click('quick');assert.equal(ui.root.dataset.mode,'quick')
 assert.doesNotMatch(ui.root.innerHTML,/data-chat="min"|>收起</)
 ui.text('还未发送');ui.log.scrollTop=57;ui.input.setSelectionRange(1,2)
 ui.root.onpointerleave?.({});ui.root.onblur?.({});ui.root.onfocusout?.({target:{closest:()=>null}})
 assert.equal(ui.root.dataset.mode,'quick')
 ui.outside({closest:()=>({open:true})});assert.equal(ui.root.dataset.mode,'quick')
 ui.outside();ui.outside();assert.equal(ui.root.dataset.mode,'mini');assert.match(ui.root.innerHTML,/还未发送/)
 ui.input.setSelectionRange(2,3);await ui.click();assert.equal(ui.root.dataset.mode,'quick');assert.equal(ui.log.scrollTop,57)
 assert.equal(ui.input.selectionStart,1);assert.equal(ui.input.selectionEnd,2);assert.equal(ui.doc.activeElement,ui.input)
 assert.equal(ui.requests.length,1);assert.match(ui.root.innerHTML,/还未发送/)
 await ui.click('open');ui.dock.collapseChat();assert.equal(ui.root.dataset.mode,'mini')
 await ui.click();assert.equal(ui.root.dataset.mode,'focus');assert.ok(ui.work.inert)
 await ui.click('new');assert.match(ui.root.innerHTML,/缩回迷你输入框/)
})

test('点击图标显式展开会重新同步最新消息，临时点击恢复不额外请求',async()=>{
 const messages=[reply],ui=mount(messages)
 await ui.click('open');await ui.click('quick');ui.outside();await ui.click()
 assert.equal(ui.requests.length,1)
 ui.ctx.api=async req=>{
  ui.requests.push(req)
  return {session:{id:'s',messages:[{...reply,text:'其他窗口的新回复'}]},sessions:[],enabled:true}
 }
 await ui.click('open')
 assert.equal(ui.requests.length,2);assert.deepEqual(ui.requests[1],{op:'chat',action:'list',sessionId:'s'})
 assert.match(ui.root.innerHTML,/其他窗口的新回复/)
})

test('Ctrl 或 Shift 加回车在选区处换行并同步草稿，不发送',async()=>{
 const ui=mount();await ui.click('open')
 ui.input.setRangeText=function(text,start,end,mode){assert.equal(mode,'end');this.value=this.value.slice(0,start)+text+this.value.slice(end);this.setSelectionRange(start+1,start+1)}
 for(const modifier of ['ctrlKey','shiftKey']){
  ui.text('甲乙丙');ui.input.setSelectionRange(1,2);let prevented=false
  ui.root.onkeydown({key:'Enter',[modifier]:true,target:ui.input,preventDefault(){prevented=true}})
  assert.ok(prevented);assert.equal(ui.input.value,'甲\n丙');assert.equal(ui.input.selectionStart,2)
  ui.outside();assert.match(ui.root.innerHTML,/甲\n丙/);await ui.click()
 }
 assert.deepEqual(ui.requests.map(r=>r.action),['list'])
})
test('中文选词、长按和手改正文不触发发送',async()=>{
 const ui=mount();await ui.click('open');ui.text('选词中')
 for(const extra of [{isComposing:true},{keyCode:229},{repeat:true},{target:{name:'edit'}}]){
  ui.root.onkeydown({key:'Enter',target:ui.input,preventDefault(){},...extra})
  assert.doesNotMatch(ui.root.innerHTML,/confirmNotice/)
 }
 assert.equal(ui.requests.length,1)
})
test('临时折叠后键盘发送和再次点击都不继承失效的暂停状态',async()=>{
 const ui=mount([reply]);await ui.click('open');ui.text('发送一次');ui.outside()
 const sending=ui.root.onkeydown({key:'Enter',target:ui.input,preventDefault(){}});await ui.click('confirmNotice');await sending
 assert.equal(ui.requests.filter(x=>x.action==='send').length,1);assert.equal(ui.root.dataset.mode,'focus')
 await ui.click('quick');await ui.click();assert.equal(ui.root.dataset.mode,'quick')
})
test('小库复制传递本次触发按钮；临时折叠时点击发送不被恢复动作吞掉',async()=>{
 const ui=mount([reply]);await ui.click('open');await ui.click('copy')
 assert.equal(ui.copies[0][0],reply.text);assert.equal(ui.copies[0][1].dataset.chat,'copy')
 ui.text('发送这句');ui.outside();const sending=ui.click('send');await ui.click('confirmNotice');await sending;assert.equal(ui.requests.filter(x=>x.action==='send').length,1)
 assert.equal(ui.root.dataset.mode,'focus');assert.match(ui.root.innerHTML,/发送这句/)
})
test('点击离开后回复到达不抢焦点，回到输入栏显示新回复，重置后不继承旧状态',async()=>{
 const ui=mount([reply]);await ui.click('open');ui.text('草稿')
 const gate=Promise.withResolvers();ui.ctx.api=()=>gate.promise
 const pending=ui.click('send');await ui.click('confirmNotice');ui.outside();assert.equal(ui.root.dataset.mode,'mini')
 gate.resolve({session:{id:'s',messages:[{...reply,text:'新回复'}]},sessions:[],enabled:true});await pending
 assert.equal(ui.root.dataset.mode,'mini');await ui.click();assert.match(ui.root.innerHTML,/新回复/)
 ui.outside();ui.dock.reset();await ui.click();assert.equal(ui.root.dataset.mode,'mini')
})
