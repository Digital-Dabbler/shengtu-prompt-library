import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {createContext,runInContext} from 'node:vm'
import {pack} from '../scripts/pack-e7.mjs'
import * as workspace from '../prototype7/workspace7.mjs'
import {client7} from '../prototype7/client7.mjs'
import * as live from '../prototype7/live7.mjs'
import {escapeHTML} from '../prototype7/model.mjs'

const libraries=[{id:'a',name:'<甲>',path:'D:/<测试>'},{id:'b',name:'乙'},{id:'c',name:'离线库',offline:true}]
const session={current:'a',libraries,user:{id:'member'},independentLibraries:true,libraryAdmin:false}
const reply=(data,status=200)=>({ok:status===200,status,json:async()=>structuredClone(data)})
test('成员按编号切库，目录重排不改选择，迟到的旧库 412 不得注销新库',async()=>{
 const calls=[],invalid=[],old=Promise.withResolvers()
 const client=client7(async(path,{headers,body})=>{
  if(path==='/session')return reply(session)
  calls.push([path,headers['X-Library'],JSON.parse(body)])
  if(path==='/libraries')return reply({...session,libraries:[...libraries].reverse()})
  if(path==='/switch')return reply({ok:true,current:'b'})
  if(path==='/api'&&headers['X-Library']==='a')return old.promise
  return reply({})
 },{key:'test',invalidate:x=>invalid.push(x)})
 await client.start();const request=client.api({op:'list'})
 await client.libraryAction({action:'list'})
 await assert.rejects(client.libraryAction({action:'open'}),/管理员/)
 await assert.rejects(client.switchLibrary('c'),/离线/)
 await client.switchLibrary('b');old.resolve(reply({},412));await assert.rejects(request,{stale:true})
 await client.api({op:'list'})
 assert.deepEqual(calls,[['/api','a',{op:'list'}],['/libraries','a',{action:'list'}],['/switch','a',{library:'b'}],['/api','b',{op:'list'}]])
 assert.deepEqual(invalid,[]);assert.equal(client.epoch(),1)
})
test('本机管理操作不切库，拒绝移除当前库，切换失败仍保留旧库',async()=>{
 const data={...session,libraryAdmin:true,user:{id:'admin',admin:true}},calls=[]
 const client=client7(async(path,{headers,body})=>{
  if(path==='/session')return reply(data)
  calls.push([headers['X-Library'],JSON.parse(body)])
  return path==='/switch'?reply({error:'暂不可用'},409):reply({...data,cancelled:true})
 },{key:'test'})
 await client.start();await assert.rejects(client.libraryAction({action:'remove',id:'a'}),/当前/)
 assert.ok((await client.libraryAction({action:'open'})).cancelled)
 await assert.rejects(client.switchLibrary('b'),/暂不可用/);await client.api({op:'list'})
 assert.deepEqual(calls,[['a',{action:'open'}],['a',{library:'b'}],['a',{op:'list'}]]);assert.equal(client.epoch(),0)
})

