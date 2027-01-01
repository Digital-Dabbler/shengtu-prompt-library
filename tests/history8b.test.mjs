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
import {execFileSync} from 'node:child_process'
import {documentPython} from '../server/spaces/files79.mjs'
import {planCover} from '../server/spaces/media.mjs'
import * as photos from '../server/spaces/photo72.mjs'

test('会话图片只按分支编号解析，封面超限重压缩，读取需本人权限和当前版本',async t=>{
 const jpeg=execFileSync(documentPython(),['-IB','-c',`import sys,random
from PIL import Image
im=Image.frombytes('RGB',(512,512),random.Random(1).randbytes(512*512*3))
im.save(sys.stdout.buffer,format='JPEG',quality=90)`],{windowsHide:true,timeout:15000})
 const image='data:image/jpeg;base64,'+jpeg.toString('base64')
 assert.throws(()=>planCover(image),/150 KiB/)
 const cover=await photos.proposalImage([image],1,'plan')
 assert.ok(cover.length<150000&&planCover(cover)===cover)
 assert.ok(await photos.proposalImage([image,cover],2,'plan')===cover)
 assert.ok(await photos.proposalImage([image],1,'prompt')===image)
 for(const index of [0,2,1.5,'1'])await assert.rejects(photos.proposalImage([image],index,'prompt'),/编号/)
 await assert.rejects(photos.proposalImage([image],1,'term'))
 await assert.rejects(photos.proposalImage(['https://invalid.example/'],1,'plan'))
 const root=mkdtempSync(join(tmpdir(),'swc-spaces-'));t.after(()=>rmSync(root,{recursive:true,force:true}))
 const store=openStorage(root),owner=randomUUID(),mine=connect(store,randomUUID(),owner,'person',undefined,{integrated:true})
 const other=connect(store,owner,owner,'person',undefined,{integrated:true})
 const {items:[plan,empty]}=mine({op:'save',items:[{kind:'plan',title:'演练方案',text:'正面光',cover},{kind:'plan',title:'无图',text:'侧面光'}]})
 const {item:prompt}=mine({op:'favorite',title:'演练提示词',text:'硬光轮廓',image})
 for(const [row,expected] of [[plan,cover],[prompt,image],[empty,null]]){
  assert.ok(photos.libraryImage(mine,row.id,row.version)===expected)
  assert.throws(()=>photos.libraryImage(other,row.id,row.version))
  assert.throws(()=>photos.libraryImage(mine,row.id,randomUUID()))
 }
})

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

test('旧 auto 首次拆分保留原值，图片与文字偏好互不覆盖',()=>{
 for(const auto of [true,false]){
  let data={auto,jobs:[]}
  const smart=smartIntake(),store={read:()=>structuredClone(data),commit:files=>{data=Object.values(files)[0]}}
  const api=(fields)=>smart.dispatch(store,'demo',assert.fail,fields?{action:'preference',...fields}:{action:'settings'})
  assert.equal(api().imageAuto,auto)
  api({auto:!auto});assert.equal(api().imageAuto,auto)
  api({imageAuto:!auto});api({imageAuto:auto});assert.equal(api().auto,!auto)
  assert.throws(()=>api({imageAuto:1}));assert.equal(api().imageAuto,auto)
 }
})

test('旧批量入口切换图片选项，不改变文字收费选项',()=>{
 const batch=createBatch({}, {esc}, {auto:()=>false,imageAuto:()=>true,enabled:()=>true,button:()=>'',render(){}})
 batch.reset();batch.open();batch.click('bulkImages');assert.match(batch.content(),/name="bulkAuto" checked/)
 batch.change({name:'bulkAuto',checked:false});batch.change({name:'bulkAuto',checked:true})
 batch.click('bulkText');assert.doesNotMatch(batch.content(),/name="bulkAuto" checked/)
})

test('图片批量进度只返回本人指定的轻量结果，保留重启提示和旧查询',()=>{
 const smart=smartIntake(),store={read:()=>({jobs:['a','b','c'].map(id=>({id,kind:'image',state:id==='a'?'running':'done',preview:'图',text:id}))})}
 const api=fields=>smart.dispatch(store,'demo',()=>({items:[]}),fields)
 const {jobs}=api({action:'progress',ids:['a','b','missing']})
 assert.deepEqual(jobs.map(j=>j.id),['a','b']);assert.equal(jobs[0].state,'failed');assert.match(jobs[0].error,/重启/)
 assert.equal(jobs[1].preview,undefined);assert.equal(api({action:'get',id:'b'}).preview,'图')
 assert.throws(()=>api({action:'progress',ids:Array(31).fill('a')}))
})

