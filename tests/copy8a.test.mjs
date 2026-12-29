import test from 'node:test'
import assert from 'node:assert/strict'
import {copyText,copied} from '../prototype7/model.mjs'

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
