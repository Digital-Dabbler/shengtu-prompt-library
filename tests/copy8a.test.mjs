import test from 'node:test'
import assert from 'node:assert/strict'
import {copyText,copied} from '../prototype7/model.mjs'
import * as model from '../prototype7/model.mjs'
import {createPics} from '../prototype7/pics74.mjs'

async function pictures(t,respond,state='done',batchProgress=true){
 const children=[],tools={},calls=[],messages=[]
 const list={children,querySelector:q=>children.find(n=>q.includes(`"${n.dataset.key}"`)),append(n){children.push(n)}}
 const root={set innerHTML(html){if(!html)children.length=0},ownerDocument:{createElement:()=>({dataset:{},remove(){children.splice(children.indexOf(this),1)}})},querySelector:q=>q==='.p74list'?list:q==='.p74tools'?tools:q==='.p74head'?{}:null}
 const jobs=[]
 const pics=createPics(root,{epoch:()=>0,esc:String,toast:s=>messages.push(s),refresh:async()=>{},api:async q=>{
  if(q.action==='reverse')return jobs[q.index]={group:q.group,id:String(q.index),state,text:'原文'}
  calls.push(q);return respond(q,jobs)
 }},{enabled:()=>true,auto:()=>false,imageAuto:()=>true,batchProgress,highQuality:async()=>''})
 t.after(pics.dispose)
 pics.start([{file:{},preview:'a'},{file:{},preview:'b'}]);await new Promise(r=>setImmediate(r))
 const click=(p74,key)=>root.onclick({target:{closest:()=>({dataset:{p74,key}})}})
 await click('open','1')
 const edit=value=>root.oninput({target:{name:'p74Text',dataset:{key:'1'},value}})
 edit('手改')
 return {children,tools,calls,messages,edit,click,save:()=>click('save'),pick:checked=>root.onchange({target:{name:'p74Pick',value:'1',checked}})}
}

test('旧服务不支持多图进度时只读回退，不发新接口',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const p=await pictures(t,(q,jobs)=>({...jobs[q.id],state:'done'}),'queued',false)
 t.mock.timers.tick(1500);await new Promise(r=>setImmediate(r))
 assert.deepEqual(p.calls.map(x=>x.action),['get','get'])
})
test('多图每轮只查一次，缺项单独恢复，不覆盖已完成图片的手改',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const p=await pictures(t,(q,jobs)=>{
  if(q.action==='progress')return {jobs:[{...jobs[1],state:'done'}]}
  if(q.action==='groupCollect')return {jobs:[]}
  if(p.calls.length<=3)throw Error('离线')
  return {...jobs[0],state:'done'}
 },'queued')
 const tick=async ms=>{t.mock.timers.tick(ms);await new Promise(r=>setImmediate(r))}
 await tick(1500);assert.equal(p.calls.length,1);assert.deepEqual(p.calls[0].ids,['0','1'])
 await p.click('open','1');p.edit('保留手改');await tick(5000);await tick(5000);await tick(5000)
 assert.equal(p.calls.length,3);assert.match(p.children[0].innerHTML,/更新进度/)
 await p.click('sync','0');assert.match(p.children[0].innerHTML,/原文/)
 await p.save();assert.deepEqual(p.calls[4].edits,{'0':'原文','1':'保留手改'})
})

test('图片收录按图片偏好保存已有小词，并说明不会再次计费',async t=>{
 const p=await pictures(t,(q,jobs)=>({jobs}))
 assert.match(p.tools.innerHTML,/name="p74Auto" checked/);assert.match(p.tools.innerHTML,/保存已有小词/)
 assert.match(p.tools.innerHTML,/不另收费/);await p.save();assert.equal(p.calls[0].auto,true)
})

