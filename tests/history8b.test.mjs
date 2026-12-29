import test from 'node:test'
import assert from 'node:assert/strict'
import {createSmart} from '../prototype7/smart7.mjs'
import {createBatch} from '../prototype7/bulk7.mjs'
import {escapeHTML as esc} from '../prototype7/model.mjs'
import {icon} from '../prototype7/icons.mjs'
import {smartIntake} from '../server/spaces/smart.mjs'
import {connect} from '../server/spaces/service.mjs'
import {openStorage} from '../server/spaces/storage.mjs'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {createPics} from '../prototype7/pics74.mjs'

test('历史删除后，原收录页只提交保留的图片及其编辑',async()=>{
 const children=[],list={children,querySelector:q=>children.find(n=>q.includes(`"${n.dataset.key}"`)),append(n){children.push(n)}}
 const root={ownerDocument:{createElement:()=>({dataset:{},remove(){children.splice(children.indexOf(this),1)}})},querySelector:q=>q==='.p74list'?list:{}}
 let request
 const pics=createPics(root,{epoch:()=>0,esc:String,toast(){},refresh:async()=>{},api:async data=>{
  if(data.action==='reverse')return {state:'done',id:'item'+data.index,text:'original'}
  request=data;return {jobs:[{id:'item1',savedId:'saved'}]}
 }},{enabled:()=>true,auto:()=>false,highQuality:async()=>''})
 pics.start([{file:{},preview:'a'},{file:{},preview:'b'}]);await new Promise(r=>setImmediate(r))
 root.oninput({target:{name:'p74Text',dataset:{key:'1'},value:'保留编辑'}})
 pics.forget(new Set(['item0']));await root.onclick({target:{closest:()=>({dataset:{p74:'save'}})}})
 assert.deepEqual(request.ids,['item1']);assert.deepEqual(request.edits,{item1:'保留编辑'});pics.dispose()
})

async function setup(t){
 const calls=[],forgot=[],messages=[]
 const jobs=['a','b','c'].map((id,i)=>({id,kind:'text',group:i===2?undefined:'g',index:i,savedId:id,title:'标题'+id,added:3,state:'done',at:'2026-01-02T10:12:30Z'}))
 const root={ownerDocument:{createElement:()=>({contains:()=>false}),addEventListener(){}},classList:{remove(){}},querySelector(){},replaceChildren(){this.innerHTML=''}}
 let h
 const settings={confirm:true,fail:null}
 const ctx={icon,esc,live:true,epoch:()=>0,rows:()=>[],refresh:async()=>{},toast:s=>messages.push(s),confirm:async(...args)=>{settings.question=args;return settings.confirm},api:async q=>{
  calls.push(q)
  if(q.action==='settings')return {enabled:true}
  if(q.action==='list')return {jobs:structuredClone(jobs)}
  if(q.action==='get')return jobs.find(j=>j.id===q.id)
  if(['removeTerm','restoreTerm'].includes(q.action)){
   const job=jobs.find(j=>j.id===q.id)
   settings.terms??=job.newTerms;settings.hidden??=new Set()
   if(q.action==='removeTerm')settings.hidden.add(q.termId);else settings.hidden.delete(q.termId)
   return {...job,newTerms:settings.terms.filter(x=>!settings.hidden.has(x.id))}
  }
  if(q.action==='remove'){
   if(q.id===settings.fail)throw Error('网络中断')
   const i=jobs.findIndex(j=>j.id===q.id);assert.ok(i>=0);jobs.splice(i,1);return {ok:true}
  }
  assert.fail('出现非历史删除请求')
 }}
 const view=createSmart(root,ctx,createBatch,(_root,_ctx,handlers)=>{h=handlers;return {open(){},dispose(){},forget:ids=>forgot.push(...ids)}})
 await view.reset();await h.history()
 t.after(()=>view.reset())
 return {root,settings,calls,jobs,forgot,h,messages,click:(action,id)=>root.onclick({target:{closest:()=>({dataset:{action,id}})}})}
}
test('详情无多余菜单，批次只在历史管理中选中同组后显示',async t=>{
 const {root,click,jobs}=await setup(t)
 assert.match(root.innerHTML,/aria-label="返回收录"[\s\S]*任务历史[\s\S]*>管理</)
 assert.doesNotMatch(root.innerHTML,/本批操作|bulkPick|撤销本批|type="checkbox"/)
 assert.match(root.innerHTML,/新增 3 个小词/)
 root.scrollTop=75;await click('resume','a');assert.match(root.innerHTML,/aria-label="返回历史"/);assert.doesNotMatch(root.innerHTML,/batchGroup|ck-more|删除记录|更多操作/)
 await click('history');assert.equal(root.scrollTop,75)
 await click('manage');await click('pick','a');assert.match(root.innerHTML,/batchGroup/)
 await click('pick','c');assert.doesNotMatch(root.innerHTML,/batchGroup/);await click('pick','c')
 jobs[1].title='新的任务状态';await click('batchGroup','g');assert.match(root.innerHTML,/新的任务状态/);assert.match(root.innerHTML,/撤销本批/);assert.match(root.innerHTML,/aria-label="返回历史"/)
 await click('history');assert.equal(root.scrollTop,75)
})

