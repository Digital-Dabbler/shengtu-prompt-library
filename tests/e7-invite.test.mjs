import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,readFileSync,writeFileSync,renameSync,readdirSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {Server} from 'node:net'
import {config7e,init7e,site7e} from '../server/spaces/site7e.mjs'
import {serveLibrary} from '../server/spaces/live.mjs'
import {createPiChat} from '../server/spaces/chat711.mjs'
import {backup7e,recover7e} from '../scripts/backup-e7.mjs'
import {invitations} from '../server/spaces/invite7e.mjs'

const candidate=name=>({name,password:randomUUID()})
async function fixture(t){
 const parent=mkdtempSync(join(tmpdir(),'swc-e7-')),cfg=config7e(parent),env=init7e(cfg)
 let server
 const close=async()=>{if(server?.listening)await new Promise(resolve=>server.close(resolve))}
 t.after(async()=>{await close();rmSync(parent,{recursive:true,force:true,maxRetries:3})})
 async function start(options={}){
  await close()
  server=await serveLibrary({...cfg,...options},site7e(cfg),createPiChat({models:[],run:assert.fail}),true)
  return server
 }
 async function call(path,body,token,status=200){
  const origin='http://127.0.0.1:'+server.address().port
  const res=await fetch(origin+path,{method:body?'POST':'GET',headers:{origin,'content-type':'application/json','x-library':env.current.id,...token&&{authorization:'Bearer '+token}},body:body?JSON.stringify(body):undefined})
  if(status===null)return {status:res.status,body:await res.json()}
  assert.equal(res.status,status);return res.json()
 }
 await start()
 const signup=(name,invite,status)=>call('/register',{...candidate(name),admin:true,invite},null,status)
 const manage=(token,action,revision,status)=>call('/api',{op:'invite',action,revision},token,status)
 return {env,cfg,start,close,call,signup,manage,file:join(env.runtime,'invite-e7.json')}
}

test('初始关闭、管理员独占、换码立即失效、关闭不影响已有身份；重启和同时换码安全',async t=>{
 const {start,call,signup,manage,file}=await fixture(t)
 await signup('误填邀请码','x',403)
 const {token:a,user}=await signup('主管');assert.equal(user.admin,true)
 await signup('未邀请','x',403)
 const initial=await manage(a,'get');assert.equal(initial.enabled,false)
 await manage(a,'rotate',undefined,409)
 const first=await manage(a,'rotate',initial.revision)
 assert.ok(/^[A-Za-z0-9_-]{22}$/.test(first.code));assert.equal(first.enabled,true)
 assert.ok(!readFileSync(file,'utf8').includes(first.code))
 assert.deepEqual(Object.keys(await manage(a,'get')).sort(),['enabled','revision'])
 await signup('无效码',randomUUID(),403)
 const member=await signup('成员甲',first.code);assert.equal(member.user.admin,false)
 const account=await call('/session',null,member.token);assert.ok(!account.memberAdmin&&!account.access.owner&&!account.access.reviewer)
 await manage(member.token,'get',undefined,403);await manage(member.token,'close',first.revision,403)
 await start();assert.equal((await manage(a,'get')).revision,first.revision)
 await signup('成员乙',' '+first.code+' ')
 const race=await Promise.all([manage(a,'rotate',first.revision,null),manage(a,'rotate',first.revision,null)])
 assert.deepEqual(race.map(r=>r.status).sort(),[200,409])
 const next=race.find(r=>r.status===200).body;assert.ok(next.code&&next.code!==first.code)
 await signup('失效码',first.code,403);await signup('成员丙',next.code)
 const closed=await manage(a,'close',next.revision);assert.equal(closed.enabled,false);assert.ok(!closed.code)
 await start();await signup('关闭',next.code,403)
 assert.equal((await call('/session',null,member.token)).user.id,member.user.id)
})

