import test from 'node:test'
import assert from 'node:assert/strict'
import {renderMarkdown} from '../prototype7/markdown713.mjs'
import * as intake from '../server/spaces/smart-model.mjs'
import * as words from '../server/spaces/smart-terms.mjs'
import {smartIntake} from '../server/spaces/smart.mjs'

const sample={title:'窗边柔光',text:'soft light through a window',browseCategory:'光线',visualRole:'柔化窗边阴影',quote:'柔光'}
test('小词保留组合、分类和原文，不用关键词判断质量或改写',()=>{
 const terms=[sample,{...sample,title:'胶片颗粒',text:'film grain',browseCategory:'材质'},
  {...sample,title:'高清',text:'high quality',quote:'高清',visualRole:'好看'}]
 const {items}=words.prepareTerms(terms,[])
 assert.deepEqual(items,terms.map(term=>({...term,kind:'term',status:'machine-only'})))
 assert.equal(words.promptTitle('高清'),'高清')
 assert.equal(words.termEditFields({visualRole:'好看'}).visualRole,'好看')
})
test('相同名称、别名、近义表达不自动合并；仅正文重复引用原词',()=>{
 const old={...sample,kind:'term',title:'狐狸眼',text:'narrow fox eyes',aliases:['fox gaze']}
 const terms=['narrow elongated fox eyes','fox gaze','foxy eyes','NARROW  fox eyes','foxy eyes'].map(text=>({...old,text}))
 const result=words.prepareTerms(terms,[old])
 assert.deepEqual(result.items.map(t=>t.text),terms.slice(0,3).map(t=>t.text))
 assert.equal(result.duplicates,2);assert.equal(result.rejected,0);assert.equal(result.matched[0],old)
 const literal=['A','a'].map(text=>({...sample,text,browseCategory:'字体与文字'}))
 assert.equal(words.prepareTerms(literal,[]).items.length,2)
})
test('人工缺项不猜填；机器候选校验字段、引文与长度并指出原因',()=>{
 const simple={...sample,title:'柔光',text:'soft light'}
 assert.equal(words.prepareTerms([{...simple,visualRole:undefined}],[],{manual:true}).rejected,1)
 for(const [fields,reason] of [[{title:' '},/名称/],[{text:'!'},/正文/],[{browseCategory:''},/分类/],
  [{visualRole:''},/画面作用/],[{visualRole:'柔光'},/画面作用/],[{visualRole:'长'.repeat(501)},/画面作用/]]){
  const term={...simple,...fields}
  assert.equal(words.prepareTerms([term],[],{manual:true}).rejected,1)
  assert.match(words.termIssue(term),reason)
 }
 assert.equal(words.termIssue(simple),'')
 assert.match(words.termIssue({...simple,quote:''}),/依据/)
 assert.equal(words.termIssue({...simple,quote:''},{manual:true}),'')
})

const spec={type:'choices',title:'挑选光线',items:['晨光','<img src=x>']}
const block=value=>'```xk-ui\n'+JSON.stringify(value)+'\n```'
test('正文按会话隔离；拒绝越权动作及未定义字段，转义编辑内容',async()=>{
 const {replyChoices}=await import('../prototype7/markdown713.mjs')
 const ui=replyChoices(),v={type:'prompt',title:'玻璃',text:'</textarea><img src=x>',actions:['expand','variants','shorten']}
 const draw=(value,s='A')=>{ui.reset();return renderMarkdown(block(value),[],ui.forReply('a',s,'m'))}
 const html=draw(v);assert.doesNotMatch(html,/<img/);assert.match(html,/data-chat="variants"/)
 ui.edit(0,'手改');assert.doesNotMatch(draw(v,'B'),/手改/);assert.match(draw(v),/手改/)
 for(const bad of [{actions:['approve']},{actions:['constructor']},{actions:['translate','translate']},{url:'x'},{text:'字'.repeat(12001)}]){
  assert.doesNotMatch(draw({...v,...bad}),/<textarea|<img|data-chat="approve"/)
 }
 ui.clear();assert.doesNotMatch(draw(v),/手改/)
})
test('小库完整交互块与文字混排，复制仅含所选，切换上下文互不影响',async()=>{
 const {replyChoices}=await import('../prototype7/markdown713.mjs')
 const ui=replyChoices(),codes=[]
 function draw(a='a',s='s',m='m',v=spec){
  ui.reset();codes.length=0
  return renderMarkdown('**方向**\n'+block(v)+'\n结尾\n```text\n正文\n```',codes,ui.forReply(a,s,m))
 }
 assert.match(draw(),/<strong>方向<\/strong>.*挑选光线.*&lt;img src=x&gt;.*结尾/s)
 assert.doesNotMatch(draw(),/<img/)
 assert.equal(ui.toggle(0,1,true),'<img src=x>')
 assert.equal(ui.toggle(0,0,true),'晨光\n<img src=x>')
 assert.deepEqual(codes,['晨光\n<img src=x>','正文'])
 for(const args of [['b'],['a','new'],['a','s','fork'],['a','s','m',{...spec,items:['一','二']}]] )assert.doesNotMatch(draw(...args),/ checked/)
 assert.equal(draw().match(/ checked/g).length,2)
 assert.equal(ui.toggle(0,99,true),undefined)
})
test('拒绝未知动作、过长选项、残缺或嵌套块；普通渲染不激活',async()=>{
 const {replyChoices}=await import('../prototype7/markdown713.mjs')
 const ui=replyChoices()
 for(const raw of [block({...spec,action:'approve'}),block({...spec,items:['一','光'.repeat(201)]}),block({...spec,type:'script'}),block(spec).slice(0,-3),'```xk-ui\n{\n```','~~~~\n'+block(spec)+'\n~~~~']){
  const html=renderMarkdown(raw,[],ui.forReply('a','s','m'))
  assert.doesNotMatch(html,/checkbox|<img|data-chat="approve"/);assert.match(html,/ch-code/)
 }
 assert.doesNotMatch(renderMarkdown(block(spec)),/checkbox/)
})