test('历史详情原地展开与收起，不跳词库；保留换行、位置，换记录不串正文',async t=>{
 const {root,click,jobs,calls,messages}=await setup(t)
 jobs[0].text='原始正文\n<第二行>';jobs[0].savedText='后来改过的正文'
 jobs[1].text='另一条记录'
 root.scrollTop=78;await click('resume','a');root.scrollTop=12
 assert.doesNotMatch(root.innerHTML,/data-action="inspect"|原始正文/)
 const count=calls.length;await click('togglePrompt')
 assert.match(root.innerHTML,/收起提示词[\s\S]*原始正文\n&lt;第二行&gt;/)
 assert.doesNotMatch(root.innerHTML,/后来改过的正文/);assert.equal(root.scrollTop,12)
 await click('togglePrompt');assert.doesNotMatch(root.innerHTML,/原始正文/);assert.equal(calls.length,count);assert.deepEqual(messages,[])
 await click('togglePrompt');await click('history');assert.equal(root.scrollTop,78)
 await click('resume','b');assert.doesNotMatch(root.innerHTML,/原始正文|另一条记录/)
 await click('togglePrompt');assert.match(root.innerHTML,/另一条记录/)
})

test('按分类核对，撤销保留词名和位置，恢复或超时后只更新对应行',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const {root,click,jobs,calls}=await setup(t)
 jobs[0].newTerms=['海浪','蓝色','细沙'].map((title,i)=>({title,id:String(i),browseCategory:i===1?'色彩':'场景',text:'a<b'}))
 await click('resume','a');assert.match(root.innerHTML,/场景[\s\S]*海浪[\s\S]*细沙[\s\S]*色彩[\s\S]*蓝色/)
 assert.match(root.innerHTML,/a&lt;b/);assert.doesNotMatch(root.innerHTML,/×/)
 root.scrollTop=85;await click('removeTerm','0');assert.match(root.innerHTML,/ck-removed[\s\S]*海浪[\s\S]*restoreTerm/)
 assert.equal(root.scrollTop,85);await click('removeTerm','2');await click('restoreTerm','0')
 assert.match(root.innerHTML,/海浪[\s\S]*细沙/);t.mock.timers.tick(8000)
 assert.doesNotMatch(root.innerHTML,/细沙|restoreTerm/);assert.match(root.innerHTML,/海浪/)
 assert.equal(root.scrollTop,85);assert.deepEqual(calls.filter(q=>q.termId).map(q=>q.termId),['0','2','0'])
})

test('整批仍在排队时，详情可以进入批次取消，但不可勾选删除',async t=>{
 const {root,click,jobs,h}=await setup(t)
 for(const job of jobs)job.state='queued'
 await h.history();await click('manage');await click('selectAll');assert.match(root.innerHTML,/已选 0/)
 await click('manage');await click('resume','a');assert.match(root.innerHTML,/data-action="batchGroup"/)
 await click('batchGroup','g');assert.match(root.innerHTML,/取消剩余任务/)
})

test('模拟库删除同批部分任务历史，不影响已存提示词、小词或其他成员',t=>{
 const root=mkdtempSync(join(tmpdir(),'swc-spaces-'));t.after(()=>rmSync(root,{recursive:true,force:true}))
 const store=openStorage(root),a=randomUUID(),b=randomUUID(),smart=smartIntake()
 const api=(user,action,fields={})=>smart.dispatch(store,user,connect(store,user,null,'person',undefined,{integrated:true,smart:true}),{action,...fields})
 const mine=connect(store,a,null,'person',undefined,{integrated:true})
 mine({op:'save',items:[{kind:'term',title:'海风',text:'sea breeze'}]})
 const {jobs}=api(a,'texts',{texts:['晴空演练','雨天演练','海岛演练'],group:randomUUID(),auto:false})
 const before=mine({op:'list'});assert.equal(before.items.length,4)
 assert.throws(()=>api(b,'remove',{id:jobs[0].id}))
 for(const j of jobs.slice(0,2))api(a,'remove',{id:j.id})
 assert.equal(api(a,'list').jobs.length,1);assert.deepEqual(mine({op:'list'}),before)
})
test('管理模式可跨批多选，取消确认不删除，确认只调用记录删除',async t=>{
 const {root,click,settings,calls,jobs,forgot}=await setup(t)
 await click('manage');await click('pick','a');await click('pick','c');assert.match(root.innerHTML,/已选 2/)
 settings.confirm=false;await click('deleteSelected');assert.equal(jobs.length,3)
 settings.confirm=true;await click('deleteSelected');assert.match(settings.question.join(''),/不影响/)
 assert.deepEqual(jobs.map(j=>j.id),['b']);assert.deepEqual(forgot,['a','c']);assert.equal(calls.filter(q=>q.action==='remove').length,2)
 assert.doesNotMatch(root.innerHTML,/已选/)
})
test('处理中不可选，部分删除失败时保留未删除选择，不自动重试',async t=>{
 const {click,settings,calls,jobs,root,h}=await setup(t)
 jobs[2].state='running';await h.history();await click('manage');await click('selectAll');assert.match(root.innerHTML,/已选 2/)
 settings.fail='b';await click('deleteSelected');assert.deepEqual(jobs.map(j=>j.id),['b','c']);assert.match(root.innerHTML,/已选 1/)
 assert.match(root.innerHTML,/网络中断/);assert.equal(calls.filter(q=>q.action==='remove').length,2)
 await click('manage');assert.doesNotMatch(root.innerHTML,/已选/)
})
