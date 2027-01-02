import test from 'node:test'
import assert from 'node:assert/strict'
import {mountChat} from '../prototype7/chat78.mjs'
import {icon} from '../prototype7/icons.mjs'
import {escapeHTML as esc} from '../prototype7/model.mjs'
import {createPiChat,validatePi} from '../server/spaces/chat711.mjs'
import {openStorage} from '../server/spaces/storage.mjs'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

const term=n=>({title:'材质'+n,text:'texture '+n,browseCategory:'材质',visualRole:'控制纹理'+n,quote:'纹理'+n})
async function fakeTurn(t,perform,extra={}){
 const {connect}=await import('../server/spaces/service.mjs'),{materials}=await import('../server/spaces/material78.mjs')
 const dir=mkdtempSync(join(tmpdir(),'swc-spaces-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const store=openStorage(dir),id=crypto.randomUUID(),run=connect(store,id,id,'person',undefined,{integrated:true}),mat=materials(run)
 let turns=0
 const chat=createPiChat({provider:'offline',models:['mock'],open:async()=>({model:{}}),buildTools:x=>x,...extra,run:async ctx=>{
  turns++;await perform(ctx,turns)
  const leaf='a'+turns;return {entries:[...ctx.entries,{id:leaf,parentId:ctx.parentLeaf}],leaf,text:'模拟：已提交全部',calls:1}
 }})
 t.after(()=>chat.close())
 const req=(body,account=id)=>chat.dispatch(store,account,mat,body).session
 const send=(o={})=>req({action:'send',text:'测试',notice:'["offline","mock",4,"term-role"]',...o})
 const s=send();const call=(action,body={},account)=>req({sessionId:s.id,action,...body},account)
 async function done(){for(let i=0;i<100&&chat.busy();i++)await new Promise(r=>setImmediate(r));assert.ok(!chat.busy());return call('list').messages.at(-1)}
 const file=`members/${id}/data/pi711.json`
 return {call,done,send,id:s.id,turns:()=>turns,assets:()=>run({op:'list'}).items,mat,undo:batch=>mat.undoBatch(batch),stored:()=>store.read(file),legacyChange:fn=>{const data=store.read(file);fn(data.sessions[0].messages);store.commit({[file]:data},()=>{})}}
}
test('单卡收录：执行被拒不遗留待执行卡或误报成功',async t=>{
 const h=await fakeTurn(t,({tools})=>tools.draftTerms([term(1)])),m=await h.done()
 h.mat.approveItems=()=>{throw Error('来源版本已更新')}
 assert.throws(()=>h.call('collectTerms',collect(m,{index:0})),/来源版本/)
 const s=h.call('list');assert.equal(s.messages.length,2);assert.ok(!s.messages[1].termDraft.proposalId);assert.ok(!s.messages[1].termDraft.finished);assert.equal(h.assets().length,0)
})
const prep=(m,index)=>({messageId:m.id,revision:m.termDraft.revision,items:[{index}]})
const saveTerm=i=>({...term(i),action:'save',kind:'term'})
const collect=(m,...items)=>({messageId:m.id,revision:m.termDraft.revision,items,previewVersion:5})
test('单卡收录：直接确认选中项，保留手改；完成、刷新、撤销均不重新开放整批',async t=>{
 const h=await fakeTurn(t,({tools})=>tools.draftTerms([term(1),term(2)])),m=await h.done()
 const args=collect(m,{index:1,title:'新名称'})
 for(const patch of [{previewVersion:4},{revision:'过期'},{items:[{index:1,quote:'伪造'}]},{items:[{index:1,action:'delete'}]}])assert.throws(()=>h.call('collectTerms',{...args,...patch}))
 assert.throws(()=>h.call('collectTerms',args,crypto.randomUUID()));assert.equal(h.assets().length,0)
 const rows=h.call('collectTerms',args).messages,r=rows.at(-1),f=rows[1].termDraft.finished
 assert.ok(r.directTerms&&r.approved&&r.approvedBatch);assert.equal(f.receiptId,r.id);assert.equal(f.added,1);assert.equal(f.skipped,1)
 assert.equal(h.assets().length,1);assert.equal(h.assets()[0].title,'新名称');assert.equal(h.turns(),1)
 assert.throws(()=>h.call('collectTerms',args));assert.throws(()=>h.call('collectTerms',collect(rows[1],{index:0})))
 const after=h.call('undoApproved',{messageId:r.id}).messages[1];assert.equal(after.termDraft.finished.undone,true);assert.equal(h.assets().length,0)
 assert.throws(()=>h.call('collectTerms',collect(after,{index:1})));assert.equal(h.turns(),1)
})
test('单卡收录：重复汇总，未通过项可单独补填，完成项禁止再提交',async t=>{
 const h=await fakeTurn(t,({tools})=>tools.draftTerms([term(1),term(1),{...term(2),visualRole:''}]))
 const m=await h.done();assert.ok(m.termDraft.items[1].duplicate)
 const a=h.call('collectTerms',collect(m,{index:0})).messages[1];const f=a.termDraft.finished
 assert.deepEqual([f.added,f.remaining,f.duplicates],[1,1,1]);assert.throws(()=>h.call('collectTerms',collect(a,{index:0,text:'更改'})))
 const b=h.call('collectTerms',collect(a,{index:2,visualRole:'调整表面纹理'})).messages[1]
 assert.equal(b.termDraft.finished.remaining,0);assert.equal(b.termDraft.finished.added,2);assert.equal(b.termDraft.finished.receiptIds.length,2)
 assert.equal(h.assets().length,2);assert.equal(h.turns(),1)
})
test('单卡收录：新错误不擅自缩小写入范围，修正后再收录，全部重复不写库',async t=>{
 const h=await fakeTurn(t,({tools})=>tools.draftTerms([term(1),term(2)])),m=await h.done()
 const a=h.call('collectTerms',collect(m,{index:0},{index:1,text:''})).messages[1]
 assert.equal(h.assets().length,0);assert.ok(a.termDraft.notice);assert.ok(!a.termDraft.finished)
 h.call('collectTerms',collect(a,{index:0},{index:1,text:'texture 2'}));assert.equal(h.assets().length,2)
 h.send({sessionId:h.id});const b=await h.done();assert.ok(b.termDraft.items.every(x=>x.duplicate))
 const f=b.termDraft.finished;assert.throws(()=>h.call('collectTerms',collect(b)))
 assert.equal(f.duplicates,2);assert.equal(f.added,0);assert.equal(h.assets().length,2)
})
test('单卡收录：旧版已批准记录按原关联折叠，保留未处理项的只读历史',async t=>{
 const h=await fakeTurn(t,({tools})=>tools.draftTerms([term(1),term(2)]));const m=await h.done()
 const p=h.call('prepareTerms',prep(m,0)).messages.at(-1);h.call('approve',{messageId:p.id,selected:[0],previewVersion:4})
 const f=h.call('list').messages[1].termDraft.finished;assert.equal(f.added,1);assert.equal(f.skipped,1)
 assert.deepEqual(f.mergedIds,[p.id]);assert.equal(h.call('list').messages[1].termDraft.items[0].outcome,'已收录')
 assert.throws(()=>h.call('collectTerms',collect(h.call('list').messages[1],{index:1})),/结束/)
})
test('结束后的同条模型提案仅展示一份回执，后续新任务不带已完成候选',async t=>{
 let ctx;const h=await fakeTurn(t,async({tools,prompt},turn)=>{if(turn===1)return tools.propose(saveTerm(1));ctx=JSON.parse(prompt)})
 const m=await h.done(),a=h.call('approve',{messageId:m.id,selected:[0],previewVersion:4}).messages.at(-1)
 assert.deepEqual(a.termDraft.finished.mergedIds,[m.id]);h.send({sessionId:h.id});await h.done();assert.equal(ctx.termDrafts,undefined)
})
test('单卡收录：校验后他处已收录的内容变化须先展示，不在本次擅自少写',async t=>{
 const h=await fakeTurn(t,({tools})=>tools.draftTerms([term(1),term(2)]));const a=await h.done();h.send({sessionId:h.id});const b=await h.done()
 h.call('collectTerms',collect(a,{index:0}));const view=h.call('collectTerms',collect(b,{index:0},{index:1}));assert.equal(h.assets().length,1)
 const after=view.messages.find(m=>m.id===b.id);assert.ok(after.termDraft.notice);assert.ok(after.termDraft.items[0].duplicate)
 h.call('collectTerms',collect(after,{index:1}));assert.equal(h.assets().length,2)
})
test('单卡收录：问题项单独修复失败不能重开已完成项',async t=>{
 const h=await fakeTurn(t,({tools})=>tools.draftTerms([term(1),{...term(2),visualRole:''}]));const m=await h.done()
 const a=h.call('collectTerms',collect(m,{index:0})).messages[1];const b=h.call('collectTerms',collect(a,{index:1})).messages[1]
 assert.equal(b.termDraft.finished.added,1);assert.equal(b.termDraft.finished.remaining,1);assert.ok(b.termDraft.notice)
 assert.throws(()=>h.call('collectTerms',collect(b,{index:0,text:'replace'})))
})
test('补正两项只有一项修好时不丢手改，历史撤销后同步回执',async t=>{
 const h=await fakeTurn(t,({tools})=>tools.draftTerms([term(1),{...term(2),title:''},{...term(3),title:''}]))
 const m=await h.done(),a=h.call('collectTerms',collect(m,{index:0})).messages[1]
 const b=h.call('collectTerms',collect(a,{index:1,title:'修好'},{index:2})).messages[1]
 assert.equal(b.termDraft.finished.remaining,2);assert.equal(h.assets().length,1)
 const c=h.call('collectTerms',collect(b,{index:1})).messages.at(-1);assert.equal(h.assets().length,2)
 h.undo(c.approvedBatch);assert.equal(h.call('list').messages[1].termDraft.finished.added,1)
})
test('批内同文条目不因前项手改而丢失；仅库内已存在才直接隐藏',async t=>{
 const h=await fakeTurn(t,({tools})=>tools.draftTerms([term(1),term(1)]));const m=await h.done()
 const a=h.call('collectTerms',collect(m,{index:0,text:'手改'})).messages[1]
 assert.equal(h.assets().length,0);assert.ok(!a.termDraft.items[1].duplicate);assert.ok(a.termDraft.notice)
})
test('发布：首轮中断保留草稿且旧版每条回复都能找到真实节点',async t=>{
 const h=await fakeTurn(t,async({tools})=>{await tools.draftTerms([term(1)]);throw Error('mock')})
 const m=await h.done();assert.ok(m.recovered);const p=h.call('prepareTerms',prep(m,0)).messages.at(-1)
 assert.ok(p.proposal);const stored=h.stored().sessions[0];assert.equal(stored.entries.length,0)
 assert.ok(stored.messages.every(x=>x.role==='user'||stored.entries.some(e=>e.id===x.leaf)))
 assert.equal(h.call('list').messages.at(-1).id,p.id)
 const broken=h.stored();broken.sessions[0].savedResults[0].after='missing';assert.throws(()=>validatePi(broken,broken.account))
 h.legacyChange(rows=>rows.push({role:'assistant',parentId:rows[0].id,id:crypto.randomUUID(),leaf:null,recovered:true,text:'旧格式中断'}))
 assert.equal(h.call('list').messages.at(-1).text,'旧格式中断')
 assert.equal(h.call('list').messages.filter(x=>x.recovered).length,3)
})
test('发布：分析候选只沿成功回复的祖先链复用，同题重试不串入',async t=>{
 let n=0,seen
 const h=await fakeTurn(t,async({tools,prompt},turn)=>{
  if(turn<=2){for(const i of turn===1?[1,2]:[3])await tools.analyzeIntake({text:'纹理'+i});return}
  seen=JSON.parse(prompt).termDrafts;await tools.proposeDraft(seen.at(-1))
 },{textModel:'mock',analyze:async()=>({terms:[term(++n)]})})
 const allow=async()=>{await new Promise(r=>setImmediate(r));h.call('decideAnalysis',{requestId:h.call('list').analysis.id,accepted:true})}
 await allow();await allow();const first=await h.done();h.call('retry',{messageId:first.id,notice:'["offline","mock",4,"term-role"]'});await allow();const retry=await h.done()
 for(const [reply,count,label] of [[first,2,2],[retry,1,3]]){
  h.send({sessionId:h.id,parentId:reply.id});const m=await h.done();assert.equal(seen?.length,count);assert.equal(m.proposal.items[0].text,term(label).text)
 }
 assert.equal(n,3)
})
test('发布：撤销更新版本，旧页面不能沿用旧版本提交',async t=>{
 const h=await fakeTurn(t,({tools})=>tools.draftTerms([term(1),term(2)]));const p=h.call('prepareTerms',prep(await h.done(),0)).messages.at(-1)
 const prior=h.call('approve',{messageId:p.id,selected:[0],previewVersion:4}).messages[1]
 const next=h.call('undoApproved',{messageId:p.id}).messages[1];assert.notEqual(prior.termDraft.revision,next.termDraft.revision)
 assert.throws(()=>h.call('prepareTerms',prep(prior,1)));assert.throws(()=>h.call('prepareTerms',prep(next,1)),/结束/)
 assert.equal(next.termDraft.finished.undone,true);assert.equal(next.termDraft.finished.skipped,1)
})
test('发布：回退后批准则只读，取消仍可重选，状态不确定时不解锁',async t=>{
 for(const state of ['approved','rejected','approving']){
  const h=await fakeTurn(t,({tools})=>tools.draftTerms([term(1),term(2)]));const m=await h.done()
  const p=h.call('prepareTerms',prep(m,0)).messages.at(-1)
  h.legacyChange(rows=>Object.assign(rows.at(-1),{[state]:true,...state==='approved'&&{selected:[0]}}))
  const a=h.call('list').messages[1];if(state==='approving'){assert.equal(a.termDraft.proposalId,p.id);continue}
  assert.ok(!a.termDraft.proposalId);assert.equal(!!a.termDraft.items[0].savedBy,state==='approved');assert.equal(a.termDraft.revision,h.call('list').messages[1].termDraft.revision)
  if(state==='approved'){assert.equal(a.termDraft.finished.added,1);assert.throws(()=>h.call('prepareTerms',prep(a,1)),/结束/)}
  else assert.ok(h.call('prepareTerms',prep(a,1)).messages.at(-1).proposal)
 }
})
test('发布：旧页面无法批准部分成功的提案，刷新后仅批准所选',async t=>{
 const h=await fakeTurn(t,({tools})=>tools.propose([saveTerm(1),{...saveTerm(2),browseCategory:'无效分类'}]));const m=await h.done()
 const args={messageId:m.id,selected:[0]};for(const previewVersion of [undefined,3])assert.throws(()=>h.call('approve',{...args,previewVersion}),/刷新/)
 assert.equal(h.assets().length,0);h.call('approve',{...args,previewVersion:4});assert.equal(h.assets().length,1)
})
test('发布：连续两次分析与独立草稿成功后分别可用，授权不保留',async t=>{
 let n=0;const h=await fakeTurn(t,async({tools})=>{for(const i of [1,2])await tools.analyzeIntake({text:'纹理'+i});await tools.draftTerms([term(3)])},{textModel:'mock',analyze:async()=>({terms:[term(++n)]})})
 for(let i=0;i<2;i++){await new Promise(r=>setImmediate(r));h.call('decideAnalysis',{requestId:h.call('list').analysis.id,accepted:true})}
 const m=await h.done();assert.equal(m.analysisCount,2);const s=h.call('list');assert.ok(!s.analysis);assert.deepEqual(s.messages.filter(x=>x.termDraft).map(x=>x.termDraft.items[0].text),['texture 1','texture 2','texture 3']);assert.ok(s.messages[1].analysisComplete)
 assert.ok(h.call('prepareTerms',prep(s.messages[1],0)).messages.at(-1).proposal);assert.equal(n,2)
})
test('发布：同轮分次批准全部标记收录',async t=>{
 const h=await fakeTurn(t,async({tools})=>{for(const i of [1,2])await tools.propose(saveTerm(i))});const m=await h.done()
 const p=h.call('approve',{messageId:m.id,selected:[0,1],previewVersion:4}).messages.at(-1)
 assert.equal(h.assets().length,2);assert.equal(p.termDraft.items.filter(x=>x.savedBy===p.id).length,2)
})
test('发布：撤销 A 不解锁 B，不残留 A 的已收录标记',async t=>{
 const h=await fakeTurn(t,({tools})=>tools.draftTerms([term(1),term(2)]));const m=await h.done(),a=h.call('prepareTerms',prep(m,0)).messages.at(-1)
 const d=h.call('approve',{messageId:a.id,selected:[0],previewVersion:4}).messages[1]
 // 上一版可产生 A 已批准、B 待审的历史数据；新版不再允许打开已结束卡。
 const b={...a,id:crypto.randomUUID(),proposal:{action:'batch',items:[saveTerm(2)]},draftLinks:[{id:m.id,indices:[1],offset:0}]}
 h.legacyChange(rows=>{rows[1].termDraft.proposalId=b.id;rows.push({...b,leaf:rows[1].leaf})})
 const row=h.call('undoApproved',{messageId:a.id}).messages[1];assert.equal(row.termDraft.proposalId,b.id);assert.ok(!row.termDraft.items[0].savedBy)
 const end=h.call('reject',{messageId:b.id}).messages[1];assert.ok(!end.termDraft.items[0].issue);assert.equal(h.assets().length,0)
})
test('提取23项，直接修正和准备所选，拒绝越权、伪造引文与重放，批准不重调模型',async t=>{
 const h=await fakeTurn(t,({tools})=>tools.draftTerms(Array.from({length:23},(_,i)=>({...term(i),...i===0&&{browseCategory:'不存在'}}))))
 const m=await h.done();assert.equal(m.termDraft.items.length,23);assert.match(m.termDraft.items[0].issue,/分类/)
 const arg={messageId:m.id,revision:m.termDraft.revision,items:[{index:0,browseCategory:'材质'},{index:1}]}
 assert.throws(()=>h.call('prepareTerms',arg,crypto.randomUUID()))
 assert.throws(()=>h.call('prepareTerms',{...arg,items:[{index:0,quote:'伪造'}]}))
 const p=h.call('prepareTerms',arg).messages.at(-1);assert.equal(p.proposal.items.length,2);assert.equal(h.assets().length,0)
 assert.throws(()=>h.call('prepareTerms',arg));h.call('approve',{messageId:p.id,selected:[1],previewVersion:4})
 assert.equal(h.assets().length,1);assert.equal(h.assets()[0].text,term(1).text);assert.equal(h.turns(),1)
 assert.throws(()=>h.call('approve',{messageId:p.id,selected:[0]}));assert.equal(h.call('list').messages.find(x=>x.id===m.id).termDraft.proposalId,undefined)
 assert.match(h.call('list').messages.find(x=>x.id===m.id).termDraft.items[1].issue,/已收录/)
 h.call('undoApproved',{messageId:p.id});assert.equal(h.call('list').messages.find(x=>x.id===m.id).termDraft.items[1].issue,undefined)
})
test('分次提交的有效项累计而不覆盖，未知请求不冒充业务失败项数',async t=>{
 const h=await fakeTurn(t,async({tools})=>{for(const i of [1,2])await tools.propose({...term(i),kind:'term',action:'save'});await tools.draftTerms([term(3)])})
 const m=await h.done();assert.equal(m.operation.prepared,2);assert.equal(m.termDraft.items.length,3)
 h.call('reject',{messageId:m.id});assert.equal(h.call('list').messages.at(-1).termDraft.proposalId,undefined)
})
test('候选准备回执不改变当前分支，旧消息仍可从 Pi 上下文按编号引用',async t=>{
 const h=await fakeTurn(t,async({tools,prompt},n)=>{if(n===1)return tools.draftTerms([term(1)]);if(n===3)assert.equal(JSON.parse(prompt).termDrafts[0].count,1)})
 const a=await h.done();h.send({sessionId:h.id});const b=await h.done()
 const p=h.call('prepareTerms',{messageId:a.id,revision:a.termDraft.revision,items:[{index:0}]}).messages.at(-1)
 h.call('reject',{messageId:p.id});h.send({sessionId:h.id});const last=await h.done()
 assert.equal(h.call('list').messages.find(m=>m.id===last.parentId).parentId,b.id)
})
test('工具部分拒绝时仍保留有效小词，失败事实独立于模型文字',async t=>{
 const h=await fakeTurn(t,async({tools})=>{try{await tools.propose([term(1),{...term(2),browseCategory:'错误分类'}].map(x=>({...x,action:'save',kind:'term'})))}catch{}})
 const m=await h.done();assert.equal(m.operation.prepared,1);assert.equal(m.operation.failed,1);assert.equal(m.proposal.items.length,1);assert.match(m.termDraft.items[1].issue,/分类/);assert.equal(h.assets().length,0)
})
test('提案工具拒绝、模型误报时返回真实失败数，不生成确认卡',async t=>{
 const h=await fakeTurn(t,async({tools})=>{try{await tools.propose({action:'delete',kind:'plan',id:'bad'})}catch{}})
 const m=await h.done();assert.equal(m.operation.failed,1);assert.equal(m.operation.prepared,0);assert.ok(!m.proposal)
})
test('后续 Pi 可引用候选编号，不接受其他会话或旧版本',async t=>{
 const h=await fakeTurn(t,async({tools,prompt},turn)=>{
  if(turn===1)return tools.draftTerms([term(1),term(2)])
  const [d]=JSON.parse(prompt).termDrafts;await tools.proposeDraft({...d,indices:[2]})
 });await h.done();h.send({sessionId:h.id});const m=await h.done();assert.equal(m.proposal.items[0].text,term(2).text);assert.equal(h.assets().length,0)
})
test('专用分析成功而尾轮失败：保留可用结果，不重复付费，不产生写库授权',async t=>{
 let paid=0
 const h=await fakeTurn(t,async({tools},turn)=>{if(turn>1)return;await tools.analyzeIntake({text:'纹理1'});throw Object.assign(Error('offline'),{calls:2})},{textModel:'mock',analyze:async()=>{paid++;return {terms:[term(1)]}}})
 await new Promise(r=>setImmediate(r));const requestId=h.call('list').analysis.id;h.call('decideAnalysis',{requestId,accepted:true})
 const m=await h.done();assert.equal(paid,1);assert.equal(m.recovered,true);assert.equal(m.calls,2);assert.equal(m.termDraft.items[0].text,'texture 1');assert.ok(!m.proposal);assert.equal(h.assets().length,0)
 assert.throws(()=>h.call('fork',{messageId:m.id}));h.send({sessionId:h.id});const next=await h.done()
 assert.ok(h.call('fork',{messageId:next.id}).forkedFrom)
})
test('专用分析返回后即保存，主动停止时保留分析而不保留授权',async t=>{
 const ready=Promise.withResolvers(),end=Promise.withResolvers()
 const h=await fakeTurn(t,async({tools})=>{await tools.analyzeIntake({text:'纹理1'});ready.resolve();await end.promise},{textModel:'mock',analyze:async()=>({terms:[term(1)]})})
 await new Promise(r=>setImmediate(r));h.call('decideAnalysis',{requestId:h.call('list').analysis.id,accepted:true});await ready.promise
 const stopped=h.call('stop');end.resolve();assert.ok(stopped.messages.at(-1).recovered);assert.equal(stopped.messages.at(-1).termDraft.items.length,1);assert.ok(!stopped.analysis)
})
test('候选重复、不可见来源逐项退回，不允许跨会话复用，版本过期不能重放',async t=>{
 const h=await fakeTurn(t,({tools})=>tools.draftTerms([term(1),term(1),{...term(3),sourcePromptId:crypto.randomUUID(),sourcePromptVersion:crypto.randomUUID()}]))
 const m=await h.done(),items=m.termDraft.items
 assert.match(items[1].issue,/重复/);assert.match(items[2].issue,/来源/)
 const arg={messageId:m.id,revision:m.termDraft.revision,items:[{index:2},{index:0}]}
 const other=h.call('new');assert.throws(()=>h.call('prepareTerms',{...arg,sessionId:other.id}))
 const p=h.call('prepareTerms',arg).messages.at(-1);assert.equal(p.proposal.items.length,1);assert.match(p.operation.reason,/第 3 项/)
 h.call('reject',{messageId:p.id});assert.throws(()=>h.call('prepareTerms',arg))
})
test('重新校验全失败不覆盖旧提案回执',async t=>{
 const h=await fakeTurn(t,({tools})=>tools.propose({...term(1),kind:'term',action:'save'}));const m=await h.done()
 const old=h.call('reject',{messageId:m.id}).messages.at(-1)
 const result=h.call('prepareTerms',{messageId:m.id,revision:old.termDraft.revision,items:[{index:0,text:''}]})
 assert.equal(result.messages.at(-1).operation.failed,1);assert.notEqual(result.messages.at(-1).id,m.id);assert.equal(result.messages.at(-2).operation.prepared,1)
})

test('助手方案独立保存来源和关联小词，编辑保留，投稿只含公开字段',async t=>{
 const {connect}=await import('../server/spaces/service.mjs')
 const {materials}=await import('../server/spaces/material78.mjs')
 const dir=mkdtempSync(join(tmpdir(),'swc-spaces-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const store=openStorage(dir),owner=crypto.randomUUID(),user=crypto.randomUUID()
 const run=connect(store,user,owner,'person',undefined,{integrated:true}),m=materials(run)
 const plan={kind:'plan',action:'save',title:'演练方案',text:'纯正文',planSources:'私人来源',relatedTerms:'私人小词'}
 const preview=m.prepareItem(plan)
 assert.equal(preview.planSources,plan.planSources);assert.equal(preview.relatedTerms,plan.relatedTerms)
 assert.throws(()=>m.prepareItem({...plan,planSources:42}),/无效/)
 assert.throws(()=>m.prepareItem({...plan,relatedTerms:'长'.repeat(20001)}),/无效/)
 const {items:[{id}]}=m.approveItems([preview])
 const row=run({op:'detail',id})
 assert.equal(row.text,plan.text);assert.equal(row.planSources,plan.planSources)
 m.approve(m.prepare({action:'edit',kind:'plan',id,version:row.version,title:'改名'}))
 const [edited]=m.pick([id]);assert.equal(edited.relatedTerms,plan.relatedTerms);assert.equal(edited.planSources,plan.planSources)
 assert.equal(m.query({mode:'versions',id}).items[0].planSources,plan.planSources)
 assert.throws(()=>connect(store,owner,owner)({op:'detail',id}))
 const share=m.prepareItem({action:'share',kind:'plan',id,version:edited.version})
 assert.equal(share.planSources,undefined);assert.equal(share.relatedTerms,undefined)
 m.approveItems([share]);const [entry]=store.read('submissions/queue.json',[])
 assert.equal(entry.text,plan.text);assert.equal(entry.planSources,undefined);assert.equal(entry.relatedTerms,undefined)
})

const reply={id:'answer',role:'assistant',text:'一条演练回复'}
test('交互只激活助手候选块，选择与复制不请求模型、不改变草稿',async()=>{
 const text='```xk-ui\n{"type":"choices","title":"光线","items":["逆光","柔光"]}\n```'
 const h=mount([{role:'user',id:'u',text},{...reply,text}]);h.ctx.chatAccount='test'
 await h.click('open');h.text('未发送')
 assert.equal(h.root.innerHTML.match(/name="replyChoice"/g)?.length,2)
 const n=h.requests.length,button={disabled:true}
 h.root.onchange({target:{name:'replyChoice',dataset:{i:'0'},checked:true,value:'1',closest:()=>({querySelectorAll:()=>[button]})}})
 assert.equal(button.disabled,false)
 await h.click('copyCode');assert.equal(h.copies[0][0],'柔光')
 await h.click('copy','1');assert.equal(h.copies[1][0],'光线\n逆光\n柔光')
 assert.equal(h.requests.length,n);assert.equal(h.input.value,'未发送')
 h.dock.reset();await h.click('open');assert.doesNotMatch(h.root.innerHTML,/value="1" checked/)
})
const promptReply={...reply,text:'开头\n~~~xk-ui\n{"type":"prompt","title":"初稿","text":"原文","actions":["translate","refine"]}\n~~~\n结束'}
async function editedReply(){
 const h=mount([promptReply,{...reply,id:'later'}]);h.ctx.chatAccount='a';await h.click('open');h.text('保留草稿')
 h.root.oninput({target:{name:'replyBody',dataset:{i:'0'},value:'手改\n正文'}})
 return h
}
test('手改正文供复制与引用，折叠保留，原消息不变，可还原',async()=>{
 const h=await editedReply()
 await h.click('copyCode');await h.click('copy');await h.click('quoteReply')
 assert.deepEqual(h.copies.map(c=>c[0]),['手改\n正文','开头\n初稿\n手改\n正文\n结束'])
 assert.equal(h.input.value,'保留草稿\n手改\n正文')
 await h.click('min');await h.click('open');assert.match(h.root.innerHTML,/手改\n正文/)
 await h.click('restoreReply');await h.click('copyCode');assert.equal(h.copies.at(-1)[0],'原文')
 assert.match(promptReply.text,/原文/);assert.ok(h.requests.every(r=>r.action==='list'))
})
test('限定动作：快捷发送只用当前正文，保留未发文字和素材并经过费用确认',async()=>{
 const h=await editedReply();h.dock.add({id:'private',title:'未发素材'})
 await h.click('shorten');assert.equal(h.requests.length,1)
 const pending=h.click('translate');assert.match(h.root.innerHTML,/关于模型费用/)
 assert.match(h.root.innerHTML,/name="replyBody"[^>]*readonly/)
 await h.click('confirmNotice');await pending
 const sent=h.requests.at(-1);assert.equal(sent.action,'send');assert.match(sent.text,/英文.*\n手改\n正文/s)
 assert.equal(sent.parentId,promptReply.id)
 assert.deepEqual(sent.ids,[]);assert.deepEqual(sent.images,[]);assert.doesNotMatch(sent.text,/保留草稿|未发素材/)
 assert.match(h.root.innerHTML,/保留草稿/);assert.match(h.root.innerHTML,/未发素材/)
})
test('取消模型费用不发送，保留手改正文与草稿；空正文不触发',async()=>{
 const h=await editedReply();const pending=h.click('translate');await h.click('dismissNotice');await pending
 assert.match(h.root.innerHTML,/手改\n正文/);assert.match(h.root.innerHTML,/保留草稿/)
 h.root.oninput({target:{name:'replyBody',dataset:{i:'0'},value:' '}});await h.click('translate')
 assert.equal(h.requests.length,1)
})
test('正文框不接管附件，文本仍可正常粘贴',async()=>{
 const h=await editedReply();let stopped=0
 const event={target:{name:'replyBody'},preventDefault(){stopped++},clipboardData:{files:[]}}
 h.root.onpaste(event);assert.equal(stopped,0)
 event.clipboardData.files=[{name:'sample.jpg'}];assert.equal(h.root.onpaste(event),undefined);assert.equal(stopped,1)
})
test('所选引用和定向修改不立即发送',async()=>{
 const h=await editedReply();await h.click('refine');assert.match(h.input.value,/保留草稿.*手改\n正文.*要求/s)
 const c=mount([{...reply,text:'~~~xk-ui\n{"type":"choices","title":"色彩","items":["青","白"]}\n~~~'}]);c.ctx.chatAccount='a';await c.click('open')
 c.root.onchange({target:{name:'replyChoice',dataset:{i:'0'},value:'1',checked:true,closest:()=>null}})
 await c.click('quoteReply');assert.equal(c.input.value,'白');assert.equal(c.requests.length,1)
})
const brief={type:'form',title:'画面方向',fields:[{label:'比例',kind:'single',options:['方形','横版']},{label:'光线',kind:'multi',options:['晨光','侧光']},{label:'细节',kind:'range'},{label:'补充',kind:'text'}]}
const plans={type:'compare',title:'香水瓶',versions:['素雅','华丽'],rows:[{label:'材质',values:['瓷','金']},{label:'背景',values:['白','白']},{label:'光线',values:['柔光','逆光']}]}
async function decision(spec){
 const h=mount([{...reply,text:'~~~xk-ui\n'+JSON.stringify(spec)+'\n~~~'}]);h.ctx.chatAccount='demo';await h.click('open');h.text('未发')
 h.pick=(n,value,checked=true)=>h.root.oninput({target:{name:'replyDecision',dataset:{i:'0',field:String(n)},value,checked,closest:()=>null}})
 return h
}
test('分段单选可回到不指定，滑块与精确输入共用状态，0%不等于空',async()=>{
 const h=await decision(brief)
 assert.match(h.root.innerHTML,/type="radio"/);assert.match(h.root.innerHTML,/type="range"/)
 h.pick(0,'1');h.pick(0,'');h.pick(2,'0');await h.click('min');await h.click('open')
 assert.match(h.root.innerHTML,/type="range"[^>]*value="0"/)
 await h.click('quoteReply');assert.equal(h.input.value,'未发\n画面方向\n细节：0%')
})
test('方案预览与分项选择使用互不干扰的键盘单选组',async()=>{
 const h=await decision(plans)
 const groups=new Set([...h.root.innerHTML.matchAll(/type="radio" name="([^"]+)"/g)].map(m=>m[1]))
 assert.equal(groups.size,4)
 const event={target:{name:[...groups][0]},preventDefault(){},clipboardData:{files:[{name:'demo.jpg'}]}}
 assert.equal(h.root.onpaste(event),undefined)
})
test('选择表单：未填不引用，多选可取消，零值有效，补充与草稿不自动发送',async()=>{
 const h=await decision(brief);assert.match(h.root.innerHTML,/加入草稿/)
 await h.click('quoteReply');assert.equal(h.input.value,'未发')
 h.pick(0,'1');h.pick(1,'0');h.pick(1,'1');h.pick(1,'0',false);h.pick(2,'0');h.pick(3,'保留造型')
 await h.click('quoteReply');assert.equal(h.input.value,'未发\n画面方向\n比例：横版\n光线：侧光\n细节：0%\n补充：保留造型');assert.equal(h.requests.length,1)
})
test('融合按维度取真实片段，切换查看不改选择，重绘保留，复制版本不夹带其他方案',async()=>{
 const h=await decision(plans);assert.match(h.root.innerHTML,/只看差异/)
 h.pick(0,'0');h.pick(2,'1');h.pick(-1,'1');await h.click('copyCode','1');assert.equal(h.copies[0][0],'金，白，逆光')
 await h.click('min');await h.click('open');await h.click('quoteReply')
 assert.equal(h.input.value,'未发\n请融合以下选定内容，生成完整提示词：\n材质：瓷\n光线：逆光');assert.equal(h.requests.length,2)
})
test('百分比越界后不沿用旧值，补充内容按文字恢复，切换账号隔离',async()=>{
 const h=await decision(brief);h.pick(2,'80');h.pick(2,'101');h.pick(3,'</textarea><img src=x>')
 await h.click('quoteReply');assert.equal(h.input.value,'未发');h.pick(2,'100')
 await h.click('min');await h.click('open');assert.match(h.root.innerHTML,/&lt;img/);assert.doesNotMatch(h.root.innerHTML,/<img src=x>/)
 h.ctx.chatAccount='other';await h.click('min');await h.click('open');assert.doesNotMatch(h.root.innerHTML,/rows="2">\s*&lt;/)
})
test('确认费用时锁定表单，表单回车不发送，相同方案提示无差异',async()=>{
 const h=await decision({...plans,rows:[plans.rows[1]]});h.root.onkeydown({key:'Enter',target:{name:'replyDecision'}})
 assert.equal(h.requests.length,1);h.pick(-2,'on',true)
 const pending=h.click('send');const html=h.root.innerHTML;await h.click('dismissNotice');await pending
 assert.match(html,/class="ch-decision" disabled/);assert.match(html,/没有差异/)
 assert.doesNotMatch(h.root.innerHTML,/class="ch-decision" disabled/)
})
test('表单及方案拒绝附带动作、缺列、重复和不支持的输入',async()=>{
 for(const bad of [{...plans,action:'approve'},{...plans,versions:['一','一']},{...plans,rows:[{label:'光线',values:['少一列']}]},{...brief,fields:[{label:'名称',kind:'password'}]},{...brief,fields:[{...brief.fields[0],href:'x'}]}]){
  const h=await decision(bad);assert.match(h.root.innerHTML,/ch-code/);assert.doesNotMatch(h.root.innerHTML,/replyDecision/)
 }
})
const jpeg=n=>'data:image/jpeg;base64,'+Buffer.from('demo'+n).toString('base64')
async function gallery(spec={type:'gallery',title:'选图',indices:[2,1]}){
 const messages=[{id:'u',role:'user',images:[jpeg(1)],text:'第一张'},{...reply,parentId:'u'},
  {id:'v',role:'user',parentId:'answer',images:[jpeg(2)],text:'第二张'},
  {...reply,id:'pair',parentId:'v',text:'~~~xk-ui\n'+JSON.stringify(spec)+'\n~~~'},
  {id:'w',role:'user',parentId:'answer',images:[jpeg(3)],text:'另一条'},
  {...reply,id:'other',parentId:'w'}]
 const h=mount(messages);h.ctx.chatAccount='a';await h.click('open');h.text('保留构图')
 h.select=(value,checked=true)=>h.root.oninput({target:{name:'galleryPick',value,dataset:{i:'0'},checked,closest:()=>null}})
 return h
}
test('图组按分支编号显示，不取旁支；引用不发消息，发送绑定来源且不重传原图',async()=>{
 const h=await gallery();const card=h.root.innerHTML.match(/<fieldset class="ch-gallery"[\s\S]*?<\/fieldset>/)?.[0]
 assert.ok(card?.includes(jpeg(2))&&card.includes(jpeg(1))&&!card.includes(jpeg(3)))
 h.select('2');await h.click('quotePictures');assert.equal(h.requests.length,1);assert.match(h.root.innerHTML,/移除引用图 2/)
 await h.click('quotePictures');assert.equal(h.root.innerHTML.match(/移除引用图 2/g).length,1)
 const sending=h.click('send');await h.click('confirmNotice');await sending
 const sent=h.requests.at(-1);assert.equal(sent.parentId,'pair');assert.deepEqual(sent.images,[]);assert.match(sent.text,/图 2/);assert.match(sent.text,/保留构图/);assert.doesNotMatch(sent.text,/base64/)
})
test('图片提取仅准备草稿；移除后不强行续接旧分支',async()=>{
 const h=await gallery();h.select('1');await h.click('pictureFeatures');assert.match(h.root.innerHTML,/保留构图[\s\S]*提取/);assert.equal(h.requests.length,1)
 await h.click('pictureFeatures');assert.equal(h.root.innerHTML.match(/请提取引用图片/g).length,1)
 await h.click('removePicture','1');assert.doesNotMatch(h.root.innerHTML,/移除引用图/)
 const sending=h.click('send');await h.click('confirmNotice');await sending;assert.equal(h.requests.at(-1).parentId,undefined);assert.equal(h.requests.at(-1).text,'保留构图')
})
test('并排与滑动对比共用图片来源，引用计数与普通附件分开',async()=>{
 const h=await gallery();assert.match(h.root.innerHTML,/并排查看/)
 h.select('1');await h.click('quotePictures');assert.match(h.root.innerHTML,/1 张引用图/)
 await h.click('copy','3');assert.equal(h.copies[0][0],'选图：图 2、图 1')
})
test('图片指令前面插入手写文字，取消引用时只撤掉自动部分',async()=>{
 const h=await gallery();h.select('2');await h.click('pictureCreate')
 h.text('新增，保留构图\n请参考引用图片创作完整提示词。\n额外要求');await h.click('removePicture','2')
 const sending=h.click('send');await h.click('confirmNotice');await sending
 assert.equal(h.requests.at(-1).text,'新增，保留构图\n额外要求')
})
test('图组拒绝越界、重复、远程来源和额外动作',async()=>{
 for(const extra of [{indices:[3]},{indices:[1,1]},{indices:[0]},{indices:['1']},{url:'https://example.org'},{action:'approve'}]){
  const h=await gallery({type:'gallery',title:'选图',indices:[1],...extra});assert.doesNotMatch(h.root.innerHTML,/class="ch-gallery"/);assert.match(h.root.innerHTML,/ch-code/)
 }
})
function mount(messages=[],scope={}){
 const events={},work={},requests=[],copies=[],log={scrollTop:0,scrollHeight:500,clientHeight:100}
 const doc={getElementById:()=>work,addEventListener:(name,fn)=>events[name]=fn}
 let input={name:'text',focus(){doc.activeElement=input},setSelectionRange(start,end){Object.assign(input,{selectionStart:start,selectionEnd:end})}}
 const root={ownerDocument:doc,dataset:{},contains:el=>el===input||el===root,addEventListener:(name,fn)=>events[name]=fn,
  querySelector:q=>q==='.dk-log'?root.dataset.mode==='mini'?null:log:q==='textarea'?input:null}
 const ctx={icon,esc,toast(){},epoch:()=>0,changed(){},copy:(...args)=>copies.push(args),confirm:async()=>true,...scope,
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
 return {root,work,dock,requests,click,outside,copies,ctx,log,doc,input,focus:()=>events.focusin({target:input}),composition:name=>events[name]({target:input}),
  text(value){input.value=value;root.oninput({target:input})}}
}

function libraries(){
 let account='甲',library='A',epoch=0
 const ui=mount([],{accountId:()=>account,libraryId:()=>library,epoch:()=>epoch,chatAccount:account})
 return {...ui,switchTo(id,user=account){account=user;library=id;epoch++;return ui.dock.switchLibrary()}}
}
test('切库：同名会话和素材按账号与库恢复，保留选区，不自动发送',async()=>{
 const ui=libraries()
 await ui.click('open');ui.dock.add({id:'x',title:'一号'});ui.text('最初的草稿');ui.input.setSelectionRange(1,4);ui.outside()
 assert.equal(ui.dock.canSwitchLibrary(),'')
 await ui.switchTo('B');assert.ok(!ui.dock.has('x'));assert.doesNotMatch(ui.root.innerHTML,/最初的草稿/)
 await ui.click('open');ui.text('第二份');ui.outside();ui.input.setSelectionRange(0,0)
 await ui.switchTo('A','乙');assert.ok(!ui.dock.has('x'));assert.doesNotMatch(ui.root.innerHTML,/最初的草稿|第二份/)
 await ui.switchTo('A','甲');assert.equal(ui.requests.at(-1).sessionId,'s');assert.ok(ui.dock.has('x'))
 assert.equal(ui.root.dataset.mode,'mini');await ui.focus();assert.match(ui.root.innerHTML,/一号.*最初的草稿/s)
 assert.deepEqual([ui.input.selectionStart,ui.input.selectionEnd],[1,4]);ui.outside()
 await ui.switchTo('B');assert.match(ui.root.innerHTML,/第二份/);assert.ok(ui.requests.every(x=>x.action==='list'))
 ui.dock.reset();await ui.switchTo('A');assert.ok(!ui.dock.has('x'))
})
test('切库：原库后台生成不停止，迟到进度不显示在新库，再回来按会话核实并恢复未发追加',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const ui=libraries(),gate=Promise.withResolvers();t.after(ui.dock.reset)
 let running=true
 ui.ctx.api=async q=>{
  ui.requests.push(q);if(q.action==='progress')return gate.promise
  return {session:{id:'old',running,messages:running?[]:[reply]},sessions:[],enabled:true,privacy:{native:true},canPollProgress:true}
 }
 await ui.click('open');ui.text('未发追加');ui.outside();t.mock.timers.tick(1500)
 assert.equal(ui.dock.canSwitchLibrary(),'');await ui.switchTo('B');ui.text('别库草稿')
 gate.resolve({sessionId:'old',running:true,analysis:{id:'a',text:'迟到分析'}});await new Promise(r=>setImmediate(r))
 assert.doesNotMatch(ui.root.innerHTML,/迟到分析|未发追加/);running=false
 await ui.switchTo('A');assert.equal(ui.requests.at(-1).sessionId,'old');await ui.focus()
 assert.match(ui.root.innerHTML,/一条演练回复.*未发追加/s);assert.doesNotMatch(ui.root.innerHTML,/别库草稿/)
 assert.ok(ui.requests.every(q=>['list','progress'].includes(q.action)))
})
test('切库：即使模型和账号一致，新库仍独立确认费用',async t=>{
 const ui=libraries(),storage=new Map(),original=Object.getOwnPropertyDescriptor(globalThis,'localStorage')
 Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v)}})
 t.after(()=>{if(original)Object.defineProperty(globalThis,'localStorage',original);else delete globalThis.localStorage})
 await ui.click('open');ui.text('测试');const pending=ui.click('send');await ui.click('confirmNotice');await pending
 ui.outside();await ui.switchTo('B');await ui.click('open');ui.text('另一次');const next=ui.click('send')
 assert.match(ui.root.innerHTML,/关于模型费用/);await ui.click('dismissNotice');await next
 assert.equal(ui.requests.filter(q=>q.action==='send').length,1)
})

test('切库：恢复会话失败后重试只查原会话，不能把草稿发送给默认会话',async()=>{
 const ui=libraries();await ui.click('open');ui.text('指定会话草稿');ui.outside();await ui.switchTo('B')
 const api=ui.ctx.api
 ui.ctx.api=async()=>{throw Error('暂时离线')}
 await ui.switchTo('A');assert.match(ui.root.innerHTML,/暂时离线/);assert.match(ui.root.innerHTML,/指定会话草稿/)
 ui.ctx.api=api;await ui.click('refreshChat');assert.deepEqual(ui.requests.at(-1),{op:'chat',action:'list',sessionId:'s'})
})
test('切库：返回时已删除的会话不允许把原草稿直接附到其他会话',async()=>{
 const ui=libraries();await ui.click('open');ui.text('仅给原会话');ui.outside();await ui.switchTo('B')
 ui.ctx.api=async q=>{ui.requests.push(q);return {session:{id:'other',messages:[reply]},sessions:[],enabled:true}}
 await ui.switchTo('A');assert.match(ui.root.innerHTML,/原会话/);assert.match(ui.root.innerHTML,/仅给原会话/)
 await ui.click('refreshChat');assert.equal(ui.requests.at(-1).sessionId,'s');assert.doesNotMatch(ui.root.innerHTML,/一条演练回复/)
})
test('切库：恢复失败后新建会话为空，原会话恢复时仍有原草稿和素材',async()=>{
 const ui=libraries();await ui.click('open');ui.text('原草稿');ui.dock.add({id:'x',title:'原素材'});ui.outside();await ui.switchTo('B')
 ui.ctx.api=async()=>{throw Error('离线')};await ui.switchTo('A');await ui.click('open')
 ui.ctx.api=async q=>({session:{id:q.action==='new'?'new':q.sessionId,messages:[]},sessions:[{id:'s'}],enabled:true})
 await ui.click('new');assert.equal(ui.dock.chatId(),'new');assert.doesNotMatch(ui.root.innerHTML,/原草稿|原素材/);assert.ok(!ui.dock.has('x'))
 ui.text('新草稿');await ui.click('chooseChat');assert.equal(ui.dock.chatId(),'s');assert.match(ui.root.innerHTML,/原素材.*原草稿/s)
})
test('切库：过期只读提取同账户各库的本地文字与手改，排除服务端消息和其他账户',async()=>{
 const ui=libraries();ui.ctx.libraryName=id=>'库'+id
 ui.ctx.api=async()=>({session:{id:'s',messages:[promptReply]},sessions:[],enabled:true})
 await ui.click('open');ui.text('甲一');ui.root.oninput({target:{name:'replyBody',dataset:{i:'0'},value:'手改内容'}});ui.outside()
 await ui.switchTo('B','乙');ui.text('乙的秘密');await ui.switchTo('C','甲');ui.text('甲二')
 ui.ctx.api=()=>assert.fail('读取本地草稿不能联网')
 const rows=ui.dock.recoveryDrafts();assert.deepEqual(rows.map(r=>r.text).sort(),['甲一','甲二','手改内容'].sort())
 assert.match(rows.find(r=>r.text==='甲一').title,/库A/);assert.match(rows.find(r=>r.text==='甲二').title,/库C/)
 assert.doesNotMatch(JSON.stringify(rows),/原文|结束|乙的秘密/)
})
test('切库：收录提交时遇到过期，独立入口能读取锁定表单与隐藏页原稿',async()=>{
 const {createSmart}=await import('../prototype7/smart7.mjs'),{createCollect}=await import('../prototype7/collect74.mjs')
 let epoch=0
 const form={},host={querySelector:q=>q==='[data-form]'?form:{}},root={classList:{remove(){}},ownerDocument:{createElement:()=>host,addEventListener(){}},replaceChildren(){}}
 const ctx={esc,icon,epoch:()=>epoch,libraryId:()=>'a',accountId:()=>'u',api:async q=>{
  if(q.action==='settings')return {enabled:true,auto:false}
  epoch++;throw Object.assign(Error('412'),{stale:true})
 }}
 const smart=createSmart(root,ctx,null,createCollect);await smart.reset();await smart.ingest({kind:'text',text:'第一张卡片'})
 host.oninput({target:{name:'compose',value:'未完成\n正文'}})
 const click=c74=>host.onclick({target:{closest:()=>({dataset:{c74}})}})
 await click('images');assert.deepEqual(smart.recoveryDrafts().map(x=>x.text),['第一张卡片','未完成\n正文'])
 await click('texts');await click('collect');assert.equal(epoch,1)
 assert.deepEqual(smart.recoveryDrafts().map(x=>x.text),['第一张卡片','未完成\n正文']);assert.equal(epoch,1)
})
test('切库：附件整理中和未发送时阻止，移除后可切换',async()=>{
 const ui=libraries(),file=new File(['附件'],'demo.txt')
 const adding=ui.root.onchange({target:{type:'file',files:[file]}})
 assert.ok(ui.dock.canSwitchLibrary());await adding
 assert.match(ui.dock.canSwitchLibrary(),/附件/);await ui.click('detachFile');assert.equal(ui.dock.canSwitchLibrary(),'')
})
test('切库：收录页隐藏的文字和图片草稿也受保护，清空后放行',async()=>{
 const {createSmart}=await import('../prototype7/smart7.mjs'),{createCollect}=await import('../prototype7/collect74.mjs')
 const host={querySelector:()=>({})},root={classList:{remove(){}},ownerDocument:{createElement:()=>host,addEventListener(){}},replaceChildren(){}}
 const ctx={esc,icon,epoch:()=>0,libraryId:()=>'a',accountId:()=>'u',api:async()=>({enabled:true}),confirm:async()=>true}
 const smart=createSmart(root,ctx,null,(node,c,h)=>createCollect(node,c,{...h,compressImage:async()=>'preview'}))
 const click=c74=>host.onclick({target:{closest:()=>({dataset:{c74}})}})
 await smart.reset();assert.equal(smart.canSwitchLibrary(),'')
 host.oninput({target:{name:'compose',value:'输入中'}});await click('images');assert.match(smart.canSwitchLibrary(),/草稿/)
 await smart.ingest({kind:'image',file:{type:'image/png'}});await click('texts');await click('clear');assert.match(smart.canSwitchLibrary(),/图片/)
 await click('images');await click('clear');assert.equal(smart.canSwitchLibrary(),'');await smart.switchLibrary()
})
test('切库：已提交图片可后台完成，返回时恢复结果；手改未收录则阻止切出',async t=>{
 const {createSmart}=await import('../prototype7/smart7.mjs'),{createCollect}=await import('../prototype7/collect74.mjs'),{createPics}=await import('../prototype7/pics74.mjs')
 let library='a',epoch=0,host,pics,job
 const children=[],list={children,querySelector:()=>children[0],append(n){children.push(n)}}
 const root={classList:{remove(){}},ownerDocument:{addEventListener(){},createElement(){
  children.length=0
  pics={ownerDocument:{createElement:()=>({dataset:{}})},querySelector:q=>q==='.p74list'?list:q==='[name=p74All]'?null:{}}
  return host={querySelector:q=>q==='[data-pics]'?pics:{}}
 }},replaceChildren(){}}
 const calls=[],ctx={esc,icon,epoch:()=>epoch,libraryId:()=>library,accountId:()=>'u',api:async q=>{
  calls.push([library,q.action]);if(q.action==='settings')return {enabled:true,imageAuto:false}
  if(q.action==='reverse')return job={id:'one',index:0,group:q.group,state:'running'}
  if(q.action==='get')return {...job,state:'done',text:'后台结果'}
 }}
 const smart=createSmart(root,ctx,null,(node,c,h)=>createCollect(node,c,{...h,compressImage:async()=>'preview',highQuality:async()=>'demo'}),createPics)
 t.after(()=>smart.reset());await smart.reset();await smart.ingest({kind:'image',file:{type:'image/png'}})
 await host.onclick({target:{closest:()=>({dataset:{c74:'infer'}})}});await new Promise(r=>setImmediate(r))
 assert.equal(smart.canSwitchLibrary(),'');library='b';epoch++;await smart.switchLibrary();assert.equal(children.length,0)
 library='a';epoch++;await smart.switchLibrary();await new Promise(r=>setImmediate(r))
 assert.match(children[0].innerHTML,/后台结果/);assert.equal(pics.hidden,false)
 assert.deepEqual(calls.filter(([,a])=>a!=='settings'),[['a','reverse'],['a','get']])
  pics.oninput({target:{name:'p74Text',value:'尚未收录的修改',dataset:{key:'0'}}});assert.match(smart.canSwitchLibrary(),/修改/)
 epoch++;assert.deepEqual(smart.recoveryDrafts().map(r=>r.text),['尚未收录的修改'])
})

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

test('专用分析授权展示材料及费用，绑定本次请求，不走词库批准',async t=>{
 const ui=mount(),analysis={id:'once',model:'demo/text',text:'文本<样例>'}
 t.after(()=>ui.dock.reset())
 ui.ctx.api=async req=>{
  ui.requests.push(req)
  return {enabled:true,sessions:[],session:{id:'s',messages:[],running:true,analysis:req.action==='list'?analysis:undefined}}
 }
 await ui.click('open');assert.match(ui.root.innerHTML,/额外费用/);assert.match(ui.root.innerHTML,/文本&lt;样例&gt;/)
 assert.match(ui.root.innerHTML,/demo\/text/)
 await ui.click('allowAnalysis','stale');assert.equal(ui.requests.length,1)
 await ui.click('allowAnalysis','once')
 assert.deepEqual(ui.requests.at(-1),{op:'chat',action:'decideAnalysis',sessionId:'s',requestId:'once',accepted:true})
})

test('进度仅同库同账号当前会话可见，取消后迟到事件不生效且不写历史',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'swc-spaces-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const store=openStorage(dir),a=crypto.randomUUID(),b=crypto.randomUUID(),gate=Promise.withResolvers(),ready=Promise.withResolvers()
 const chat=createPiChat({models:['mock'],provider:'offline',open:async()=>({model:{}}),buildTools:()=>[],run:async({onProgress})=>{ready.resolve(onProgress);await gate.promise;return {text:'已完成',leaf:'a',entries:[{id:'a',parentId:null}]}}})
 const call=(action,sessionId,user=a)=>chat.dispatch(store,user,{pick:()=>[]},{action,sessionId,notice:'["offline","mock",4,"term-role"]',text:'测试'})
 const old=call('new').session.id,id=call('send').session.id,update=await ready.promise
 try{
  update({kind:'search',state:'active',args:'不应透传'})
  assert.deepEqual(call('list',id).session.progress,{kind:'search',state:'active'})
  const progress=(sessionId,user=a,origin=store,library)=>chat.dispatch(origin,user,{}, {action:'progress',sessionId},{library})
  const read=t.mock.method(store,'read')
  assert.deepEqual(progress(id),{sessionId:id,running:true,progress:{kind:'search',state:'active'}})
  for(const result of [progress(old),progress(id,b),progress(id,a,{}),progress(id,a,store,'other')]){
   assert.equal(result.running,false);assert.ok(!result.progress&&!result.analysis)
  }
  assert.equal(read.mock.callCount(),0);read.mock.restore()
  assert.equal(call('list',id).canPollProgress,true)
  assert.ok(!call('list',old).session.progress);assert.throws(()=>call('list',id,b))
  assert.ok(!JSON.stringify(store.read('members/'+a+'/data/pi711.json')).includes('progress'))
  t.mock.timers.enable({apis:['Date'],now:Date.now()});update({kind:'search',state:'done'})
  assert.equal(call('list',id).session.progress.state,'done');t.mock.timers.tick(4500);assert.ok(!call('list',id).session.progress)
  call('stop',id);update({kind:'search',state:'done'});assert.ok(!call('list',id).session.progress)
  assert.deepEqual(progress(id),{sessionId:id,running:false})
 }finally{gate.resolve();await new Promise(r=>setImmediate(r));chat.close()}
})

