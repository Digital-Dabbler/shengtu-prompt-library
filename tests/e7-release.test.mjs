import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {init711} from '../server/spaces/site711.mjs'
import {serveLibrary} from '../server/spaces/live.mjs'
import {createPiChat} from '../server/spaces/chat711.mjs'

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