async function setup(t){
 const calls=[],forgot=[],messages=[]
 const jobs=['a','b','c'].map((id,i)=>({id,kind:'text',group:i===2?undefined:'g',index:i,savedId:id,title:'标题'+id,added:3,state:'done',at:'2026-01-02T10:12:30Z'}))
 const root={ownerDocument:{createElement:()=>({contains:()=>false}),addEventListener(){}},classList:{remove(){}},querySelector(){},replaceChildren(){this.innerHTML=''}}
 let h
 const settings={confirm:true,fail:null}
 const ctx={icon,esc,live:true,epoch:()=>0,rows:()=>[],refresh:async()=>{},toast:s=>messages.push(s),confirm:async(...args)=>{settings.question=args;return settings.confirm},api:async q=>{
  calls.push(q)
  if(q.action==='settings')return {enabled:true,auto:false,imageAuto:true}
  if(q.action==='preference')return {}
  if(q.action==='list')return {jobs:structuredClone(jobs).map(j=>{if(q.knownPreviews?.includes(j.id))delete j.preview;return j})}
  if(q.action==='get')return jobs.find(j=>j.id===q.id)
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
test('图片开关不授权文字提取，文字开关也不改图片选择',async t=>{
 const {h,calls}=await setup(t)
 assert.equal(h.imageAuto(),true);assert.equal(h.auto(),false)
 await h.setImageAuto(false);await h.setImageAuto(true)
 assert.equal(h.auto(),false);assert.deepEqual(calls.at(-1),{op:'smart',action:'preference',imageAuto:true})
 await h.setAuto(true);await h.setAuto(false);assert.equal(h.imageAuto(),true)
})

test('重新打开历史复用已有预览，不保留服务端已删除记录',async t=>{
 const {h,calls,jobs,root}=await setup(t)
 Object.assign(jobs[0],{kind:'image',preview:'demo-preview'});await h.history()
 jobs.splice(1,1);await h.history();assert.deepEqual(calls.at(-1).knownPreviews,['a'])
 assert.match(root.innerHTML,/demo-preview/);assert.doesNotMatch(root.innerHTML,/标题b/)
})

test('详情无多余菜单，历史管理仅清理记录，不提供整批写库操作',async t=>{
 const {root,click,jobs}=await setup(t)
 assert.match(root.innerHTML,/aria-label="返回收录"[\s\S]*任务历史[\s\S]*>管理</)
 assert.doesNotMatch(root.innerHTML,/本批操作|bulkPick|撤销本批|type="checkbox"/)
 assert.match(root.innerHTML,/新增 3 个小词/)
 root.scrollTop=75;await click('resume','a');assert.match(root.innerHTML,/aria-label="返回历史"/);assert.doesNotMatch(root.innerHTML,/batchGroup|ck-more|删除记录|更多操作/)
 await click('history');assert.equal(root.scrollTop,75)
 await click('manage');await click('pick','a');assert.doesNotMatch(root.innerHTML,/batchGroup|groupUndo/)
 await click('pick','c');assert.doesNotMatch(root.innerHTML,/batchGroup/);await click('pick','c')
 await click('manage');assert.equal(root.scrollTop,75)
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

test('按分类只读展示小词与悬浮正文，旧撤销动作不能发出请求',async t=>{
 const {root,click,jobs,calls}=await setup(t)
 jobs[0].newTerms=['海浪','蓝色','细沙'].map((title,i)=>({title,id:String(i),browseCategory:i===1?'色彩':'场景',text:'a<b'}))
 await click('resume','a');assert.match(root.innerHTML,/场景[\s\S]*海浪[\s\S]*细沙[\s\S]*色彩[\s\S]*蓝色/)
 assert.match(root.innerHTML,/a&lt;b/);assert.doesNotMatch(root.innerHTML,/×/)
 assert.doesNotMatch(root.innerHTML,/removeTerm|restoreTerm|撤销|ck-removed/)
 const n=calls.length;await click('removeTerm','0');await click('restoreTerm','0');await click('groupUndo','g');assert.equal(calls.length,n)
})

test('进行中的历史不可勾选删除，不能进入批次写库',async t=>{
 const {root,click,jobs,h}=await setup(t)
 for(const job of jobs)job.state='queued'
 await h.history();await click('manage');await click('selectAll');assert.match(root.innerHTML,/已选 0/)
 await click('manage');await click('resume','a');assert.doesNotMatch(root.innerHTML,/batchGroup|groupUndo/)
})

test('历史中的未收录图片与失败任务只能查看和复制，不提供重试或收录',async t=>{
 const {root,click,jobs,calls}=await setup(t)
 for(const state of ['done','failed','cancelled']){
  Object.assign(jobs[0],{kind:'image',savedId:null,state,text:'图片原文',preview:'example'})
  await click('resume','a');assert.match(root.innerHTML,/图片原文/);assert.doesNotMatch(root.innerHTML,/data-action="(save|retry|delete|batchGroup)"/)
  const n=calls.length;await click('save');await click('retry');assert.equal(calls.length,n);await click('history')
 }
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
