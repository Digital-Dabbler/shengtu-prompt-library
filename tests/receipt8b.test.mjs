import test from 'node:test'
import assert from 'node:assert/strict'
import {createCollect} from '../prototype7/collect74.mjs'
import {mountChat} from '../prototype7/chat78.mjs'
import {materials} from '../server/spaces/material78.mjs'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {connect} from '../server/spaces/service.mjs'
import {openStorage} from '../server/spaces/storage.mjs'
import {buildTools} from '../server/pi-sdk/tools.mjs'

async function chatCard(extra){
 const input={focus(){},setSelectionRange(){}},requests=[]
 const root={dataset:{},querySelector:q=>q==='textarea[name=text]'?input:null}
 const session={id:'s',messages:[{role:'assistant',id:'m',text:'全部已入库',...extra}]}
 const ctx={epoch:()=>0,icon:()=>'',esc:s=>String(s).replaceAll('<','&lt;').replaceAll('"','&quot;'),changed(){},
  api:async request=>{requests.push(request);return {session:structuredClone(session),sessions:[],enabled:false}}}
 const dock=mountChat(root,ctx)
 const click=(chat,i='0')=>root.onclick({target:{closest:()=>({dataset:{chat,i}})}})
 await click('open')
 return {click,requests,root,input,session,dock,ctx}
}
test('小库回执：失败原因在折叠的模型原文前，部分成功和已处理只看服务端状态',async()=>{
 const {root,session,click}=await chatCard({operation:{prepared:0,failed:2,reason:'<分类失效>'}})
 assert.match(root.innerHTML,/准备失败[^<]*2 项[\s\S]*&lt;分类失效>[\s\S]*<details><summary>模型原文[^<]*<\/summary>[\s\S]*全部已入库/)
 const m=session.messages[0]
 m.operation.prepared=1;m.proposal={action:'save',kind:'term',title:'光',text:'晨光'}
 await click('refreshChat');assert.match(root.innerHTML,/待确认 1 项.*失败 2 项/);assert.match(root.innerHTML,/&lt;分类失效>/)
 m.approved=true;await click('refreshChat');assert.match(root.innerHTML,/已处理.*失败 2 项/);assert.doesNotMatch(root.innerHTML,/待确认|data-chat="approve"/)
})
test('普通提案仅一处状态，暂缓不再提示待确认，部分失败和不确定仍可核对',async()=>{
 const {root,session,click}=await chatCard({proposal:{action:'batch',items:[{action:'save',kind:'term',title:'晨光',text:'morning'}]},operation:{prepared:1,failed:0}})
 assert.doesNotMatch(root.innerHTML,/ch-operation/);assert.match(root.innerHTML,/待确认 1 项/)
 await click('defer');assert.match(root.innerHTML,/暂未执行/);assert.doesNotMatch(root.innerHTML,/待确认/)
 const m=session.messages[0];m.operation.failed=1;m.operation.reason='格式异常'
 await click('refreshChat');assert.match(root.innerHTML,/失败 1 项[\s\S]*格式异常/);assert.doesNotMatch(root.innerHTML,/待确认/)
 await click('review');assert.match(root.innerHTML,/待确认 1 项/)
 m.approving=true;await click('refreshChat');assert.match(root.innerHTML,/状态不确定/);assert.match(root.innerHTML,/重新核对/)
 m.approving=false;m.approved=true;m.operation={prepared:1,failed:0};await click('refreshChat');assert.doesNotMatch(root.innerHTML,/ch-operation|待确认/)
})
test('批准异常仅自动复查一次，按服务器结果恢复真实状态，不重复批准',async()=>{
 const {root,session,click,ctx}=await chatCard({proposal:{action:'batch',items:[{action:'save',kind:'term',title:'晨光',text:'morning'}]},operation:{prepared:1,failed:0}})
 const calls=[];ctx.api=async req=>{calls.push(req.action);if(req.action==='approve')throw Error('连接异常');return {session,sessions:[session]}}
 await click('approve');assert.deepEqual(calls,['approve','list']);assert.doesNotMatch(root.innerHTML,/状态不确定/);assert.match(root.innerHTML,/待确认 1/)
})
test('新版部分提案声明完整预览能力，已完成分析不冒充中断',async()=>{
 const {click,requests}=await chatCard({operation:{prepared:1,failed:1},proposal:{action:'batch',items:[{action:'save',kind:'term',title:'边光',text:'rim light'}]}})
 await click('approve');assert.equal(requests.at(-1).previewVersion,4)
 const {root}=await chatCard({recovered:true,analysisComplete:true,text:'分析正文'})
 assert.match(root.innerHTML,/专用分析结果/);assert.doesNotMatch(root.innerHTML,/中断前|data-chat="retry"/)
})
test('小库回执：恢复结果保留正文、可引用不发送、不可创建分支',async()=>{
 const {root,input,click,requests}=await chatCard({recovered:true,text:'```text\n分析正文\n```'})
 assert.match(root.innerHTML,/已保留中断前的成果[\s\S]*分析正文/);assert.doesNotMatch(root.innerHTML,/data-chat="fork"/)
 assert.match(root.innerHTML,/data-chat="retry"/)
 root.oninput({target:{name:'text',value:'原草稿'}})
 await click('quoteRecovered');await click('fork')
 assert.equal(input.value,'原草稿\n分析正文');assert.equal(requests.length,1)
})
const candidate={title:'晨光',text:'柔和晨光',browseCategory:'光线',visualRole:'照亮前景',quote:'<只读原句>'}
const terms=()=>({revision:'v1',items:[candidate,{...candidate,title:'雨雾',text:'雾',browseCategory:'环境',issue:'作用不完整'}]})
test('跨页编辑冲突需显式选择，不用旧编辑覆盖远端新版本',async()=>{
 const {root,click,requests,session}=await chatCard({termDraft:terms()})
 termInput(root,0,'text','本页修改');session.messages[0].termDraft={revision:'v2',items:[{...candidate,text:'另一页修改'}]}
 await click('refreshChat');await click('collectTerms');assert.equal(requests.length,2)
 assert.match(root.innerHTML,/本页修改/);assert.match(root.innerHTML,/另一页修改/);assert.match(root.innerHTML,/版本冲突/)
})
function termInput(root,index,field,value){
 root.oninput({target:{name:'termField',dataset:{i:'0',index:String(index),field},value,checked:value}})
}
test('小词候选：按分类分组，引用仅选中正文，手改经重绘后直收不携带原句、不调用模型',async()=>{
 const {root,click,input,requests,session}=await chatCard({termDraft:terms()})
 assert.match(root.innerHTML,/光线[\s\S]*环境[\s\S]*作用不完整/);assert.match(root.innerHTML,/已选 1\/2/)
 assert.match(root.innerHTML,/&lt;只读原句>/);assert.doesNotMatch(root.innerHTML,/data-field="quote"/)
 termInput(root,0,'checked',false);termInput(root,0,'title','保留手改')
 termInput(root,1,'checked',true);termInput(root,1,'text','薄雾');termInput(root,1,'visualRole','弱化远景')
 await click('refreshChat');await click('quoteTerms');assert.equal(input.value,'薄雾')
 const original=session.messages[0].termDraft
 original.revision='v2';original.items[1].issue='需要修改分类'
 await click('collectTerms')
 assert.deepEqual(requests.at(-1),{op:'chat',action:'collectTerms',previewVersion:5,sessionId:'s',messageId:'m',revision:'v1',items:[{index:1,title:'雨雾',text:'薄雾',browseCategory:'环境',visualRole:'弱化远景'}]})
 assert.match(root.innerHTML,/保留手改/);assert.match(root.innerHTML,/需要修改分类/);assert.match(root.innerHTML,/薄雾/)
 termInput(root,1,'browseCategory','天气');termInput(root,1,'checked',true)
 original.proposalId='p';original.revision='v3';await click('collectTerms');assert.equal(requests.at(-1).revision,'v2')
 assert.equal(requests.at(-1).items[0].browseCategory,'天气');await click('collectTerms');assert.equal(requests.length,4)
 original.proposalId=null;original.revision='v4';original.items[1].issue='已收录，请勿重复提交'
 await click('refreshChat');assert.match(root.innerHTML,/已选 0\/2/);assert.match(root.innerHTML,/保留手改/)
 await click('collectTerms');assert.equal(requests.length,5)
})
test('名称行折叠详情和模型正文，全选不含重复项，全不选不写入',async()=>{
 const termDraft=terms();termDraft.items.push({...candidate,duplicate:true,issue:'重复警告'})
 const {root,click,requests}=await chatCard({termDraft})
 assert.match(root.innerHTML,/<summary>模型原文/);assert.match(root.innerHTML,/<b>晨光<\/b><\/summary>/)
 assert.match(root.innerHTML,/仅新增至个人库，重复跳过/);assert.match(root.innerHTML,/收录 1 个小词/)
 assert.doesNotMatch(root.innerHTML,/准备入库|重复警告/);assert.match(root.innerHTML,/重复 1/)
 await click('termsNone');await click('collectTerms');assert.equal(requests.length,1)
 await click('termsAll');await click('collectTerms');assert.deepEqual(requests.at(-1).items.map(x=>x.index),[0,1])
})
test('整卡重复自动结束，不制造待办，其他无效项保留原因',async()=>{
 const {root,click,requests,session}=await chatCard({termDraft:{items:[{...candidate,duplicate:true}],revision:'a'}})
 assert.match(root.innerHTML,/已有 1 个相同小词/);assert.doesNotMatch(root.innerHTML,/data-chat="collectTerms"/);await click('collectTerms');assert.equal(requests.length,1)
 session.messages[0].termDraft={...terms(),notice:'<修正后重试>'};await click('refreshChat');assert.match(root.innerHTML,/&lt;修正后重试>/)
})
test('已有小词提案终态只显示一条回执和一个撤销，不再显示编辑、橙色提示或重试',async()=>{
 const termDraft={items:[{...candidate,savedBy:'m',issue:'已收录，请勿重复提交'}],finished:{added:1,mergedIds:['m'],receiptIds:[]}}
 const {root}=await chatCard({termDraft,approved:true,approvedBatch:'b',operation:{prepared:1,failed:0},proposal:{action:'batch',items:[{...candidate,kind:'term',action:'save'}]}})
 assert.equal(root.innerHTML.match(/class="ch-receipt"/g)?.length,1);assert.equal(root.innerHTML.match(/data-chat="undoApproved"/g)?.length,1);assert.doesNotMatch(root.innerHTML,/请勿重复提交|已处理|termField|data-chat="retry"/)
})
test('直收只展示一次合计，查看历史不重开编辑，反馈和撤销都指向实际回执',async()=>{
 const {root,click,ctx,session,requests}=await chatCard({termDraft:terms()})
 let undo;ctx.refresh=async()=>{};ctx.approvalFeedback={show(_,data,fn){assert.equal(data.batch,'batch');undo=fn},reset(){}}
 const source=session.messages[0];source.termDraft.items[1].issue='';source.termDraft.items[0]={...candidate,savedBy:'r'}
 source.termDraft.finished={added:1,skipped:1,duplicates:0,remaining:0,receiptId:'r'}
 const receipt={role:'assistant',id:'r',text:'另一个回执',directTerms:true,localReceipt:true,approved:true,approvedBatch:'batch',proposal:{action:'batch',items:[{...candidate,kind:'term',action:'save'}]}}
 session.messages.push(receipt)
 const api=ctx.api;ctx.api=async req=>({...await api(req),approvedBatch:'batch'})
 await click('collectTerms');assert.match(root.innerHTML,/已收录 1 个小词.*未选 1/)
 assert.equal(root.innerHTML.match(/data-chat="undoApproved"/g)?.length,1)
 assert.doesNotMatch(root.innerHTML,/另一个回执|data-chat="retry"|name="termField"|data-chat="collectTerms"/)
 assert.match(root.innerHTML,/查看/);assert.match(root.innerHTML,/雨雾/)
 await click('collectTerms');assert.equal(requests.length,2)
 receipt.undone=true;await undo();assert.equal(requests.at(-1).messageId,'r');assert.equal(requests.at(-1).action,'undoApproved')
 assert.match(root.innerHTML,/已撤销/);assert.doesNotMatch(root.innerHTML,/data-chat="undoApproved"/)
})
test('分次直收仅去重本地直收回执，旧提案仍可查看撤销',async()=>{
 const termDraft=terms();termDraft.finished={added:2,skipped:0,remaining:0,duplicates:0,receiptIds:['a','b','old'],receiptId:'b'}
 const {root,session,click}=await chatCard({termDraft})
 for(const id of ['a','b','old'])session.messages.push({id,role:'assistant',text:'回执',approved:true,approvedBatch:id,localReceipt:true,directTerms:id!=='old',proposal:{action:'batch',items:[{...candidate,kind:'term',action:'save'}]}})
 await click('refreshChat');assert.equal(root.innerHTML.match(/data-chat="undoApproved"/g)?.length,3)
 assert.equal(root.innerHTML.match(/class="dk-turn"/g)?.length,2);assert.match(root.innerHTML,/已收录 2 个小词/)
 session.messages[1].approving=true;await click('refreshChat');assert.match(root.innerHTML,/重新核对/)
 assert.equal(root.innerHTML.match(/class="dk-turn"/g)?.length,3)
})
test('直收异常只核对一次，不重发写请求；未核实前不可继续收录',async()=>{
 const {root,click,ctx}=await chatCard({termDraft:terms()});const calls=[]
 ctx.api=async req=>{calls.push(req.action);throw Error('连接中断')}
 await click('collectTerms');await click('collectTerms');assert.deepEqual(calls,['collectTerms','list'])
 assert.match(root.innerHTML,/状态不确定/);assert.doesNotMatch(root.innerHTML,/data-chat="collectTerms"/)
})
test('终态只允许展开并提交问题项，未选、已保存与重复项只读',async()=>{
 const termDraft=terms();termDraft.items.push({...candidate,issue:'已保存',savedBy:'r'},{...candidate,duplicate:true,issue:'重复警告'},{...candidate,completed:true,issue:'撤销后失效'})
 termDraft.finished={added:1,skipped:1,duplicates:1,remaining:1}
 const {root,click,requests}=await chatCard({termDraft})
 assert.match(root.innerHTML,/<details><summary>处理 1 个问题项/);assert.doesNotMatch(root.innerHTML,/重复警告|data-chat="retry"/)
 termInput(root,0,'checked',true);termInput(root,4,'checked',true);termInput(root,1,'checked',true);await click('collectTerms')
 assert.deepEqual(requests.at(-1).items.map(x=>x.index),[1])
})
test('小词候选：同名消息的分支不继承手改，返回原会话保留；重置清空',async()=>{
 const {root,click,session,dock,ctx}=await chatCard({termDraft:terms()})
 termInput(root,0,'text','本分支手改');session.id='other';await click('fork');assert.doesNotMatch(root.innerHTML,/本分支手改/)
 session.id='s';await dock.resumeChat('s');assert.match(root.innerHTML,/本分支手改/)
 ctx.chatAccount='other';await click('refreshChat');assert.doesNotMatch(root.innerHTML,/本分支手改/)
 ctx.chatAccount=undefined
 dock.reset();await click('open');assert.doesNotMatch(root.innerHTML,/本分支手改/)
})
test('小词候选：同条或后续确认卡可取消提案并保留手改，暂缓不等同取消',async()=>{
 for(const same of [true,false]){
  const {root,session,requests,click}=await chatCard({termDraft:terms()})
  const i=same?'0':'1',source=session.messages[0],message=same?source:{role:'assistant',text:'准备',id:'p'}
  if(!same)session.messages.push(message)
  message.operation={prepared:1,failed:0};message.proposal={action:'batch',items:[{action:'save',kind:'term',...candidate}]}
   termInput(root,0,'text','修改后的晨光');source.termDraft.proposalId=message.id
  await click('refreshChat');assert.match(root.innerHTML,/data-chat="reject"/)
   assert.doesNotMatch(root.innerHTML,/name="termField"|data-chat="collectTerms"/)
   await click('defer',i);await click('reject',i);assert.equal(requests.length,2)
  await click('review',i);message.rejected=true;delete source.termDraft.proposalId
  await click('reject',i);assert.deepEqual(requests.at(-1),{op:'chat',action:'reject',sessionId:'s',messageId:message.id})
  assert.match(root.innerHTML,/已取消/);assert.match(root.innerHTML,/修改后的晨光/);assert.match(root.innerHTML,/data-chat="collectTerms"/)
  await click('reject',i);assert.equal(requests.length,3)
 }
})

