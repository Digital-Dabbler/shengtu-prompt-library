import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,renameSync,existsSync,mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {init711} from '../server/spaces/site711.mjs'
import {serveLibrary} from '../server/spaces/live.mjs'
import {createPiChat} from '../server/spaces/chat711.mjs'

async function multi(t,options={}){
 const {config7e,init7e,site7e}=await import('../server/spaces/site7e.mjs')
 const root=mkdtempSync(join(tmpdir(),'swc-e7-')),config=config7e(root),env=init7e(config)
 let server,origin
 const close=async()=>{if(server)await new Promise(r=>server.close(r));server=null}
 const start=async()=>{
  server=await serveLibrary({...config,...options.config},site7e(config),options.chat?.()??createPiChat({models:[],run:assert.fail}),true)
  origin='http://127.0.0.1:'+server.address().port
 }
 t.after(async()=>{await close();rmSync(root,{recursive:true,force:true,maxRetries:3})})
 await start()
 const call=async(path,body,token,lib=env.current.id,signal)=>{
  const response=await fetch(origin+path,{signal,method:body?'POST':'GET',headers:{origin,'content-type':'application/json','x-library':lib,...token&&{authorization:'Bearer '+token}},body:body?JSON.stringify(body):undefined})
  return {status:response.status,...await response.json()}
 }
 const a=await call('/register',{name:'甲方',password:randomUUID()})
 const {revision}=await call('/api',{op:'invite',action:'get'},a.token)
 const {code}=await call('/api',{op:'invite',action:'rotate',revision},a.token)
 const b=await call('/register',{name:'乙方',password:randomUUID(),invite:code})
 assert.ok(a.token&&b.token)
 return {a:a.token,b:b.token,env,call,restart:async()=>{await close();await start()}}
}
test('独立切换：普通成员可用，旧页面写入拒绝，其他成员和重启后的选择不变',async t=>{
 const {a,b,env,call,restart}=await multi(t),[one,two]=env.libraries
 const session=token=>call('/session',null,token)
 const first=await session(b);assert.equal(first.independentLibraries,true);assert.equal(first.libraryAdmin,false)
 assert.ok(first.libraries.every(x=>!('path' in x)&&!('root' in x)))
 assert.equal((await call('/switch',{library:two.id},b)).status,200)
 assert.equal((await session(a)).current,one.id);assert.equal((await session(b)).current,two.id)
 assert.equal((await call('/api',{op:'favorite',text:'旧页'},b)).status,412)
 assert.equal((await call('/switch',{library:one.id},b)).status,412)
 assert.equal((await call('/api',{op:'favorite',text:'独立'},b,two.id)).status,200)
 assert.equal((await call('/api',{op:'list'},a)).items.length,0)
 await restart();assert.equal((await session(b)).current,two.id);assert.equal((await session(a)).current,one.id)
 assert.equal((await call('/api',{op:'list'},b,two.id)).items.length,1)
 assert.equal((await call('/switch',{library:two.id},a)).status,200)
 assert.equal((await call('/api',{op:'list'},a,two.id)).items.length,0)
})
test('目录管理：只信直连本机，取消、重复弹窗和选择期间退出都不登记',async t=>{
 const {localManager}=await import('../server/spaces/live.mjs'),bind='127.0.0.1'
 const local=(remoteAddress,headers={})=>localManager({socket:{remoteAddress,localAddress:bind},headers},bind)
 assert.ok(local(bind));assert.ok(!local('127.0.0.2'));assert.ok(!local(bind,{'x-forwarded-for':bind}))
 const ready=Promise.withResolvers(),gate=Promise.withResolvers();let cancel=true
 const {call,a}=await multi(t,{config:{folders:{choose:async()=>{if(cancel)return null;ready.resolve();return gate.promise}}}})
 const open=()=>call('/libraries',{action:'open'},a)
 assert.equal((await open()).cancelled,true);cancel=false
 const pending=open();await ready.promise
 assert.equal((await open()).status,409);await call('/logout',{},a);gate.resolve('invalid')
 assert.equal((await pending).status,401)
})
test('切库不取消原库聊天与收录，不串历史，不阻塞其他库的移除', {timeout:10000},async t=>{
 const ready=Promise.withResolvers(),gate=Promise.withResolvers();t.after(()=>gate.resolve())
 const {call,a,b,env}=await multi(t,{chat:()=>createPiChat({models:['mock'],provider:'offline',open:async()=>({model:{}}),buildTools:()=>[],run:async()=>{
  ready.resolve();await gate.promise;return {text:'原库回答',leaf:'a',entries:[{id:'a',parentId:null}]}
 }}),config:{analyze:async()=>{await gate.promise;return {terms:[{title:'雾',text:'mist',quote:'雾',visualRole:'柔化远景',browseCategory:'场景'}]}}}})
 const [one,two]=env.libraries,api=(lib,op,action,args={})=>call('/api',{op,action,...args},b,lib.id)
 const reply=await api(one,'chat','send',{text:'原库问题',notice:'["offline","mock",4,"term-role"]'});assert.ok(reply.session);await ready.promise
 assert.equal((await api(one,'smart','texts',{group:'first',texts:['雾景'],auto:true})).status,200)
 assert.equal((await call('/switch',{library:two.id},b)).status,200)
 assert.equal((await api(two,'chat','list')).sessions.length,0);assert.equal((await api(two,'smart','list')).jobs.length,0)
 await call('/switch',{library:one.id},b,two.id)
 const remove=await call('/libraries',{action:'remove',id:two.id},a)
 gate.resolve();assert.equal(remove.status,200)
 for(let i=0;i<30;i++){
  const history=await api(one,'chat','list',{sessionId:reply.session.id}),jobs=await api(one,'smart','list')
  if(JSON.stringify(history).includes('原库回答')&&jobs.jobs[0]?.state==='done')return
 }
 assert.fail('后台任务未返回原库')
})
test('附件暂存绑定账号和库，上传中不可移除原库',async t=>{
 const {call,a,b,env}=await multi(t),[one,two]=env.libraries
 await call('/switch',{library:two.id},b)
 const chunk={op:'uploadBook',offset:0,name:'模拟.xlsx',size:2,data:'YQ=='}
 const {uploadId}=await call('/api',chunk,b,two.id);assert.ok(uploadId)
 const rest={...chunk,offset:1,uploadId}
 await call('/switch',{library:one.id},b,two.id)
 assert.equal((await call('/api',rest,b)).status,409)
 assert.equal((await call('/libraries',{action:'remove',id:two.id},a)).status,409)
 await call('/switch',{library:two.id},a);assert.equal((await call('/api',rest,a,two.id)).status,409)
 await call('/switch',{library:two.id},b);assert.equal((await call('/api',rest,b,two.id)).offset,2)
})
test('隐藏原默认库后，没有保存选择的旧页面也必须收到切库保护',async t=>{
 const {call,a,b,env}=await multi(t),[one,two]=env.libraries
 await call('/switch',{library:two.id},a)
 assert.equal((await call('/libraries',{action:'remove',id:one.id},a,two.id)).status,200)
 assert.equal((await call('/api',{op:'favorite',text:'不应写入'},b)).status,412)
 assert.equal((await call('/session',null,b)).current,two.id)
})
test('分库收录仍共享全站两个执行槽',async t=>{
 const gate=Promise.withResolvers();let starts=0
 const {call,a,env}=await multi(t,{config:{analyze:async()=>{starts++;await gate.promise;return {terms:[]}}}})
 const [one,two]=env.libraries
 const add=(lib,texts)=>call('/api',{op:'smart',action:'texts',auto:true,texts,group:'batch'},a,lib.id)
 try{
  await add(one,['第一条','第二条']);await call('/switch',{library:two.id},a);await add(two,['第三条']);assert.equal(starts,2)
 }finally{gate.resolve()}
 await new Promise(r=>setImmediate(r));assert.equal(starts,3)
})
test('创建预览不写盘，确认只接受当前登录的一次性凭据，拒绝替换路径和同名覆盖',async t=>{
 const parent=mkdtempSync(join(tmpdir(),'xk-extra-'));t.after(()=>rmSync(parent,{recursive:true,force:true}))
 let verified=0
 const {a,b,call}=await multi(t,{config:{folders:{choose:async action=>{assert.equal(action,'create');return parent},verify:async root=>{assert.equal(root,parent);verified++}}}})
 const manage=(action,args={},user=a)=>call('/libraries',{action,...args},user)
 const name='预览',path=join(parent,name)
 assert.equal((await manage('create',{name})).status,409);assert.ok(!existsSync(path))
 assert.equal((await manage('preview',{name},b)).status,403)
 const {preview}=await manage('preview',{name});assert.equal(preview.path,path);assert.equal(preview.name,name);assert.ok(!existsSync(path))
 const ticket=preview.ticket
 assert.equal((await manage('create',{ticket,name:'替换'})).status,409)
 assert.equal((await manage('create',{ticket,root:parent})).status,409)
 assert.equal((await manage('create',{ticket},b)).status,403)
 mkdirSync(path);assert.equal((await manage('create',{ticket})).status,409);assert.ok(!existsSync(join(path,'.spaces.json')))
 const next=(await manage('preview',{name:'另一个'})).preview
 assert.equal((await manage('create',{ticket:next.ticket})).status,200);assert.equal(verified,2)
 assert.equal((await manage('create',{ticket:next.ticket})).status,409);assert.equal(verified,2)
})
test('切库后旧预览失效，确认复核期间退出不创建',async t=>{
 const parent=mkdtempSync(join(tmpdir(),'xk-extra-'));t.after(()=>rmSync(parent,{recursive:true,force:true}))
 const started=Promise.withResolvers(),gate=Promise.withResolvers()
 const {a,call,env}=await multi(t,{config:{folders:{choose:async()=>parent,verify:async()=>{started.resolve();await gate.promise}}}})
 const name='确认前退出',preview=async()=>(await call('/libraries',{action:'preview',name},a)).preview
 const [one,two]=env.libraries,old=await preview()
 await call('/switch',{library:two.id},a);await call('/switch',{library:one.id},a,two.id)
 assert.equal((await call('/libraries',{action:'create',ticket:old.ticket},a)).status,409)
 const next=await preview(),pending=call('/libraries',{action:'create',ticket:next.ticket},a)
 await started.promise;await call('/logout',{},a);gate.resolve();assert.equal((await pending).status,401)
 assert.equal(existsSync(join(parent,name)),false)
})
test('独立取消只关闭匹配窗口，收到回执即可重选',{timeout:8000},async t=>{
 const ready=Promise.withResolvers(),requestId=randomUUID().replaceAll('-','');let count=0
 const {a,call}=await multi(t,{config:{folders:{choose:async(action,signal)=>{
  if(++count>1)return null
  ready.resolve();return new Promise(resolve=>signal.addEventListener('abort',()=>resolve(null)))
 }}}})
 const send=(action,id=requestId)=>call('/libraries',{action,requestId:id},a)
 const pending=send('open');const first=await Promise.race([pending,ready.promise]);assert.equal(first,undefined)
 assert.equal((await send('cancel','0'.repeat(32))).status,409)
 assert.equal((await send('cancel')).cancelled,true);assert.equal((await send('open')).cancelled,true)
 assert.equal((await pending).cancelled,true);assert.equal(count,2)
})
test('取消目录等待会终止选择器，迟到的选择不再使用',{timeout:10000},async t=>{
 const ready=Promise.withResolvers(),ended=Promise.withResolvers(),controller=new AbortController()
 const {a,call}=await multi(t,{config:{folders:{choose:async(action,signal)=>{
  ready.resolve(signal);if(!signal)return null
  return new Promise(resolve=>signal.addEventListener('abort',()=>{resolve(null);ended.resolve()}))
 }}}})
 const pending=call('/libraries',{action:'open'},a,undefined,controller.signal)
 assert.ok(await ready.promise);controller.abort();await assert.rejects(pending,{name:'AbortError'});await ended.promise
 assert.equal((await call('/libraries',{action:'list'},a)).libraries.length,2)
})
test('外盘短暂离线后仅保存原任务结果，不重发模型请求',{timeout:8000},async t=>{
 const parent=mkdtempSync(join(tmpdir(),'xk-extra-'));t.after(()=>rmSync(parent,{recursive:true,force:true}))
 const gate=Promise.withResolvers();let calls=0
 const {a,call}=await multi(t,{config:{folders:{choose:async()=>parent},analyze:async()=>{calls++;await gate.promise;return {terms:[]}}}})
 const {preview}=await call('/libraries',{action:'preview',name:'临时盘'},a)
 const {id,path}= (await call('/libraries',{action:'create',ticket:preview.ticket},a)).libraries.at(-1)
 await call('/switch',{library:id},a)
 const smart=action=>call('/api',{op:'smart',action,auto:true,texts:['本次任务'],group:'disk'},a,id)
 await smart('texts');assert.equal(path,join(parent,'临时盘'));const detached=join(parent,'detached')
 renameSync(path,detached);gate.resolve();await new Promise(r=>setImmediate(r))
 assert.equal((await call('/libraries',{action:'list'},a,id)).libraries.at(-1).offline,true)
 renameSync(detached,path)
 await new Promise(r=>setTimeout(r,450));assert.equal((await smart('list')).jobs[0].state,'done');assert.equal(calls,1)
})
test('目录管理：仅本机管理员能选目录；不接受网页路径，登记不切库，移除不删文件',async t=>{
 const parent=mkdtempSync(join(tmpdir(),'xk-extra-'));t.after(()=>rmSync(parent,{recursive:true,force:true}))
 let calls=0,dir=parent,revealed
 const {a,b,call,env,restart}=await multi(t,{config:{folders:{choose:async()=>{calls++;return dir},reveal:async path=>{revealed=path}}}})
 const manage=(action,args={},token=a)=>call('/libraries',{action,...args},token)
 assert.equal((await manage('create',{name:'示例'},b)).status,403)
 assert.notEqual((await manage('open',{root:parent})).status,200);assert.equal(calls,0)
 const {preview}=await manage('preview',{name:'新方案'})
 const result=await manage('create',{ticket:preview.ticket});assert.equal(result.status,200);assert.equal(result.current,env.current.id)
 const item=result.libraries.find(l=>l.name==='新方案');assert.equal(item.path,join(parent,'新方案'));assert.equal(calls,1)
 assert.equal((await manage('reveal',{id:item.id})).status,200);assert.equal(revealed,item.path)
 const list=await manage('list',{},b);assert.equal(list.libraries.length,3);assert.ok(list.libraries.every(l=>!l.path&&!l.root))
 assert.equal((await manage('rename',{id:item.id,name:'新名称'})).status,200)
 await restart();assert.equal((await manage('list')).libraries.find(l=>l.id===item.id).name,'新名称')
 assert.equal((await call('/switch',{library:item.id},b)).status,200)
 assert.equal((await call('/api',{op:'favorite',text:'新库内容'},b,item.id)).status,200)
 assert.equal((await manage('remove',{id:item.id})).status,200)
 assert.equal((await call('/api',{op:'list'},b,item.id)).status,412)
 dir=item.path;assert.equal((await manage('open')).status,200)
 assert.equal((await call('/switch',{library:item.id},b)).status,200)
 assert.equal((await call('/api',{op:'list'},b,item.id)).items[0].text,'新库内容')
})