test('专用提词须单独批准当前请求，拒绝并发和重放；结果仅返回有原文依据的草稿',async()=>{
 const job={controller:new AbortController()},calls=[],text='柔光下的窗台'
 const term={title:'柔光',text:'soft light',quote:'柔光',browseCategory:'光线',visualRole:'柔化明暗过渡'}
 const config={textModel:'custom/words',customOrigin:'https://example.org',analyze:async args=>{
  calls.push(args);return {title:'窗台',prompt:'篡改原文',terms:[{...term,quote:'其他内容'},term],extra:'非授权输出',filtered:{reasons:{invalid:'77'}}}
 }}
 const pending=intake.analyzeIntake(config,job,[],{text})
 const {id}=job.analysis.preview
 assert.deepEqual(job.analysis.preview,{id,model:config.textModel,endpoint:config.customOrigin,text})
 await assert.rejects(intake.analyzeIntake(config,job,[],{text}),/正在|已有/)
 for(const args of [['other',true],[id,'true']])assert.throws(()=>intake.decideAnalysis(job,...args))
 assert.equal(calls.length,0)
 assert.equal(intake.decideAnalysis(job,id,true),true)
 assert.throws(()=>intake.decideAnalysis(job,id,true))
 const output=await pending
 assert.deepEqual(calls,[{text,signal:job.controller.signal}]);assert.equal(job.analysis,undefined)
 assert.deepEqual(output,{title:'窗台',prompt:text,terms:[term],saved:false,filtered:{total:1,reasons:{source:1}}})
})
function offlineAnalyzer(value){
 return intake.createAnalyzer({SWC_SMART_PROVIDER:'offline',SWC_SMART_MODEL:'fixture'},async()=>({
  getModel:(provider,id)=>({provider,id,input:['image','text']}),
  completeSimple:async()=>({role:'assistant',stopReason:'stop',content:[{type:'text',text:JSON.stringify(value)}]})
 }))
}
test('解析及提词两层过滤均反馈原因，不泄漏无效项或丢掉有效项',async()=>{
 const job={controller:new AbortController()},text='窗边柔光'
 const terms=[null,{...sample,quote:'无依据的内容'},sample,sample,{...sample,browseCategory:'无效分类'},
  ...Array(98).fill({...sample,text:'字'.repeat(501)})]
 const pending=intake.analyzeIntake({textModel:'offline/fixture',analyze:offlineAnalyzer({terms})},job,[],{text})
 intake.decideAnalysis(job,job.analysis.preview.id,true)
 const result=await pending
 assert.deepEqual(result.terms,[sample]);assert.equal(result.saved,false)
 assert.deepEqual(result.filtered,{total:terms.length-1,reasons:{source:1,invalid:99,duplicate:1,limit:1}})
 assert.doesNotMatch(JSON.stringify(result),/无依据的内容/)
})
test('专用图片分析保留可用的提示词或小词，并说明缺失部分',async()=>{
 const image='data:image/jpeg;base64,'+Buffer.from('ffd8ffc0000b080001000101011100ffda0008010100003f0000ffd9','hex').toString('base64')
 for(const value of [{prompt:'窗台'},{terms:[sample]}]){
  const job={controller:new AbortController()}
  const analyze=intake.combineAnalyzers(offlineAnalyzer(value),assert.fail)
  await assert.rejects(analyze({image}),/完整/)
  const pending=intake.analyzeIntake({imageModel:'offline/fixture',analyze},job,[image],{imageIndex:1})
  intake.decideAnalysis(job,job.analysis.preview.id,true)
  const result=await pending
  assert.deepEqual(result.terms,value.terms??[]);assert.equal(result.prompt,value.prompt??'')
  assert.match(result.warning,value.prompt?/小词/:/提示词/);assert.equal(result.saved,false)
 }
})
test('普通收录历史计入解析时过滤的无来源和无效小词',async t=>{
 const smart=smartIntake(offlineAnalyzer({terms:[null,{...sample,quote:'并不存在'},sample,sample]}))
 t.after(()=>smart.close())
 let data
 const done=Promise.withResolvers()
 const store={read:(_,fallback)=>structuredClone(data??fallback),commit:value=>{
  data=structuredClone(Object.values(value)[0]);if(data.jobs[0].finishedAt)done.resolve(data.jobs[0])
 }}
 const run=({op,terms})=>op==='favorite'?{item:{id:'fake',title:'窗台',text:'窗边柔光'}}:
  op==='smartSave'?{item:{title:'窗台'},added:terms.length}:{items:[]}
 smart.dispatch(store,'offline',run,{action:'text',text:'窗边柔光',auto:true})
 const job=await done.promise
 assert.equal(job.state,'done');assert.equal(job.added,1);assert.equal(job.duplicates,1);assert.equal(job.rejected,2)
})
test('一次明确同意只反推当前分支所选预览，不发送原件或无关文字',async()=>{
 const image='data:image/jpeg;base64,'+Buffer.from('ffd8ffc0000b080001000101011100ffda0008010100003f0000ffd9','hex').toString('base64')
 const job={controller:new AbortController()},calls=[]
 const config={imageModel:'test/vision',analyze:async args=>{calls.push(args);return {prompt:'雪山',terms:[]}}}
 for(const args of [{},{imageIndex:0},{imageIndex:2},{imageIndex:1,text:'文字'},{text:' '},{text:'a'.repeat(12001)}]){
  await assert.rejects(intake.analyzeIntake(config,job,[image],args));assert.equal(job.analysis,undefined)
 }
 const pending=intake.analyzeIntake(config,job,[image],{imageIndex:1})
 const {id}=job.analysis.preview
 assert.deepEqual(job.analysis.preview,{id,model:config.imageModel,image,imageIndex:1});assert.equal(calls.length,0)
 intake.decideAnalysis(job,id,true);assert.equal((await pending).prompt,'雪山')
 assert.deepEqual(calls,[{image,signal:job.controller.signal,allowPartial:true}])
})
test('专用分析拒绝、超时、终止后不调用模型，不留下可批准的请求',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const calls=[],config={textModel:'test/text',analyze:args=>calls.push(args)}
 for(const mode of ['reject','timeout','abort','race']){
  const job={controller:new AbortController()},pending=intake.analyzeIntake(config,job,[],{text:'测试'})
  const {id}=job.analysis.preview
  if(mode==='reject')intake.decideAnalysis(job,id,false)
  else if(mode==='timeout')t.mock.timers.tick(120001)
  else {if(mode==='race')intake.decideAnalysis(job,id,true);job.controller.abort()}
  await assert.rejects(pending);assert.equal(job.analysis,undefined);assert.throws(()=>intake.decideAnalysis(job,id,true))
  if(mode==='reject'||mode==='timeout'){
   const retry=intake.analyzeIntake(config,job,[],{text:'换一段文字'})
   assert.equal(job.analysis,undefined)
   await assert.rejects(retry,/本轮/)
  }
 }
 assert.deepEqual(calls,[])
})