test('独立模式旧页过期不再发送写入；旧版仍由管理员切库并重载',async()=>{
 for(const independentLibraries of [true,false]){
  const statuses=[],paths=[],client=client7(async path=>{
   paths.push(path)
   if(path==='/session')return reply({...session,independentLibraries,user:{admin:true}})
   return path==='/api'?reply({},412):reply({})
  },{key:'test',invalidate:x=>statuses.push(x)})
  await client.start()
  if(independentLibraries){
   await assert.rejects(client.api({op:'list'}),{stale:true});await assert.rejects(client.api({op:'save'}),/刷新/)
   assert.deepEqual(statuses,[412]);assert.deepEqual(paths,['/session','/api'])
  }else{await client.switchLibrary(1);assert.deepEqual(statuses,['switch'])}
 }
})
test('切换后按稳定账号和库重建草稿范围、访问权与增量检查基线',async t=>{
 const prev=globalThis.document,seen=[],calls=[]
 globalThis.document={getElementById:()=>({})};t.after(()=>{if(prev)globalThis.document=prev;else delete globalThis.document})
 t.mock.method(globalThis,'fetch',async(path,{headers,body})=>{
  if(path==='/session')return reply({...session,changes74:true})
  if(path==='/switch')return reply({ok:true,current:'b'})
  const id=headers['X-Library'],{op}=JSON.parse(body);calls.push([id,op])
  return reply(op==='changes'?{access:{id},public:0}:{items:[{id,kind:'term',scope:'mine'}]})
 })
 const ctx={live:{key:'test'},menu:{},toast:assert.fail,update:rows=>seen.push(rows[0].id),syncSharing:async()=>true}
 const remote=await workspace.workspace7(ctx);await ctx.refresh()
 assert.equal(ctx.accountId(),'member');assert.equal(ctx.libraryId(),'a')
 await remote.switchLibrary('b');assert.equal(ctx.libraryId(),'b');assert.deepEqual(JSON.parse(ctx.draftScope),['member','b'])
 assert.deepEqual(remote.access(),{});await ctx.refresh();await remote.checkChanges()
 assert.deepEqual(seen,['a','b']);assert.deepEqual(remote.access(),{id:'b'});assert.deepEqual(calls.at(-1),['b','changes'])
})
test('切库回执的当前库不匹配时不向目标库提交，也不清空本地上下文',async()=>{
 const client=client7(async path=>path==='/session'?reply(session):reply({ok:true,current:'a'}),{key:'test'})
 const catalog=await client.start();await assert.rejects(client.switchLibrary('b'),/未能确认/)
 assert.equal(catalog.current,'a');assert.equal(client.epoch(),0)
})
test('库菜单按名称过滤，标记当前和离线，仅本机管理员可见路径与操作',()=>{
 const render=(admin,query='')=>live.libraryRows({...session,libraryAdmin:admin},query,escapeHTML)
 assert.match(render(false),/aria-current="true"/);assert.match(render(false),/离线/)
 assert.doesNotMatch(render(false),/D:|更多|移除登记/)
 assert.match(render(true),/D:\/&lt;测试&gt;/);assert.match(render(true),/更多/)
 assert.match(render(true,'甲'),/&lt;甲&gt;/);assert.doesNotMatch(render(true,'甲'),/乙|离线库/)
 assert.match(render(true,'测试'),/&lt;甲&gt;/);assert.match(render(true,'d:'),/&lt;甲&gt;/)
 assert.match(render(false,'测试'),/没有匹配/);assert.match(render(false,'d:'),/没有匹配/)
})
test('412 弹出只读草稿，关闭后可从库按钮再次复制隐藏收录与聊天文本，不请求服务',async t=>{
 const prev=globalThis.document,lib={},copied=[],paths=[]
 let dialog,input,select,copy,close
 globalThis.document={getElementById:key=>key==='lib'?lib:{},body:{append(){}},createElement:()=>{
  input={};select={};copy={};close={}
  return dialog={showModal(){this.open=true},close(){this.open=false;this.onclose()},remove(){},
   querySelector:q=>({textarea:input,select,'[data-copy]':copy,'[data-close]':close}[q])}
 }}
 t.after(()=>{if(prev)globalThis.document=prev;else delete globalThis.document})
 t.mock.method(globalThis,'fetch',async path=>{paths.push(path);return path==='/session'?reply(session):reply({},412)})
 const ctx={live:{key:'test',invalidate:assert.fail},menu:{},toast:assert.fail,esc:escapeHTML,copy:text=>copied.push(text)}
 await workspace.workspace7(ctx);assert.equal(ctx.libraryName('a'),'<甲>');assert.equal(ctx.libraryName('removed'),'removed')
 const reverse={recoveryDrafts:()=>[{title:'<收录>',text:'隐藏正文</textarea>'}]},dock={recoveryDrafts:()=>[{title:'聊天',text:'跨库草稿'}]}
 ctx.onLibraryExpired=()=>live.expiredLibrary(ctx,reverse,dock)
 await assert.rejects(ctx.api({op:'list'}),{stale:true});assert.equal(ctx.draftScope,null)
 assert.ok(dialog.open);assert.match(dialog.innerHTML,/readonly/);assert.match(dialog.innerHTML,/附件/);assert.doesNotMatch(dialog.innerHTML,/<收录>|隐藏正文/)
 assert.equal(input.value,'隐藏正文</textarea>');copy.onclick();close.onclick();assert.ok(!dialog.open)
 assert.match(lib.textContent,/草稿/);lib.onclick();assert.ok(dialog.open);select.selectedIndex=1;select.onchange();copy.onclick()
 assert.deepEqual(copied,['隐藏正文</textarea>','跨库草稿']);assert.deepEqual(paths,['/session','/api'])
})

