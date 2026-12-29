import test from 'node:test'
import assert from 'node:assert/strict'
import {mountChat} from '../prototype7/chat78.mjs'
import {icon} from '../prototype7/icons.mjs'
import {escapeHTML as esc} from '../prototype7/model.mjs'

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
   const session={id:'s',title:'测试',messages};return {session,sessions:[session],enabled:true}}}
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
 assert.match(html,/name="session"[\s\S]*dk-composer[\s\S]*name="model"/);assert.match(html,/qwen4-max/i)
 for(const a of ['copy','edit','retry','branch'])assert.match(html,new RegExp(`data-chat="${a}"[^>]*data-i="1"`))
 await ui.click('branch','1');assert.match(ui.root.innerHTML,/接第 2 条继续/)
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

test('临时折叠后键盘发送和再次点击都不继承失效的暂停状态',async()=>{
 const ui=mount([reply]);await ui.click('open');ui.text('发送一次');ui.outside()
 await ui.root.onkeydown({key:'Enter',ctrlKey:true,target:ui.input,preventDefault(){}})
 assert.equal(ui.requests.filter(x=>x.action==='send').length,1);assert.equal(ui.root.dataset.mode,'focus')
 await ui.click('quick');await ui.click();assert.equal(ui.root.dataset.mode,'quick')
})
test('小库复制传递本次触发按钮；临时折叠时点击发送不被恢复动作吞掉',async()=>{
 const ui=mount([reply]);await ui.click('open');await ui.click('copy')
 assert.equal(ui.copies[0][0],reply.text);assert.equal(ui.copies[0][1].dataset.chat,'copy')
 ui.text('发送这句');ui.outside();await ui.click('send');assert.equal(ui.requests.filter(x=>x.action==='send').length,1)
 assert.equal(ui.root.dataset.mode,'focus');assert.match(ui.root.innerHTML,/发送这句/)
})
test('点击离开后回复到达不抢焦点，回到输入栏显示新回复，重置后不继承旧状态',async()=>{
 const ui=mount([reply]);await ui.click('open');ui.text('草稿')
 const gate=Promise.withResolvers();ui.ctx.api=()=>gate.promise
 const pending=ui.click('send');ui.outside();assert.equal(ui.root.dataset.mode,'mini')
 gate.resolve({session:{id:'s',messages:[{...reply,text:'新回复'}]},sessions:[],enabled:true});await pending
 assert.equal(ui.root.dataset.mode,'mini');await ui.click();assert.match(ui.root.innerHTML,/新回复/)
 ui.outside();ui.dock.reset();await ui.click();assert.equal(ui.root.dataset.mode,'mini')
})