test('长提示词与纯文本使用可折行样式，独立复制保留原始空格和换行',()=>{
 const text='  Moonlit coast, '+ 'mist '.repeat(80)+'\r\n\r\n星光与浪花。  '
 for(const label of ['','text','plaintext','txt','Prompt','negative prompt','正向提示词','中文提示词','提示词','markdown']){
  const codes=['前一段'],html=renderMarkdown('```'+label+'\r\n'+text+'\r\n```',codes)
  assert.match(html,/class="ch-code ch-prompt"/)
  assert.match(html,/data-chat="copyCode" data-i="1"/)
  assert.doesNotMatch(html,/复制代码/)
  assert.deepEqual(codes,['前一段',text])
 }
})

test('混排时程序代码仍保留代码样式和分段索引；无标记的自然语言不误判为代码',()=>{
 const codes=[]
 const html=renderMarkdown(['~~~js','const a = 1;','~~~','```','function draw() {','  return true','}','```','```','A portrait in soft light, shot on 85mm.','```'].join('\n'),codes)
 assert.equal(html.match(/class="ch-code"/g)?.length,2)
 assert.equal(html.match(/class="ch-code ch-prompt"/g)?.length,1)
 assert.deepEqual(codes,['const a = 1;','function draw() {\n  return true\n}','A portrait in soft light, shot on 85mm.'])
 assert.match(html,/data-i="2"/)
})

test('文本块里的标签和语言名只作为文字；未闭合内容仍能复制',()=>{
 const codes=[],html=renderMarkdown('```<img src=x>\n</code><script>bad()</script>\n```\n```text\n<a>\n  末行',codes)
 assert.doesNotMatch(html,/<img|<script|<a>/)
 assert.match(html,/&lt;img src=x&gt;/)
 assert.match(html,/class="ch-code ch-prompt"/)
 assert.deepEqual(codes,['</code><script>bad()</script>','<a>\n  末行'])
})