test('连续错码只限制当前来源，窗口结束或换码后恢复，备份不携带邀请信息',async t=>{
 const {env,cfg,signup,manage,file,close}=await fixture(t)
 const {token}=await signup('主管')
 const first=await manage(token,'rotate',(await manage(token,'get')).revision)
 const gate=invitations(env),peer='192\x2e168.1.20'
 let now=Date.now();const clock=t.mock.method(Date,'now',()=>now)
 for(let i=0;i<10;i++)assert.equal(gate.accept('错码',peer),false)
 assert.equal(gate.accept(first.code,peer),false);assert.ok(gate.accept(first.code,'192\x2e168.1.21'))
 now+=60001;assert.ok(gate.accept(first.code,peer))
 for(let i=0;i<10;i++)assert.equal(gate.accept('错码',peer),false)
 const next=gate.manage({action:'rotate',revision:first.revision})
 assert.ok(gate.accept(next.code,peer));clock.mock.restore()
 const {hash}=JSON.parse(readFileSync(file,'utf8'))
 await close()
 const {id}=backup7e(cfg),{target}=recover7e(cfg,id)
 assert.deepEqual(readdirSync(join(target,'runtime')),['spaces-identity.json'])
 const objects=join(cfg.base,'..','backups','objects')
 for(const name of readdirSync(objects)){
  const bytes=readFileSync(join(objects,name))
  assert.ok(!bytes.includes(hash)&&!bytes.includes(next.code)&&!bytes.includes(next.revision))
 }
})

test('错站复制、损坏记录、丢失身份文件均不能放行注册',async t=>{
 const x=await fixture(t),y=await fixture(t)
 const {token}=await x.signup('站点甲');await y.signup('站点乙')
 const {code}=await x.manage(token,'rotate',(await x.manage(token,'get')).revision)
 writeFileSync(y.file,readFileSync(x.file));await y.signup('错站',code,403)
 writeFileSync(y.file,'bad');await y.signup('损坏',code,403)
 renameSync(join(x.env.runtime,'spaces-identity.json'),join(x.env.runtime,'missing'))
 await x.signup('误当首位',code,409)
})

test('仅模拟私网地址与远端请求，首位不得远程注册，普通成员可自助加入且不开放模型管理',async t=>{
 const {start,signup,env}=await fixture(t)
 const lanAddress='192\x2e168.20.30',listen=Server.prototype.listen
 // 局域网模式绑定所有接口，但请求只放行本机与指定地址；测试仍只真监听回环。
 t.mock.method(Server.prototype,'listen',function(port,host){assert.equal(host,'0.0.0.0');return listen.call(this,port,'127.0.0.1')})
 await assert.rejects(start({lanAddress}),/管理员/)
 t.mock.restoreAll();await start();const {token}=await signup('本机管理员')
 t.mock.method(Server.prototype,'listen',function(port,host){assert.equal(host,'0.0.0.0');return listen.call(this,port,'127.0.0.1')})
 const server=await start({lanAddress}),host=lanAddress+':'+server.address().port
 async function call(url,data,auth,status){
  const req={method:data?'POST':'GET',url,headers:{host,origin:'http://'+host,'content-type':'application/json','x-library':env.current.id,authorization:'Bearer '+auth},socket:{remoteAddress:'192\x2e168.20.31'},async *[Symbol.asyncIterator](){yield Buffer.from(JSON.stringify(data))}}
  let result
  await server.listeners('request')[0](req,{setHeader(){},writeHead(n){assert.equal(n,status)},end(value){result=JSON.parse(value)}})
  return result
 }
 const session=await call('/session',null,token,200);assert.ok(session.memberAdmin&&!session.modelAdmin)
 const {revision}=await call('/api',{op:'invite',action:'get'},token,200)
 const {code}=await call('/api',{op:'invite',action:'rotate',revision},token,200)
 await call('/register',candidate('无邀请码'),null,403)
 const member=await call('/register',{...candidate('自助成员'),invite:code,admin:true},null,200)
 assert.ok(member.token&&!member.user.admin)
 await call('/api',{op:'invite',action:'get'},member.token,403)
 await call('/api',{op:'modelAdmin',action:'get'},token,403)
})