async function local(t){
 const root=mkdtempSync(join(tmpdir(),'swc-pi711-')),config={base:join(root,'swc-pi711'),port:0}
 const env=init711(config);env.siteId=env.current.id
 const chat=createPiChat({models:[],run:assert.fail})
 const server=await serveLibrary({...config,release:true},env,chat,true)
 t.after(async()=>{await new Promise(r=>server.close(r));rmSync(root,{recursive:true,force:true})})
 const origin='http://127.0.0.1:'+server.address().port
 const call=(path,body,token,headers)=>fetch(origin+path,{method:body?'POST':'GET',headers:{origin,'content-type':'application/json','x-library':env.current.id,...token&&{authorization:'Bearer '+token},...headers},body:body?JSON.stringify(body):undefined})
 return {call,env}
}
test('新版首次建号仅限本机，后续成员自行持码注册，不能越权',async t=>{
 const {call,env}=await local(t)
 const page=await call('/')
 assert.match(page.headers.get('content-security-policy'),/frame-ancestors chrome-extension:\/\/liaichnoocimilefilmcambpdhllcjhd/)
 const html=await page.text();assert.match(html,/data-bootstrap/);assert.match(html,new RegExp('data-site="'+env.siteId+'"'));assert.doesNotMatch(html,/测试侧栏/)
 const a={name:'管理员甲',password:randomUUID()},b={name:'成员乙',password:randomUUID()}
 const {token}=await (await call('/register',a)).json();assert.ok(token)
 assert.doesNotMatch(await (await call('/')).text(),/data-bootstrap/)
 assert.equal((await call('/register',b)).status,403)
 const add={op:'invite',action:'get'}
 assert.equal((await call('/api',add)).status,401)
 assert.equal((await call('/api',add,token,{'x-library':'wrong'})).status,412)
 assert.equal((await call('/api',add,token,{origin:'http://example.org'})).status,403)
 assert.equal((await call('/api',{op:'addMember',...b},token)).status,403)
 const {revision}=await (await call('/api',add,token)).json()
 const {code}=await (await call('/api',{op:'invite',action:'rotate',revision},token)).json()
 assert.equal((await call('/register',{...b,invite:code,admin:true})).status,200)
 const session=await (await call('/session',null,token)).json();assert.equal(session.memberAdmin,true);assert.equal(session.access.owner,true)
 const member=await (await call('/login',b)).json();assert.equal(member.user.admin,false)
 assert.equal((await call('/api',{...add,name:'另一人'},member.token)).status,403)
 assert.equal((await call('/handoff',{},token)).status,403)
 assert.equal((await call('/api',{op:'modelAdmin',action:'get'},member.token)).status,403)
 writeFileSync(join(env.runtime,'spaces-identity.json'),'bad')
 assert.equal((await call('/api',{op:'list'},token)).status,409)
 assert.equal((await call('/')).status,200)
})