function proposals(t){
 const dir=mkdtempSync(join(tmpdir(),'swc-spaces-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
 const run=connect(openStorage(dir),crypto.randomUUID(),crypto.randomUUID(),'person',undefined,{integrated:true})
 const {items:[plan]}=run({op:'save',items:[{kind:'plan',title:'示例',text:'逆光'}]})
 return {run,m:materials(run),target:{kind:'plan',id:plan.id,version:plan.version}}
}
test('本人小词画面作用支持检索、预览、单独修改与历史恢复，不向共享预览或普通查询泄漏引文',t=>{
 const {m}=proposals(t)
 const visualRole='柔化照明的明暗过渡',quote='样例原句仅供本人核对'
 const item=m.prepareItem({action:'save',kind:'term',title:'柔和光线',text:'柔光',quote,browseCategory:'光线',visualRole})
 const {items:[{id}]}=m.approveItems([item])
 const [row]=m.pick([id])
 assert.equal(row.origin,'小库新增');assert.equal(row.visualRole,visualRole);assert.equal(m.search('柔化照明')[0].id,id)
 assert.equal(m.query({mode:'search',q:'明暗过渡'}).items[0].id,id)
 assert.ok(!JSON.stringify(row).includes(quote));assert.deepEqual(m.search(quote),[])
 const target={kind:'term',id,version:row.version}
 const share=m.prepareItem({...target,action:'share'})
 assert.equal(share.visualRole,undefined);assert.ok(!JSON.stringify(share).includes(quote))
 const edit=m.prepareItem({...target,action:'edit',visualRole:'压低高光与阴影的反差'})
 const rename=m.prepareItem({...target,action:'edit',title:'柔光照明'})
 const legacy=structuredClone(rename);delete legacy.visualRole;delete legacy.before.visualRole
 assert.deepEqual(m.previewLegacy(legacy),rename)
 assert.throws(()=>m.previewLegacy({...legacy,before:{...legacy.before,text:'不符'}}))
 assert.equal(edit.before.visualRole,visualRole);assert.equal(edit.text,row.text);assert.equal(edit.browseCategory,row.browseCategory)
 assert.equal(edit.visualRole,'压低高光与阴影的反差');assert.equal(m.pick([id])[0].visualRole,visualRole)
 assert.throws(()=>m.prepareItem({...target,action:'edit',visualRole:'长'.repeat(501)}))
 const {batch}=m.approveItems([edit]);assert.throws(()=>m.approveItems([edit]))
 const [updated]=m.pick([id]);assert.equal(updated.visualRole,edit.visualRole)
 const old=m.query({mode:'versions',id,q:'柔化照明'}).items[0]
 assert.equal(old.visualRole,visualRole);assert.ok(!JSON.stringify(old).includes(quote))
 const restore=m.prepareItem({...target,action:'restoreVersion',version:updated.version,batch})
 assert.equal(restore.before.visualRole,edit.visualRole);assert.equal(restore.visualRole,visualRole)
 m.approveItems([restore]);assert.equal(m.pick([id])[0].visualRole,visualRole)
})
test('助手缺项检查只查本人小词，按缺项分页并汇总，不将来源算作缺项',async()=>{
 const term={kind:'term',scope:'mine',title:'光线示例',text:'柔光',browseCategory:'光线',visualRole:'柔化反差',termQuote:'不应进入普通查询'}
 const items=[term,{...term,id:'b',visualRole:' '},{...term,id:'c',title:'',text:'',browseCategory:'失效的分类'},{...term,id:'d',scope:'public',text:''},{...term,kind:'plan',text:''}]
 const m=materials(()=>({items})),options={mode:'termGaps',limit:1}
 const tool=buildTools({query:m.query}).find(t=>t.name==='library_query')
 assert.ok(tool.parameters.properties.mode.enum.includes('termGaps'))
 const first=JSON.parse((await tool.execute('id',options)).content[0].text)
 assert.equal(first.checked,3);assert.equal(first.total,2);assert.equal(first.hasMore,true)
 assert.deepEqual(first.byField,{title:1,text:1,browseCategory:1,visualRole:1});assert.deepEqual(first.items[0].missing,['visualRole'])
 assert.ok(!JSON.stringify(first).includes(term.termQuote))
 const next=m.query({...options,page:2});assert.deepEqual(next.items[0].missing,['title','text','browseCategory']);assert.equal(next.hasMore,false)
 assert.throws(()=>m.query({...options,scope:'public'}));assert.throws(()=>m.query({...options,kind:'plan'}))
 assert.equal(m.query({mode:'list',scope:'public'}).items[0].visualRole,undefined)
})
test('生成收藏、偏好预览不写库，手动改动后拒绝旧预览',t=>{
 const {run,m,target}=proposals(t)
  const star=m.prepareItem({action:'star',...target,star:true})
 assert.equal(star.originScope,'mine');assert.equal(star.summary,'逆光')
 assert.equal(star.before.star,false);assert.equal(m.pick([target.id])[0].star,false)
 run({op:'mark',id:target.id,star:true});assert.equal(m.query({mode:'list'}).items[0].star,true)
 assert.throws(()=>m.approveItems([star]))
 const pref=m.prepareItem({action:'preference',text:' 暖光 '})
 assert.equal(pref.text,'暖光');assert.equal(pref.before.text,'');assert.equal(m.query({mode:'preference'}).preference,'')
 run({op:'preference',text:'冷光'});assert.throws(()=>m.approveItems([pref]))
 assert.equal(m.query({mode:'preference'}).preference,'冷光');assert.throws(()=>m.query({mode:'preference',scope:'public'}))
 assert.throws(()=>m.prepareItem({action:'preference',text:'长'.repeat(1001)}))
 assert.throws(()=>m.prepareItem({action:'star',...target,star:'false'}))
})
const media='data:image/jpeg;base64,'+Buffer.from('ffd8ffc0000b080001000101011100ffda0008010100003f0000ffd9','hex').toString('base64')
test('小词只可关联本人有效提示词，核验版本和逐字引文',t=>{
 const {run,m,target}=proposals(t)
 const {item}=run({op:'favorite',title:'光照案例',text:'柔光照亮人物面部'})
 const input={action:'save',kind:'term',title:'柔和光线',text:'柔光',quote:'柔光照亮人物',browseCategory:'光线',visualRole:'让照明的明暗过渡变柔和',sourcePromptId:item.id,sourcePromptVersion:item.version}
 const preview=m.prepareItem(input)
 assert.equal(preview.sourcePromptTitle,'光照案例');assert.equal(preview.sourcePromptId,item.id)
 assert.throws(()=>m.prepareItem({...input,quote:'柔光人物'}),/引文/)
 assert.throws(()=>m.prepareItem({...input,sourcePromptVersion:undefined}))
 assert.throws(()=>m.prepareItem({...input,sourcePromptId:target.id,sourcePromptVersion:target.version}))
 assert.throws(()=>m.prepareItem({...input,sourcePromptId:crypto.randomUUID()}))
 const {item:updated}=run({op:'metadata',id:item.id,version:item.version,title:'更新案例'})
 assert.throws(()=>m.approveItems([preview]),/来源/)
 const newItem=m.prepareItem({...input,sourcePromptVersion:updated.version})
 const {items:[term]}=m.approveItems([newItem])
 assert.equal(run({op:'detail',id:term.id}).termOrigin,'小库拆词')
 assert.equal(m.pick([term.id])[0].sourcePromptVersion,updated.version)
 assert.equal(m.query({mode:'source',id:term.id}).items[0].prompt.id,item.id)
 assert.equal(m.query({mode:'references',id:item.id}).items[0].id,term.id)
})
test('带图新提示词与本人原文重复时拒绝新增，提示改用编辑；同一批也不能重复',t=>{
 const {run,m}=proposals(t)
 const input={action:'save',kind:'prompt',title:'示例',text:' 照片 ',media}
 const preview=m.prepareItem(input)
 assert.throws(()=>m.approveItems([preview,{...preview,title:'另一张'}]),/重复/)
 const {item}=run({op:'favorite',title:'原提示词',text:'照片'})
 assert.throws(()=>m.prepareItem(input),/编辑/)
 assert.throws(()=>m.approveItems([preview]),/编辑/)
 assert.equal(m.prepareItem({action:'edit',kind:'prompt',id:item.id,version:item.version,media}).media,media)
})
test('仅更改封面时展示新旧值，拒绝外部地址、无效类型和过期预览',t=>{
 const {run,m,target}=proposals(t)
 const item=m.prepareItem({action:'edit',...target,media})
 assert.equal(item.media,media);assert.equal(item.before.media,null);assert.equal(item.text,'逆光')
 assert.equal(m.libraryImage(target.id,target.version),null)
 assert.throws(()=>m.prepareItem({...item,media:'https://example.invalid/image'}))
 assert.throws(()=>m.prepareItem({action:'delete',...target,media}))
 assert.throws(()=>m.prepareItem({action:'save',kind:'prompt',title:'示例',text:'照片',media:null}))
 assert.throws(()=>m.prepare({action:'save',kind:'prompt',title:'示例',text:'照片',media}))
 assert.equal(m.prepareItem({action:'save',kind:'prompt',title:'示例',text:'照片',media}).media,media)
 const {items:[updated]}=run({op:'save',items:[{...target,title:'修改',text:'逆光',cover:media}]})
 assert.throws(()=>m.approveItems([item]),/版本/)
 const remove=m.prepareItem({action:'edit',...target,version:updated.version,media:null})
 assert.equal(remove.before.media,media);assert.equal(remove.media,null)
 const {batch}=m.approveItems([remove])
 const current=m.pick([target.id])[0]
 const restore=m.prepareItem({action:'restoreVersion',batch,...target,version:current.version})
 assert.equal(restore.historyImage,media);assert.equal(restore.currentImage,null)
 assert.equal(m.query({mode:'versions',id:target.id}).items[0].historyImage,undefined)
 const {historyImage,currentImage,...legacy}=restore
 assert.deepEqual(m.previewLegacy(legacy),restore)
 assert.throws(()=>m.previewLegacy({...legacy,text:'变更后的正文'}))
 m.approveItems([m.previewLegacy(legacy)]);assert.equal(run({op:'detail',id:target.id}).cover,media)
})

test('收录首页：草稿计数跟随标签，按需清空当前页，快捷键不常驻也不误触',async()=>{
 const form={},root={querySelector:q=>q==='[data-form]'?form:{}},calls=[]
 let allow=false
 const h={activeCheck:()=>()=>true,auto:()=>false,enabled:()=>true,compressImage:async()=> 'demo',api:async action=>{calls.push(action);return {}}}
 const collector=createCollect(root,{esc:String,icon:()=>'',confirm:async()=>allow,toast(){},refresh:async()=>{}},h)
 const click=c74=>root.onclick({target:{closest:()=>({dataset:{c74}})}})
 collector.open()
 assert.doesNotMatch(form.innerHTML,/已添加|手动添加小词|<small>Ctrl/)
 assert.match(form.innerHTML,/data-c74="clear"[^>]*hidden/)
 assert.match(form.innerHTML,/aria-keyshortcuts="Control\+Enter"[^>]*disabled/)
 assert.match(form.innerHTML,/role="tooltip"[^>]*>Ctrl \+ Enter 收录/)
 await collector.ingest({kind:'text',text:'第一条'})
 await collector.ingest({kind:'image',file:{type:'image/png'}})
 assert.match(form.innerHTML,/提示词<span[^>]*>1<\/span>.*图片<span[^>]*>1<\/span>/)
 await click('clear');assert.match(form.innerHTML,/图片<span[^>]*>1<\/span>/)
 allow=true;await click('clear');assert.match(form.innerHTML,/图片<span[^>]*><\/span>/)
 await click('texts');assert.match(form.innerHTML,/收录<span[^>]*>1 条<\/span>/);assert.doesNotMatch(form.innerHTML,/data-c74="clear"[^>]*hidden/)
 const event={ctrlKey:true,key:'Enter',target:{name:'compose'},preventDefault(){}}
 await root.onkeydown({...event,isComposing:true});await root.onkeydown({...event,repeat:true});assert.deepEqual(calls,[])
 await root.onkeydown(event);assert.deepEqual(calls,['text']);assert.match(form.innerHTML,/data-c74="clear"[^>]*hidden/)
})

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

test('收录结果标明未通过项，不能把全部过滤说成全部完成',async t=>{
 const {collector,notice,submit}=fixture(t);await submit('running')
 collector.feedback([{id:'1',state:'done',added:0,rejected:3}]);assert.match(notice.innerHTML,/未通过.*3/)
})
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