test('切库前拦截编辑与草稿，失败保留原状态，成功后再恢复两侧并重连',async()=>{
 const steps=[],ctx={libraryId:()=>id,draftScope:'a'},dock={canSwitchLibrary:()=>'',switchLibrary:async()=>steps.push('chat')}
 let id='a',reason='收录中',editing=true,failed=true
 const options={ctx,dock,reverse:{canSwitchLibrary:()=>reason,switchLibrary:async()=>steps.push('smart')},
  editing:()=>editing,disconnect:async()=>steps.push('disconnect'),connect:()=>steps.push('connect'),
  remote:{async switchLibrary(next){if(failed)throw Error('失败');id=next}},
  restore:previous=>steps.push(previous+':'+id),refresh:async()=>steps.push('refresh')}
 await assert.rejects(live.changeLibrary('b',options),/编辑/);editing=false
 await assert.rejects(live.changeLibrary('b',options),/收录中/);assert.deepEqual(steps,[]);reason=''
 await assert.rejects(live.changeLibrary('b',options),/失败/);assert.deepEqual(steps,['disconnect','connect'])
 failed=false;steps.length=0;await live.changeLibrary('b',options)
 assert.deepEqual(steps,['disconnect','a:b','chat','smart','refresh','connect'])
 steps.length=0;options.remote.switchLibrary=async()=>{ctx.draftScope=null;throw Object.assign(Error('过期'),{stale:true})}
 await assert.rejects(live.changeLibrary('a',options),{stale:true});assert.deepEqual(steps,['disconnect'])
})

test('每次打开读取目录，管理动作按稳定编号提交，取消选目录不切库，移除前显示路径',async()=>{
 let box,html,input,form,confirmation
 const calls=[],menu={open:true,contains:x=>box===x,querySelector:()=>box,addEventListener(){},removeEventListener(){}}
 const ctx={menu,epoch:()=>0,esc:escapeHTML,toast:assert.fail,confirm:async(_,lines)=>{confirmation=lines;return true},showMenu(_,body){
  html=body;input={select(){}};form={};box={querySelector:q=>q==='form'?form:input}
 }}
 const remote={async libraryAction(body){calls.push(body);return {...session,libraryAdmin:true,libraries:[{...libraries[0],builtin:true},{...libraries[1],path:'D:/乙'},libraries[2]],cancelled:body.action==='open',
  preview:body.action==='preview'?{ticket:`test${calls.length}`,name:body.name,path:`D:/A&B/${body.name}`}:undefined}}}
 const click=(lib,index)=>box.onclick({target:{closest:()=>({dataset:{lib,index}})}})
 for(let i=0;i<2;i++)await live.openLibraries(ctx,remote,()=>{},assert.fail)
 assert.match(html,/type="search".*lib-list.*创建资源库.*打开资源库/s)
 await click('open');await click('more',0);assert.doesNotMatch(html,/移除登记|重新定位/)
 await click('down');await click('more',1);await click('rename');input.value=' 新名 ';await form.onsubmit({preventDefault(){}})
 await click('more',2);await click('relocate');await click('more',1);await click('reveal');await click('more',1);await click('remove')
 assert.ok(confirmation.includes('D:/乙'));await click('create');input.value='新库';await form.onsubmit({preventDefault(){}})
 assert.match(html,/<div data-lib-path>D:\/A&amp;B\/新库<\/div>/);assert.doesNotMatch(html,/test9|<input|<output/)
 await click('reselect');await click('edit');assert.match(html,/value="新库"/);assert.doesNotMatch(html,/确认创建/)
 input.value='另一个';await form.onsubmit({preventDefault(){}});assert.match(html,/另一个.*确认创建/s);await click('confirm')
 const ids=calls.filter(c=>['open','relocate','preview'].includes(c.action)).map(c=>c.requestId)
 for(const id of ids)assert.match(id,/^[a-f0-9]{32}$/)
 assert.equal(new Set(ids).size,5)
 assert.deepEqual(calls.map(({requestId,...body})=>{if(!['open','relocate','preview'].includes(body.action))assert.equal(requestId,undefined);return body}),
  [{action:'list'},{action:'list'},{action:'open'},{action:'reorder',ids:['b','a','c']},{action:'rename',id:'b',name:'新名'},
  {action:'relocate',id:'c'},{action:'reveal',id:'b'},{action:'remove',id:'b'},{action:'preview',name:'新库'},
  {action:'preview',name:'新库'},{action:'preview',name:'另一个'},{action:'create',ticket:'test11'}])
})