test('正式侧栏使用独立站点登录键，不沿用旧测试登录，先发送正式握手',async t=>{
 const nodes=new Map(),get=id=>{if(!nodes.has(id))nodes.set(id,{querySelector:()=>get('heading'),replaceChildren(){}});return nodes.get(id)}
 const messages=[],saved=new Map([['swc.7c.session','old']])
 const globals={window:{parent:{postMessage:(...args)=>messages.push(args)},addEventListener(){}},location:{hostname:'127.0.0.1'},
  document:{body:{dataset:{site:'xyz',bootstrap:''}},getElementById:get},localStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)},
  fetch:async(path)=>{assert.equal(path,'/register');return Response.json({token:'new'})}}
 for(const [name,value] of Object.entries(globals)){const old=globalThis[name];globalThis[name]=value;t.after(()=>{if(old===undefined)delete globalThis[name];else globalThis[name]=old})}
 const {enterLive}=await import('../prototype7/live7.mjs?release')
 const pending=enterLive();assert.deepEqual(messages,[[{type:'d7:ready',version:7},'chrome-extension://liaichnoocimilefilmcambpdhllcjhd']])
 assert.match(get('heading').textContent,/管理员/);assert.ok(get('authMode').hidden)
 get('authName').value='模拟';get('authPassword').value=randomUUID();await get('authForm').onsubmit({preventDefault(){}})
 assert.equal((await pending).key,'new');assert.equal(saved.get('swc.7e.session.xyz'),'new');assert.equal(saved.get('swc.7c.session'),'old')
})