test('收录只移除已确认的选中图片，未选的最后一张保留编辑和未选状态',async t=>{
 const p=await pictures(t,(q,jobs)=>({jobs:q.ids.map(id=>({...jobs[id],savedId:'saved',savedText:q.edits[id]}))}))
 await p.pick(false);await p.save()
 assert.equal(p.children.length,1);assert.match(p.children[0].innerHTML,/手改/)
 assert.match(p.children[0].innerHTML,/name="p74Pick"[^>]*>/);await p.save();assert.equal(p.calls.length,1)
 await p.pick(true);await p.save();assert.deepEqual(p.calls[1].edits,{'1':'手改'})
})

test('部分回执缺失且核对失败时保留编辑，再次收录先核对，不能把旧正文当成新编辑',async t=>{
 const p=await pictures(t,(q,jobs)=>{
  if(q.action==='groupCollect')return {jobs:[{...jobs[0],savedId:'a',savedText:'原文',reused:true}]}
  if(p.calls.length===2)throw Error('离线')
  return {...jobs[1],savedId:'b',savedText:'旧正文'}
 })
 await p.save();assert.equal(p.children.length,1);assert.match(p.children[0].innerHTML,/未确认/)
 assert.match(p.messages[0],/重复 1/);await p.save()
 assert.deepEqual(p.calls.map(q=>q.action),['groupCollect','get','get'])
 assert.match(p.children[0].innerHTML,/不一致/);assert.match(p.children[0].innerHTML,/手改/)
})

test('同一任务已从历史收录其他正文时，不误报手改已保存',async t=>{
 const p=await pictures(t,(q,jobs)=>({jobs:[{...jobs[1],savedId:'b',savedText:'原文'},{...jobs[0],savedId:'a',savedText:'原文'}]}))
 await p.save()
 assert.equal(p.children.length,1);assert.match(p.children[0].innerHTML,/不一致/)
 assert.match(p.children[0].innerHTML,/手改/);assert.deepEqual(p.messages,['已收录 1 条'])
})

test('中途异常后逐项核对，只重试尚未收录的图片并使用最新编辑',async t=>{
 const p=await pictures(t,(q,jobs)=>{
  if(q.action==='get')return q.id==='0'?{...jobs[0],savedId:'a',savedText:'原文'}:jobs[1]
  if(p.calls.length===1)throw Error('中断')
  return {jobs:[{...jobs[1],savedId:'b',savedText:q.edits['1']}]}
 })
 await p.save();assert.equal(p.children.length,1);assert.match(p.children[0].innerHTML,/手改/)
 assert.match(p.messages[0],/已收录 1/);p.edit('新编辑');await p.save()
 assert.deepEqual(p.calls.at(-1).edits,{'1':'新编辑'});assert.match(p.messages[1],/已收录 1/)
})

test('旧方案按句尾标记分区，只复制原正文，不改原件',()=>{
 const body='正面直闪。\n  背景压暗。'
 const x=Object.freeze({kind:1,text:body+'库内已有对应小词可直接组合：硬光、颗粒。来源：「样例甲」「样例乙」两条描述一致。',avoid:'逆光',note:'夜景'})
 assert.equal(model.itemCopyText(x),body)
 assert.deepEqual(model.planDetail(x),{body,terms:'硬光、颗粒。',sources:['「样例甲」','「样例乙」两条描述一致。']})
})
test('独立字段保留来源分行；正文中普通的来源描述和其他类型不截断',()=>{
 const text='  画面光线来源：窗外。\n保留空格  '
 assert.deepEqual(model.planDetail({text,raw:{planSources:'甲\n乙',relatedTerms:'光斑'}}),{body:text,terms:'光斑',sources:['甲','乙']})
 for(const kind of [0,2])assert.equal(model.itemCopyText({kind,text:'正文。来源：甲',avoid:'乙'}),'正文。来源：甲\n避免：乙')
 assert.equal(model.itemCopyText({kind:1,text:'来源：仅此一句'}),'来源：仅此一句')
 const body='夜景。来源：左侧窗户。保持暗部。'
 assert.equal(model.itemCopyText({kind:1,text:body,raw:{planSources:'样片甲'}}),body)
})
test('方案复制只切换图标状态，重复点击延长反馈',t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const button={dataset:{planCopy:''},childNodes:[],replaceChildren:assert.fail}
 copied(button);t.mock.timers.tick(1000);copied(button);t.mock.timers.tick(500)
 assert.equal(button.dataset.planCopy,'done');t.mock.timers.tick(1000);assert.equal(button.dataset.planCopy,'')
})