test('系统选目录可取消、Esc 或超时退出，旧服务不支持预览时不创建，写入不带取消信号',async t=>{
 t.mock.timers.enable({apis:['setTimeout']})
 const menu=Object.assign(new EventTarget(),{open:true,contains:x=>box===x,querySelector:()=>box})
 const errors=[],calls=[],data={...session,libraryAdmin:true}
 let html,box,input,form,legacy=false,ack=Promise.withResolvers(),listFails=false
 const client=client7(async(path,{body,signal})=>{
  if(path==='/session')return reply(data)
  const {action,requestId}=JSON.parse(body);calls.push({action,requestId,signal})
  if(action==='cancel')return ack.promise
  if(action==='list'&&listFails)throw Error('断线')
  if(!legacy&&['preview','open','relocate'].includes(action))return new Promise(()=>{})
  return reply(data)
 },{key:'test'})
 await client.start()
 await live.openLibraries({menu,esc:escapeHTML,epoch:()=>0,toast:s=>errors.push(s),showMenu(_,body){
  html=body;input={select(){}};form={};box={querySelector:q=>q==='form'?form:input}
 }},client,()=>{},assert.fail)
 const click=(lib,index)=>box.onclick({target:{closest:()=>({dataset:{lib,index}})}})
 const open=click('open');assert.match(html,/系统.*取消/s);assert.equal(menu.inert,false)
 const checkCancel=()=>{
  const pick=calls.at(-2);assert.ok(pick.signal.aborted);assert.match(pick.requestId,/^[a-f0-9]{32}$/)
  assert.deepEqual(calls.at(-1),{action:'cancel',requestId:pick.requestId,signal:undefined})
 }
 click('cancel');await new Promise(resolve=>setImmediate(resolve));checkCancel();assert.doesNotMatch(html,/搜索/)
 ack.resolve(reply({...data,cancelled:true}));await open;assert.match(html,/搜索/)
 ack=Promise.withResolvers()
 click('more',1);const relocate=click('relocate')
 assert.equal(menu.dispatchEvent(new Event('cancel',{cancelable:true})),false);await new Promise(resolve=>setImmediate(resolve))
 checkCancel();data.libraries=[libraries[0],{...libraries[1],path:'D:/新位置'}]
 t.mock.timers.tick(2000);await relocate;assert.equal(calls.at(-1).action,'list');assert.match(html,/新位置/);assert.match(errors.pop(),/核对/)
 ack.resolve(reply({...data,cancelled:true}))
 ack=Promise.withResolvers();listFails=true
 const uncertain=click('open');click('cancel');ack.resolve(reply({error:'窗口已关闭'},409));await uncertain
 assert.equal(calls.at(-1).action,'list');assert.match(html,/状态不明.*重新读取/s)
 listFails=false;await click('list');click('more',1)
 await click('reveal');assert.equal(calls.at(-1).action,'reveal');assert.equal(calls.at(-1).signal,undefined)
 click('create');input.value='测试';const pending=form.onsubmit({preventDefault(){}})
 t.mock.timers.tick(300000);await pending;checkCancel();assert.match(errors.pop(),/超时/);assert.match(html,/value="测试"/)
 legacy=true;input.value='测试';await form.onsubmit({preventDefault(){}})
 assert.match(errors.pop(),/预览/);assert.doesNotMatch(html,/确认创建/);assert.ok(!calls.some(c=>c.action==='create'))
})