test('正式启动路径在新隔离目录使用注入设置，不接触真实模型',async t=>{
 const {config7e,init7e}=await import('../server/spaces/site7e.mjs')
 const {startLive711}=await import('../server/spaces/live711.mjs')
 const root=mkdtempSync(join(tmpdir(),'swc-e7-')),config=config7e(root)
 init7e(config)
 let server
 t.after(async()=>{if(server)await new Promise(r=>server.close(r));rmSync(root,{recursive:true,force:true})})
 server=await startLive711(config,{models:[],analyze:assert.fail,provider:'offline'})
 const origin='http://127.0.0.1:'+server.address().port
 const res=await fetch(origin+'/register',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({name:'隔离管理员',password:randomUUID()})})
 const {token}=await res.json();assert.ok(token)
 const session=await (await fetch(origin+'/session',{headers:{authorization:'Bearer '+token}})).json()
 assert.deepEqual(session.libraries.map(x=>x.name),['团队词库','备用词库']);assert.equal(session.access.owner,true)
})

test('候选包只收运行模块，不带账号、模型配置、原插件和测试站点',async()=>{
 const {allowed,entrypoints}=await import('../scripts/release-e7.mjs')
 for(const file of ['server/spaces/live711.mjs','prototype7/panel.html','server/pi-sdk/skills/term-reuse/SKILL.md','data/categories.json','scripts/worker-e7.mjs'])assert.ok(allowed(file),file)
 for(const file of ['data/terms.json','runtime/users.json','server/pi-sdk/auth.json','extension/manifest.json','scripts/backup.mjs','server/spaces/demo.mjs','prototype7/../runtime/users.json','server/pi-sdk/skills/../../auth.json','server/spaces/vault712.dpapi'])assert.ok(!allowed(file),file)
 assert.equal(Object.keys(entrypoints()).length,4)
 for(const code of Object.values(entrypoints()))assert.doesNotMatch(code,/taskkill|47823|--inherit-vault|\binit\b/i)
})

test('双击入口默认本机，保存的地址与站点绑定，损坏配置不能触发停机',async t=>{
 const {config7e,init7e}=await import('../server/spaces/site7e.mjs')
 const {launch7e}=await import('../scripts/launch-e7.mjs')
 const root=mkdtempSync(join(tmpdir(),'swc-e7-')),config=config7e(root),env=init7e(config)
 let app
 t.after(async()=>{await app?.stop();rmSync(root,{recursive:true,force:true})})
 app=await launch7e(['start','--saved'],config);assert.match(app.origin,/127\.0\.0\.1/)
 const file=join(env.runtime,'address-e7.json')
 writeFileSync(file,JSON.stringify({siteId:'other',address:'127.0.0.1'}))
 await assert.rejects(launch7e(['restart','--saved'],config),/地址/)
 assert.ok((await fetch(app.origin+'/')).ok)
})