test('轻量轮询同步授权，异常回退，终态只读一次会话并保留未发追加',async t=>{
 t.mock.timers.enable({apis:['setTimeout','setInterval']})
 const ui=mount(),actions=[];t.after(()=>ui.dock.reset())
 const tick=async()=>{t.mock.timers.tick(1500);await new Promise(r=>setImmediate(r))}
 ui.ctx.api=async req=>{
  actions.push(req.action)
  if(req.action==='progress'){
   assert.equal(req.sessionId,'s')
   if(actions.length===3)throw Error('临时异常')
   return {sessionId:'s',running:actions.length===2,analysis:{id:'once',model:'demo',text:'额外分析'}}
  }
  return {session:{id:'s',running:actions.length<5,messages:[reply]},sessions:[],privacy:{native:true},enabled:true,canPollProgress:true}
 }
 await ui.click('open');ui.text('别丢追加');await tick()
 assert.deepEqual(actions,['list','progress']);assert.match(ui.root.innerHTML,/额外分析/);assert.match(ui.root.innerHTML,/别丢追加/);assert.match(ui.root.innerHTML,/data-chat="stop"/)
 await tick();assert.deepEqual(actions,['list','progress','progress','list']);assert.doesNotMatch(ui.root.innerHTML,/额外分析/)
 await tick();await tick();assert.deepEqual(actions.slice(4),['progress','list']);assert.match(ui.root.innerHTML,/别丢追加/);assert.doesNotMatch(ui.root.innerHTML,/data-chat="stop"/)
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
 assert.match(ui.root.innerHTML,/素材图片和创作偏好/)
 await ui.click('dismissNotice');await first;assert.match(ui.root.innerHTML,/一段文字/)
 const second=ui.click('send');await ui.click('confirmNotice');await second
 assert.deepEqual(calls,['list','send']);const deletion=ui.click('deleteSession');assert.match(ui.root.innerHTML,/确认删除/)
 ui.outside();await deletion;assert.deepEqual(calls,['list','send'])
 assert.match(await ui.dock.privacyInfo(),/素材图片和创作偏好/)
})
test('小库修改小词正文时提醒核对未变的画面作用，单改作用展示前后差异',async()=>{
 const before={title:'轮廓光',text:'rim light',visualRole:'勾勒轮廓'}
 const proposal={action:'edit',kind:'term',...before,before}
 const ui=mount([{...reply,proposal:{action:'batch',items:[{...proposal,text:'soft rim light'},{...proposal,visualRole:'勾勒柔和轮廓'}]}}]);await ui.click('open')
 assert.match(ui.root.innerHTML,/请核对画面作用/);assert.match(ui.root.innerHTML,/画面作用 · 修改前：勾勒轮廓[\s\S]*修改后：勾勒柔和轮廓/)
})
test('旧版单项提案原文转义显示，收起不授权，点击确认直达写库且双击不重复提交',async()=>{
 const ui=mount([{...reply,proposal:{action:'save',kind:'prompt',title:'标题',text:'<原文>'}}]);ui.ctx.confirm=assert.fail
 await ui.click('open');assert.match(ui.root.innerHTML,/确认保存/);assert.doesNotMatch(ui.root.innerHTML,/<原文>/)
 assert.match(ui.root.innerHTML,/&lt;原文&gt;/);ui.outside();assert.equal(ui.requests.length,1)
 await ui.click();const approval=ui.click('approve');assert.doesNotMatch(ui.root.innerHTML,/confirmNotice/)
 await ui.click('approve');await approval
 assert.equal(ui.requests.filter(r=>r.action==='approve').length,1)
})
test('所选变更直接确认一次，含图片前后、偏好、收藏、删除与投稿范围；仅提交所选下标',async()=>{
 const old='data:image/jpeg;base64,YQ==',image='data:image/jpeg;base64,Yg=='
 const items=[{action:'edit',kind:'plan',title:'硬光',media:image,before:{title:'硬光',media:old}},
  {action:'edit',kind:'prompt',title:'提示词甲',media:null,before:{title:'提示词甲',media:old}},
  {action:'preference',title:'我的创作偏好',text:'新版',before:{text:'旧版'}},
  {action:'star',kind:'term',star:false,title:'小词甲',before:{star:true}},
  {action:'delete',kind:'term',title:'小词乙',text:'描述'},
  {action:'share',kind:'plan',title:'方案乙',text:'公开文字'}]
 const ui=mount([{...reply,proposal:{action:'batch',items}}]);await ui.click('open')
 assert.match(ui.root.innerHTML,/确认执行 6 项/);assert.match(ui.root.innerHTML,/<details open>/)
 for(const label of ['更换方案封面','移除提示词配图','旧版','新版','取消收藏','回收站','审核','不支持整批撤销',old,image])assert.ok(ui.root.innerHTML.includes(label),label)
 await ui.root.onchange({target:{name:'proposalItem',dataset:{i:0},checked:false,value:'4'}})
 const pending=ui.click('approve');assert.match(ui.root.innerHTML,/name="proposalItem"[^>]*disabled/)
 assert.doesNotMatch(ui.root.innerHTML,/confirmNotice/);await pending
 assert.deepEqual(ui.requests.at(-1),{op:'chat',action:'approve',sessionId:'s',messageId:'answer',selected:[0,1,2,3,5],previewVersion:3})
})
test('单项封面省去批量控件，可暂缓、查看、确认，成功收起仍有撤销',async()=>{
 const media='data:image/jpeg;base64,YQ=='
 const item={action:'edit',kind:'plan',title:'示例',media,before:{title:'示例',media:null}}
 const m={...reply,proposal:{action:'batch',items:[item]}},ui=mount([m])
 await ui.click('open');assert.match(ui.root.innerHTML,/设置方案封面[\s\S]*示例[\s\S]*确认设置/)
 assert.doesNotMatch(ui.root.innerHTML,/proposalItem|取消整组|共 1 项|修改后|<summary>修改/)
 await ui.click('defer');assert.match(ui.root.innerHTML,/暂未执行/);assert.doesNotMatch(ui.root.innerHTML,/data-chat="approve"/)
 await ui.click('approve');assert.equal(ui.requests.length,1)
 await ui.click('review');assert.match(ui.root.innerHTML,/确认设置/)
 ui.ctx.api=async req=>{ui.requests.push(req);return {session:{id:'s',messages:[{...m,approved:true,approvedBatch:'b',selected:[0]}]},sessions:[],enabled:true}}
 ui.ctx.refresh=async()=>{};await ui.click('approve');assert.deepEqual(ui.requests.at(-1).selected,[0])
 assert.match(ui.root.innerHTML,/已设置方案封面[\s\S]*撤销/);assert.doesNotMatch(ui.root.innerHTML,/ch-comparison/)
 await ui.click('review');assert.match(ui.root.innerHTML,/ch-comparison/);assert.doesNotMatch(ui.root.innerHTML,/data-chat="approve"/)
})
test('批量全选、清空选择、暂缓和恢复均不写库且保留所选项',async()=>{
 const items=['甲','乙'].map(title=>({action:'delete',kind:'plan',title,text:'内容'}))
 const ui=mount([{...reply,proposal:{action:'batch',items}}]);await ui.click('open')
 await ui.click('selectNone');assert.match(ui.root.innerHTML,/已选 0\/2/);await ui.click('approve')
 await ui.click('selectAll');assert.match(ui.root.innerHTML,/已选 2\/2/)
 ui.root.onchange({target:{name:'proposalItem',dataset:{i:0},checked:false,value:'0'}})
 await ui.click('defer');await ui.click('review');assert.match(ui.root.innerHTML,/已选 1\/2/);assert.equal(ui.requests.length,1)
 await ui.click('approve');assert.deepEqual(ui.requests.at(-1).selected,[1])
})
test('过期历史项不可选但不阻断其余变更；不确定的回执禁止撤销',async()=>{
 const item={action:'save',kind:'plan',title:'夜景',text:'内容'}
 const ui=mount([{...reply,proposal:{action:'batch',items:[{...item,stalePreview:true},item]}}]);await ui.click('open')
 assert.match(ui.root.innerHTML,/已选 1\/2/);assert.match(ui.root.innerHTML,/已失效/)
 await ui.click('selectAll');await ui.click('approve');assert.deepEqual(ui.requests.at(-1).selected,[1])
 const done=mount([{...reply,proposal:item,approved:true,approvedBatch:'b',approving:true}]);await done.click('open')
 assert.doesNotMatch(done.root.innerHTML,/data-chat="undoApproved"/);assert.match(done.root.innerHTML,/重新核对/)
})
test('暂缓、空选择与不可信图片提案均不写库',async()=>{
 const item={action:'save',kind:'plan',title:'标题',text:'内容'}
 const mountItem=p=>mount([{...reply,proposal:{action:'batch',items:[p]}}])
  const ui=mount([{...reply,proposal:{action:'batch',items:[item,item]}}]);await ui.click('open')
  await ui.root.onchange({target:{name:'proposalItem',dataset:{i:0},checked:false,value:'1'}})
 await ui.root.onchange({target:{name:'proposalItem',dataset:{i:0},checked:false,value:'0'}})
 await ui.click('approve');await ui.click('defer');assert.deepEqual(ui.requests.map(r=>r.action),['list'])
 const invalid=mountItem({...item,media:'https://example.invalid/img.jpg'});await invalid.click('open')
 assert.doesNotMatch(invalid.root.innerHTML,/example.invalid|data-chat="approve"/);await invalid.click('approve');assert.equal(invalid.requests.length,1)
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
 for(const a of ['copy','like','dislike','retry','fork'])assert.match(html,new RegExp(`data-chat="${a}"[^>]*data-i="1"`))
 assert.match(html,/aria-label="在新对话中分支" title="在新对话中分支"[^>]*><svg/)
 assert.doesNotMatch(html,/手动编辑|从这里继续|更多回复操作|data-chat="(?:edit|branch)"/)
 assert.match(html,/会话操作/)
})
test('快捷对话单击分支只创建一次，保留原草稿并可跳回原回复',async()=>{
 const ui=mount(),source={id:'s',title:'光线<研究>',messages:[{id:'q',role:'user',text:'提问'},reply,{...reply,id:'later',text:'后来回复'}]}
 const fork={id:'child',title:'光线 · 分支',messages:source.messages.slice(0,2),forkedFrom:{sessionId:'s',messageId:'answer',title:source.title}}
 ui.ctx.api=async req=>{
  ui.requests.push(req)
  return {session:req.action==='fork'?fork:source,sessions:[fork,source],privacy:{native:true},enabled:true}
 }
 await ui.click('open');await ui.click('quick');ui.text('原稿');ui.dock.add({id:'asset',title:'待发送的素材'})
 const pending=ui.click('fork','1');await ui.click('fork','1');await pending
 assert.equal(ui.root.dataset.mode,'focus');assert.equal(ui.doc.activeElement,ui.input)
 assert.equal(ui.dock.chatId(),'child');assert.match(ui.root.innerHTML,/分支自：光线&lt;研究&gt;/)
 assert.doesNotMatch(ui.root.innerHTML,/后来回复|原稿|待发送的素材/)
 assert.deepEqual(ui.requests.slice(1),[{op:'chat',action:'fork',sessionId:'s',messageId:'answer'}])
 const get=ui.root.querySelector;let located=false
 ui.root.querySelector=q=>q==='[data-turn-index="1"]'?{scrollIntoView(){located=true}}:get(q)
 ui.text('分支草稿');await ui.click('forkSource')
 assert.deepEqual(ui.requests.at(-1),{op:'chat',action:'list',sessionId:'s'});assert.ok(located)
 assert.match(ui.root.innerHTML,/待发送的素材[\s\S]*原稿/);assert.doesNotMatch(ui.root.innerHTML,/分支草稿|分支自：/)
 await ui.click('fork','0');assert.equal(ui.requests.length,3)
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
 const sent=call('send',{sessionId:session.id,text:'第一条消息',notice:'["offline","mock",4,"term-role"]'})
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
test('已有消息但没有素材，完整展开后离开再聚焦只打开快捷对话',async()=>{
 const ui=mount([reply]);await ui.click('open');ui.text('暂存');ui.input.setSelectionRange(1,1);ui.outside();ui.focus()
 assert.equal(ui.root.dataset.mode,'quick');assert.equal(ui.work.inert,false);assert.match(ui.root.innerHTML,/一条演练回复/)
 assert.equal(ui.input.selectionStart,1);assert.equal(ui.requests.length,1)
 await ui.root.onkeydown({key:'Escape',target:ui.input,preventDefault(){}});assert.equal(ui.root.dataset.mode,'mini')
 ui.focus();assert.equal(ui.root.dataset.mode,'quick');await ui.click('open');assert.equal(ui.root.dataset.mode,'focus')
})
test('首次聚焦只读加载最近会话，保留加载期间的输入，不创建或发送',async()=>{
 const ui=mount([reply]);ui.input.focus();const loading=ui.focus();ui.text('等候时输入');ui.input.setSelectionRange(3,3);await loading
 assert.equal(ui.root.dataset.mode,'quick');assert.match(ui.root.innerHTML,/等候时输入/);assert.equal(ui.input.selectionStart,3)
 assert.deepEqual(ui.requests,[{op:'chat',action:'list'}]);ui.outside();ui.focus();assert.equal(ui.requests.length,1)
 const empty=mount();empty.input.focus();await empty.focus();await empty.click();assert.equal(empty.root.dataset.mode,'mini')
})
test('首次聚焦已有引用时立即显示素材，随后补上最近对话；Esc 后再次聚焦保留选区',async()=>{
 const ui=mount([reply]);ui.dock.add({id:'a',title:'硬光'});ui.input.focus();const loading=ui.focus()
 assert.equal(ui.root.dataset.mode,'quick');await loading;assert.match(ui.root.innerHTML,/一条演练回复/)
 ui.text('继续完善');ui.input.setSelectionRange(1,3);await ui.click('min');ui.input.setSelectionRange(0,0);ui.focus()
 assert.equal(ui.root.dataset.mode,'quick');assert.deepEqual([ui.input.selectionStart,ui.input.selectionEnd],[1,3])
 assert.ok(ui.dock.has('a'));assert.deepEqual(ui.requests.map(x=>x.action),['list'])
})
test('首次点击素材数量加载对话，运行中的旧任务不会接管普通草稿',async t=>{
 const ui=mount();t.after(()=>ui.dock.reset());ui.dock.add({id:'a',title:'柔光'});ui.text('留给下一轮')
 ui.ctx.api=async req=>{ui.requests.push(req);return {session:{id:'s',running:true,messages:[reply]},sessions:[],enabled:true,privacy:{native:true}}}
 await ui.click('draft');assert.equal(ui.root.dataset.mode,'quick');assert.match(ui.root.innerHTML,/一条演练回复/)
 assert.match(ui.root.innerHTML,/柔光/);assert.match(ui.root.innerHTML,/留给下一轮/);assert.doesNotMatch(ui.root.innerHTML,/data-chat="steer"/)
 assert.deepEqual(ui.requests.map(x=>x.action),['list'])
})
test('首次读取期间中文输入等待选字结束，按 Esc 后迟到结果不展开',async()=>{
 for(const esc of [true,false]){
  const ui=mount([reply]);ui.input.focus();const loading=ui.focus()
  if(esc)ui.root.onkeydown({key:'Escape',target:ui.input,preventDefault(){}})
  else ui.composition('compositionstart')
  await loading;assert.equal(ui.root.dataset.mode,'mini')
  if(!esc){ui.text('中文');ui.composition('compositionend');await Promise.resolve();assert.equal(ui.root.dataset.mode,'quick');assert.match(ui.root.innerHTML,/中文/)}
 }
})
test('加载中离开或重置不抢焦点，迟到结果不覆盖新状态',async()=>{
 for(const reset of [false,true]){
  const ui=mount(),gate=Promise.withResolvers();ui.ctx.api=()=>gate.promise;ui.input.focus();const loading=ui.focus()
  if(reset)ui.dock.reset();else{ui.doc.activeElement=ui.work;ui.outside()}
  gate.resolve({session:{id:'old',messages:[reply]},sessions:[],enabled:true});await loading
  assert.equal(ui.root.dataset.mode,'mini');assert.doesNotMatch(ui.root.innerHTML,/一条演练回复/)
 }
})
test('聚焦有素材时立即快捷展开，继续选词后保留草稿和选区，不重复加载会话',async()=>{
 const ui=mount(),{focus}=ui
 ui.input.focus();ui.text('未发送');await focus();assert.equal(ui.root.dataset.mode,'mini')
 ui.dock.add({id:'a',title:'硬光'});ui.input.setSelectionRange(1,2);focus()
 assert.equal(ui.root.dataset.mode,'quick');assert.equal(ui.work.inert,false)
 assert.match(ui.root.innerHTML,/硬光/);assert.equal(ui.doc.activeElement,ui.input)
 ui.outside();assert.equal(ui.root.dataset.mode,'mini');assert.ok(ui.dock.has('a'))
 ui.dock.add({id:'b',title:'颗粒'});ui.input.setSelectionRange(0,0);focus()
 assert.equal(ui.root.dataset.mode,'quick');assert.match(ui.root.innerHTML,/硬光.*颗粒.*未发送/s)
 assert.deepEqual([ui.input.selectionStart,ui.input.selectionEnd],[1,2])
 await ui.click('remove');assert.equal(ui.root.dataset.mode,'quick');assert.ok(ui.dock.has('b'))
 ui.outside();await ui.click('draft');assert.equal(ui.root.dataset.mode,'quick');assert.deepEqual(ui.requests,[{op:'chat',action:'list'}])
 await ui.click('open');assert.equal(ui.root.dataset.mode,'focus');assert.equal(ui.work.inert,true)
})
test('无消息时显式展开和收起仍切换完整与迷你，选材草稿不算聊天记录',async()=>{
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
 await ui.click();assert.equal(ui.root.dataset.mode,'quick');assert.equal(ui.work.inert,false)
 await ui.click('open');assert.equal(ui.root.dataset.mode,'focus');assert.ok(ui.work.inert)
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