function formFixture(t,kind,category,initial){
 const fields={title:{value:'柔光'},text:{value:'  soft light  '},browseCategory:{},visualRole:{value:'让照明过渡更柔和'},file:{},cancel:{},removeImage:{}}
 const form={elements:fields},feedback={},notice={hidden:true},fieldset={},calls=[],stored=[]
 const dialog={setAttribute(){},showModal(){this.open=true},close(){this.open=false;this.onclose()},remove(){},
  querySelector:q=>({form,fieldset,'[role=alert]':feedback,'[data-role-note]':notice,img:{}}[q])}
 const prior=globalThis.document
 globalThis.document={createElement:()=>dialog,body:{append(){}}}
 t.after(()=>{if(prior)globalThis.document=prior;else delete globalThis.document})
 const ctx={esc:String,epoch:()=>0,categories:()=>['光线','构图'],refresh:async()=>calls.push('refresh'),
  async api(body){calls.push(body);return initial?{items:[{id:initial.id}]}:kind===0?{added:1,newTerms:[{id:'t'}]}:{item:{id:'p'}}}}
 workspace.openMaterial(ctx,kind,category,id=>stored.push(id),initial)
 return {fields,dialog,feedback,notice,form,ctx,calls,stored,submit:()=>form.onsubmit({preventDefault(){}})}
}
const mine={kind:'term',scope:'mine',id:'lighting',version:'v1',title:'原名称',text:'原正文',browseCategory:'光线',visualRole:'柔化阴影过渡'}
test('只改分类保留旧正文和多行作用中的原始换行',async t=>{
 const original={...mine,text:'一\r\n二',visualRole:'第一行\r\n第二行'}
 const ui=formFixture(t,0,'',original)
 ui.fields.text.value='一\n二';ui.fields.visualRole.value='第一行\n第二行';ui.fields.browseCategory.value='色彩';await ui.submit()
 assert.equal(ui.calls[0].items[0].visualRole,original.visualRole);assert.equal(ui.calls[0].items[0].text,original.text)
})
test('个人小词编辑原值回填；仅改正文出现行内核对提醒，保存使用原版本而不重复授权',async t=>{
 const ui=formFixture(t,0,'构图',mine),{fields,form,notice}=ui
 assert.match(ui.dialog.innerHTML,/编辑小词/)
 for(const key of ['title','text','browseCategory','visualRole'])assert.equal(fields[key].value,mine[key])
 fields.text.value='新正文';form.oninput();assert.equal(notice.hidden,false)
 fields.visualRole.value='新的画面作用';form.oninput();assert.equal(notice.hidden,true)
 fields.visualRole.value=mine.visualRole;form.oninput();assert.equal(notice.hidden,false)
 fields.browseCategory.value='构图';fields.title.value='新名称'
 await Promise.all([ui.submit(),ui.submit()])
 assert.deepEqual(ui.calls,[{op:'save',items:[{kind:'term',id:'lighting',version:'v1',title:'新名称',text:'新正文',browseCategory:'构图',visualRole:mine.visualRole}]},'refresh'])
 assert.deepEqual(ui.stored,['lighting']);assert.equal(ui.dialog.open,false)
})
test('缺分类及画面作用的旧词不套用筛选条件，可补齐后保存；冲突保留原稿',async t=>{
 const ui=formFixture(t,0,'构图',{...mine,browseCategory:undefined,visualRole:undefined})
 assert.equal(ui.fields.browseCategory.value,'');assert.equal(ui.fields.visualRole.value,'')
 ui.fields.browseCategory.value='光线';ui.fields.visualRole.value='   ';await ui.submit()
 assert.match(ui.feedback.textContent,/画面作用/);assert.deepEqual(ui.calls,[])
 ui.fields.visualRole.value='区分明暗'
 ui.ctx.api=async()=>{throw Error('原版本已变化')};await ui.submit()
 assert.ok(ui.dialog.open);assert.match(ui.feedback.textContent,/版本/);assert.equal(ui.fields.visualRole.value,'区分明暗')
 assert.throws(()=>workspace.openMaterial(ui.ctx,0,'',null,{...mine,scope:'public'}),/个人/)
 assert.throws(()=>workspace.openMaterial(ui.ctx,0,'',null,{...mine,version:''}),/个人/)
})
test('回收站与历史版本可搜索小词画面作用，并在预览中安全显示',async()=>{
 for(const trash of [true,false]){
  const list={},actions={},menu={open:true,querySelector:q=>q==='[data-rc-list]'?list:null,addEventListener:(k,f)=>actions[k]=f}
  let html=''
  const ctx={menu,epoch:()=>0,esc:x=>String(x).replaceAll('<','&lt;'),showMenu:(title,body)=>{html=body},
   api:async()=>({items:[{asset:{...mine,visualRole:'<柔化>阴影'},at:Date.now()},{asset:{...mine,title:'其他小词'},at:Date.now()}]})}
  const recovery=workspace.createRecovery(ctx);await (trash?recovery.trash():recovery.versions(mine))
  assert.match(html,/type="search"/);menu.oninput({target:{type:'search',value:'<柔化>'}})
  assert.match(list.innerHTML,/原名称/);assert.doesNotMatch(list.innerHTML,/其他小词/)
  await actions.click({target:{closest:()=>({dataset:{rc:'preview',i:0}})}})
  assert.match(html,/画面作用：&lt;柔化>阴影/);assert.doesNotMatch(html,/<柔化>/)
 }
})
test('词库新建小词继承当前分类，可修改且只提交一次；刷新后回传素材编号',async t=>{
 const ui=formFixture(t,0,'光线');assert.equal(ui.fields.browseCategory.value,'光线')
 ui.fields.browseCategory.value='构图';await Promise.all([ui.submit(),ui.submit()])
 assert.deepEqual(ui.calls,[{op:'smart',action:'manual',title:'柔光',text:'  soft light  ',browseCategory:'构图',visualRole:'让照明过渡更柔和'},'refresh'])
 assert.deepEqual(ui.stored,['t']);assert.equal(ui.dialog.open,false)
})
test('新建提示词仅收藏原文，重复不替换原图且保留弹窗，切库后禁止提交',async t=>{
 const ui=formFixture(t,2,'');assert.match(ui.dialog.innerHTML,/type="file"/)
 ui.ctx.api=async body=>{ui.calls.push(body);return {reused:true,item:{id:'p'}}}
 await ui.submit();assert.equal(ui.calls[0].op,'favorite');assert.equal(ui.calls[0].text,'  soft light  ')
 assert.match(ui.feedback.textContent,/已存在/);assert.ok(ui.dialog.open);assert.deepEqual(ui.stored,[])
 ui.ctx.epoch=()=>1;await ui.submit();assert.equal(ui.calls.length,1)
})
test('超长提示词保留原稿并阻止保存，不静默截断粘贴内容',async t=>{
 const ui=formFixture(t,2,'');ui.fields.text.value='字'.repeat(20001);await ui.submit()
 assert.ok(ui.dialog.open);assert.match(ui.feedback.textContent,/20000/);assert.deepEqual(ui.calls,[])
 assert.doesNotMatch(ui.dialog.innerHTML,/<textarea[^>]+maxlength/)
})
test('自定义小词缺少画面作用时保留输入并聚焦缺失项',async t=>{
 const ui=formFixture(t,0,'光线');let focused=false
 ui.fields.visualRole={value:'',focus:()=>focused=true};ui.ctx.api=async()=>{throw Error('请检查名称与正文，补充分类和具体画面作用。')}
 await ui.submit();assert.ok(focused);assert.equal(ui.fields.text.value,'  soft light  ');assert.ok(ui.dialog.open)
})
test('全部或未分类不预填，取消不提交',async t=>{
 const ui=formFixture(t,0,'未分类');assert.equal(ui.fields.browseCategory.value,'')
 ui.fields.cancel.onclick();await ui.submit();assert.equal(ui.dialog.open,false);assert.deepEqual(ui.calls,[])
})