function browser(t,clipboard,command){
 const calls=[],dialog={append(node){calls.push('append');node.parentElement=dialog},scrollTop:120,scrollLeft:2}
 const input={parentElement:dialog,selectionStart:3,selectionEnd:5,selectionDirection:'backward',scrollTop:31,scrollLeft:8,
  closest:()=>dialog,focus(opts){assert.equal(opts.preventScroll,true);doc.activeElement=input},
  setSelectionRange(...args){calls.push(args)}}
 const range={},selection={rangeCount:1,getRangeAt:()=>range,removeAllRanges(){calls.push('clear')},addRange(r){calls.push(r===range?'restore':'wrong')}}
 const doc={activeElement:input,querySelector:()=>dialog,getSelection:()=>selection,
  createElement(tag){assert.equal(tag,'textarea');return {style:{},dataset:{},focus(){doc.activeElement=this;input.scrollTop=0;dialog.scrollTop=0},select(){calls.push(this.value)},remove(){calls.push('remove')}}},
  execCommand(action){calls.push(action);return command()}}
 for(const [name,value] of Object.entries({navigator:{clipboard},document:doc})){
  const old=Object.getOwnPropertyDescriptor(globalThis,name)
  Object.defineProperty(globalThis,name,{configurable:true,value})
  t.after(()=>{if(old)Object.defineProperty(globalThis,name,old);else delete globalThis[name]})
 }
 return {calls,dialog,input,doc}
}

test('浏览器允许时只写入原文，不触碰焦点或剪贴板读取接口',async t=>{
 let sent
 const b=browser(t,{writeText:async text=>{sent=text},readText:assert.fail},assert.fail)
 const text='Ａ <tag>\n  中文 '
 assert.equal(await copyText(text),true);assert.equal(sent,text);assert.deepEqual(b.calls,[])
})
test('普通 HTTP 没有剪贴板接口时同步选择全部正文，在当前对话框复制，恢复焦点和滚动',async t=>{
 const {calls,input,dialog,doc}=browser(t,undefined,()=>true)
 const text='一行\n二行',pending=copyText(text)
 assert.ok(calls.includes('copy'));assert.equal(await pending,true)
 assert.deepEqual(calls,['append',text,'copy','remove','clear','restore',[3,5,'backward']]);assert.equal(doc.activeElement,input)
 assert.equal(dialog.scrollTop,120);assert.equal(input.scrollTop,31)
})
for(const mode of ['success','false','throw'])test('写入被拒后兼容复制结果：'+mode,async t=>{
 const {calls,doc,input}=browser(t,{async writeText(){throw Error('拒绝')}},()=>{if(mode==='throw')throw Error('拒绝');return mode==='success'})
 assert.equal(await copyText('正文'),mode==='success');assert.ok(calls.includes('remove'));assert.equal(doc.activeElement,input)
})
test('重复复制按钮原位反馈延长到末次后 1.5 秒；保留原图标、子节点及按钮事件',t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const original=[{svg:true},{text:'复制'}],event=()=>{},button={onclick:event,childNodes:[...original],replaceChildren(...nodes){this.childNodes=nodes}}
 copied(button);assert.deepEqual(button.childNodes,['✓ 已复制']);t.mock.timers.tick(1000);copied(button);t.mock.timers.tick(500)
 assert.deepEqual(button.childNodes,['✓ 已复制']);t.mock.timers.tick(1000)
 assert.equal(button.childNodes[0],original[0]);assert.equal(button.childNodes[1],original[1]);assert.equal(button.onclick,event)
})
