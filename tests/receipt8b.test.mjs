import test from 'node:test'
import assert from 'node:assert/strict'
import {createCollect} from '../prototype7/collect74.mjs'

function fixture(t){
 t.mock.timers.enable({apis:['setTimeout']})
 const notice={matches(q){return this.hover&&q.includes(':hover')||this.focused&&q.includes(':focus-within')}},form={},results={},actions=[]
 const root={querySelector:name=>({'[data-feedback]':notice,'[data-form]':form,'[data-pics]':results})[name]}
 let state='done',seq=0
 const api=async(action,{texts})=>{
  actions.push(action)
  const job=index=>({id:String(++seq),index,batch:'b',savedId:'s',state,added:1})
  return texts?{jobs:texts.map((_,i)=>job(i))}:{job:job(0)}
 }
 const collector=createCollect(root,{esc:String,icon:String,refresh:async()=>{},confirm:async()=>true},
  {activeCheck:()=>()=>true,auto:()=>true,enabled:()=>true,api,watch(){},observe(){}})
 async function submit(next='done',n=1){
  state=next
  for(let i=0;i<n;i++)await collector.ingest({kind:'text',text:'示例'+i})
  await root.onclick({target:{closest:()=>({dataset:{c74:'collect'}})}})
 }
 return {collector,notice,submit,actions,tick:n=>t.mock.timers.tick(n)}
}

test('完成六秒后移除批量提示；相同轮询不延长，迟到更新不重新弹出',async t=>{
 const {collector,notice,submit,tick}=fixture(t)
 await submit('done',3)
 tick(5000);assert.match(notice.innerHTML,/已保存 3 条/)
 collector.feedback([{id:'2',state:'done'}]);tick(999);assert.match(notice.innerHTML,/查看/)
 tick(1);assert.equal(notice.innerHTML,'')
 assert.equal(collector.feedback([{id:'1',state:'done'}]),false)
})
test('等待、处理失败和进度错误不会过期；成功后重新计时，下一条不受旧计时影响',async t=>{
 const {collector,notice,submit,tick}=fixture(t)
 await submit('running');tick(8000);assert.match(notice.innerHTML,/正在提取/)
 collector.feedback([{id:'1',progressError:'进度异常'}]);tick(8000);assert.match(notice.innerHTML,/进度异常/)
 collector.feedback([{id:'1',state:'failed'}]);tick(8000);assert.match(notice.innerHTML,/重试/)
 collector.feedback([{id:'1',state:'done'}]);tick(5500)
 await submit();tick(500);assert.match(notice.innerHTML,/小词提取完成/)
 tick(5500);assert.equal(notice.innerHTML,'')
})
test('鼠标悬停或键盘焦点保护查看和撤销，离开后才隐藏',async t=>{
 const {notice,submit,tick}=fixture(t)
 await submit();tick(4500);notice.hover=true;tick(10000)
 notice.focused=true;notice.hover=false;tick(10000)
 assert.match(notice.innerHTML,/撤销/)
 notice.focused=false;tick(6000);assert.equal(notice.innerHTML,'')
})
test('历史清理只隐藏有关联的提示，不撤销素材；释放时取消定时器',async t=>{
 const {collector,notice,submit,tick,actions}=fixture(t)
 await submit('done',2);collector.forget(['unrelated']);assert.match(notice.innerHTML,/已保存/)
 collector.forget(new Set(['2']));assert.equal(notice.innerHTML,'');assert.deepEqual(actions,['texts'])
 await submit();collector.forget('3');assert.equal(notice.innerHTML,'')
 await submit();collector.dispose();notice.innerHTML='其他页面';tick(6000);assert.equal(notice.innerHTML,'其他页面')
})