const id='liaichnoocimilefilmcambpdhllcjhd',url=`chrome-extension://${id}/panel.html`
const site='http://192\x2e168.1.2:47823/',other='http://127.0.0.1:47823/'
async function built(t){
 const dir=await mkdtemp(join(tmpdir(),'swc-e7-client-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 await pack(dir)
 const files={}
 for(const name of await readdir(dir))files[name]=await readFile(join(dir,name),'utf8')
 return {dir,files}
}
test('独立扩展编号，只打包运行文件，不监听外部网页，不覆盖目录',async t=>{
 const {dir,files}=await built(t),manifest=JSON.parse(files['manifest.json'])
 const fingerprint=createHash('sha256').update(Buffer.from(manifest.key,'base64')).digest('hex').slice(0,32)
 assert.equal(fingerprint.replace(/./g,c=>String.fromCharCode(97+parseInt(c,16))),id)
 assert.deepEqual(Object.keys(files).sort(),['address.js','capture.js','image.js','manifest.json','panel.html','panel.js','worker.js'])
 assert.deepEqual(manifest.permissions,['contextMenus','storage','sidePanel','activeTab','scripting'])
 assert.equal(manifest.host_permissions,undefined);assert.equal(manifest.externally_connectable,undefined)
 assert.match(manifest.content_security_policy.extension_pages,/frame-src http:\/\/\*:47823/)
 assert.doesNotMatch(Object.values(files).join(''),/57837|onMessageExternal|<all_urls>|192\.168\.9\.86/)
 assert.doesNotMatch(files['panel.html'],/<iframe[^>]*src=/)
 assert.equal(files['image.js'],await readFile(new URL('../extension/image.js',import.meta.url),'utf8'))
 await assert.rejects(pack(dir),/空目录/)
})

function area(){
 const data={}
 return {data,async get(key){return structuredClone({[key]:data[key]})},async set(values){Object.assign(data,structuredClone(values))},async remove(key){delete data[key]}}
}
function worker(files,storage={local:area(),session:area()}){
 const events={},opened=[],reports=[],event=name=>({addListener(fn){events[name]=fn}})
 const chrome={storage,runtime:{id,getURL:()=>url,onInstalled:event('install'),onMessage:event('message')},
  windows:{onRemoved:event('removed')},contextMenus:{onClicked:event('click')},sidePanel:{setPanelBehavior(){}},
  tabs:{async create(options){opened.push(structuredClone(options))}},action:{setTitle({title}){reports.push(title)},setBadgeText(){},setBadgeBackgroundColor(){}}}
 const context=createContext({chrome,btoa,crypto,TextEncoder,URL,importScripts:(...names)=>names.forEach(name=>runInContext(files[name],context))})
 runInContext(files['worker.js'],context)
 const send=(message,sender={url,id})=>new Promise(resolve=>{
  if(!events.message(message,sender,value=>resolve(structuredClone(value))))resolve(null)
 })
 const start=async(windowId=1)=>{
  const state=await send({type:'e7:start',windowId})
  return {windowId,panel:state.panel,version:state.version,site:state.site}
 }
 const change=async(state,address)=>{
  const r=await send({...state,type:'e7:change',address});assert.ok(r.ok)
  return {...state,version:r.version,site:r.site}
 }
 const click=(windowId,text)=>events.click({menuItemId:'text',selectionText:text,pageUrl:'https://docs.example.test/secret?key=hidden'},{windowId})
 return {send,start,change,click,events,storage,reports,opened}
}
const sync=(s,user='a',library='lib',ack=[])=>({...s,type:'c74:sync',claim:true,scope:JSON.stringify([user,library]),ack})
test('地址只接受回环或规范私网 IPv4 和固定端口，旧站失败时可直接换站',async t=>{
 const w=worker((await built(t)).files);let s=await w.start()
 assert.equal(s.site,null)
 for(const address of ['','http://8.8.8.8:47823/','0.0.0.0','127.1','localhost','192\x2e168.1.02','10\x2e2.1.256','172.32.0.1','169.254.2.1','http://name@10\x2e0.0.1','10\x2e0.0.1:57837','https://10\x2e0.0.1','10\x2e0.0.1/x','10\x2e0.0.1/?','10\x2e0.0.1#',true,['10\x2e0.0.1']]){
  assert.equal((await w.send({...s,type:'e7:change',address})).ok,false)
 }
 for(const address of [site,'10\x2e1.2.3:47823','172\x2e16.0.1','172\x2e31.255.254','127.0.0.1'])s=await w.change(s,address)
 assert.equal(s.site,other)
 assert.equal(await w.send(sync(s),{url:site,id}),null)
 assert.equal(await w.send(sync(s),{url,id:'other'}),null)
 await w.send({...s,type:'d7:web',url:'https://bad.test',ticket:'fake'})
 assert.deepEqual(w.opened,[{url:other}])
 assert.equal((await worker((await built(t)).files,w.storage).start()).site,other)
 assert.equal((await w.send({...s,type:'d7:web'})).ok,false)
})
test('右键按窗口配对，切站撤销所有旧配对，往返后丢弃过时领取和确认',async t=>{
 const w=worker((await built(t)).files)
 const a=await w.change(await w.start(),site),b=await w.start(2)
 assert.ok((await w.send(sync(a))).ok);await w.send(sync(b,'b'))
 await w.click(1,'私人甲');await w.click(2,'私人乙')
 const item=(await w.send(sync(a))).items[0]
 assert.equal(item.text,'私人甲');assert.equal(item.sourceHost,'docs.example.test')
 assert.doesNotMatch(JSON.stringify(item),/secret|hidden/)
 assert.equal((await w.send(sync(b,'b'))).items[0].text,'私人乙')
 const c=await w.change(b,other)
 await w.click(1,'已断开');assert.match(w.reports.at(-1),/尚未收集/)
 assert.equal((await w.send(sync(a))).ok,false)
 assert.equal((await w.send({...a,type:'e7:change',address:site})).ok,false)
 assert.deepEqual((await w.send(sync(c))).items,[]);await w.click(2,'站点二')
 const d=await w.change(c,site)
 assert.equal((await w.send(sync(a,'a','lib',[item.id]))).ok,false)
 assert.deepEqual((await w.send(sync(d,'a','lib2'))).items,[])
 assert.deepEqual((await w.send(sync(d,'other'))).items,[])
 assert.equal((await w.send(sync(d))).items[0].text,'私人甲')
 assert.deepEqual((await w.send(sync(d,'a','lib',[item.id]))).items,[])
 const fresh=await w.start(2);await w.click(2,'未登录');assert.match(w.reports.at(-1),/尚未收集/)
 assert.equal((await w.send(sync(d))).ok,false)
 const e=await w.change(fresh,other);assert.equal((await w.send(sync(e))).items[0].text,'站点二')
 await w.send({...e,type:'c74:sync',scope:null,previous:sync(e).scope});await w.click(2,'已退出');assert.match(w.reports.at(-1),/尚未收集/)
})

async function panel(files,w){
 const el={},messages=[],handlers={}
 for(const [,id] of files['panel.html'].matchAll(/id="(\w+)"/g))el[id]={focus(){},hidden:true}
 el.host.replaceChildren=frame=>el.frame=frame
 let expire,changed
 const chrome={windows:{getCurrent:async()=>({id:1})},storage:{onChanged:{addListener(fn){changed=fn}}},
  runtime:{sendMessage:async msg=>{messages.push(structuredClone(msg));return w.send(msg)}}}
 const doc={getElementById:key=>el[key],createElement:()=>({contentWindow:{focus(){}},setAttribute(){},focus(){}})}
 const ctx=createContext({URL,chrome,document:doc,window:{addEventListener(k,fn){handlers[k]=fn}},setTimeout(fn){expire=fn},clearTimeout(){expire=null}})
 runInContext(files['address.js'],ctx);await runInContext(files['panel.js'],ctx)
 const receive=(source,origin,data,ports=[])=>handlers.message({source,origin,data,ports})
 const submit=address=>{el.address.value=address;return el.connect.onsubmit({preventDefault(){}})}
 const ready=(frame=el.frame,server=site,version=7)=>receive(frame.contentWindow,new URL(server).origin,{type:'d7:ready',version})
 return {el,submit,ready,messages,receive,expire:()=>expire(),changed:target=>changed({target:{newValue:target}},'local')}
}
test('只在匹配新版握手后显示，超时销毁，换站前确认，旧窗口不得投递',async t=>{
 const {files}=await built(t),w=worker(files),p=await panel(files,w)
 const {el}=p
 assert.equal(el.frame,undefined)
 await p.submit('8.8.8.8');assert.match(el.status.textContent,/地址/);assert.equal(el.frame,undefined)
 await p.submit(site);assert.equal(el.frame.src,site);assert.equal(el.host.hidden,true)
 const stale=el.frame
 await p.ready(stale,other);assert.equal(el.host.hidden,true)
 await p.ready(stale,site,6);assert.ok(el.host.hidden);assert.match(el.status.textContent,/版本/)
 await p.submit(site);p.expire();assert.ok(!el.frame);assert.match(el.status.textContent,/无法连接/)
 await p.submit(site);await p.ready(stale);assert.ok(el.host.hidden);await p.ready();assert.equal(el.host.hidden,false)
 const first=el.frame
 const answer=[]
 await p.receive(first.contentWindow,site.slice(0,-1),{...sync({}),site:other},[{postMessage:r=>answer.push(r)}])
 assert.ok(answer[0].ok);assert.equal(p.messages.at(-1).site,site)
 el.edit.onclick();await p.submit(other);assert.equal(el.frame,first);assert.match(el.status.textContent,/草稿/)
 await p.submit(other);assert.equal(el.frame.src,other);assert.ok(el.host.hidden)
 await p.ready(el.frame,other);assert.equal(el.host.hidden,false)
 await p.changed({site,version:'new'});assert.ok(!el.frame);assert.match(el.status.textContent,/其他窗口/)
 const relaunched=await panel(files,w);assert.equal(relaunched.el.frame.src,other)
})

test('握手不兼容或连接更换失败时不得沿用旧窗口的收集目标',async t=>{
 const {files}=await built(t),w=worker(files),p=await panel(files,w)
 await p.submit(site);await p.ready()
 await p.receive(p.el.frame.contentWindow,site.slice(0,-1),sync({}),[{postMessage(){}}])
 await p.ready(p.el.frame,site,6)
 await w.click(1,'无配对');assert.match(w.reports.at(-1),/尚未收集/)
 await p.submit(site);await p.ready()
 const frame=p.el.frame
 p.el.edit.onclick();await p.submit(other)
 w.storage.local.set=async()=>{throw Error('空间不足')}
 await p.submit(other);assert.equal(p.el.frame,frame);assert.equal(p.el.cancel.hidden,false)
 p.el.cancel.onclick();assert.equal(p.el.host.hidden,false)
})

test('打包可写入默认服务器地址，未指定时保持手填',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'swc-e7-client-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 await pack(dir,{address:'10\x2e0.0.9'})
 assert.match(await readFile(join(dir,'address.js'),'utf8'),/defaultServer='http:\/\/10\.0\.0\.9:47823\/'/)
 const plain=await mkdtemp(join(tmpdir(),'swc-e7-client-'))
 t.after(()=>rm(plain,{recursive:true,force:true}))
 await pack(plain)
 assert.doesNotMatch(await readFile(join(plain,'address.js'),'utf8'),/defaultServer/)
})

test('带默认地址的包打开侧栏即自动连接，连不上仍可手填',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'swc-e7-client-'))
 t.after(()=>rm(dir,{recursive:true,force:true}))
 await pack(dir,{address:'10\x2e0.0.9'})
 const files={}
 for(const name of await readdir(dir))files[name]=await readFile(join(dir,name),'utf8')
 const w=worker(files),p=await panel(files,w)
 assert.equal(p.el.frame.src,'http://10\x2e0.0.9:47823/')
 assert.equal(p.el.address.value,'10\x2e0.0.9:47823')
 assert.ok(p.messages.some(message=>message.type==='e7:change'&&message.address==='http://10\x2e0.0.9:47823/'))
 await p.expire()
 assert.match(p.el.status.textContent,/无法连接/)
 assert.equal(p.el.submit.disabled,false)
 await p.submit('10\x2e0.0.7');assert.match(p.el.status.textContent,/草稿/)
})
