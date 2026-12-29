import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {existsSync,mkdtempSync,readFileSync,readdirSync,renameSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {config7e,init7e,inspectRecovered7e,site7e} from '../server/spaces/site7e.mjs'
import {acquire,put} from '../server/spaces/site.mjs'
import {identity} from '../server/spaces/identity.mjs'
import {openDurable} from '../server/spaces/durable.mjs'
import {connect} from '../server/spaces/service.mjs'
import {backup75} from '../scripts/backup-d75.mjs'
import {captureSite} from '../scripts/site-d75.mjs'
import {backup7e,list7e,recover7e,startBackups7e} from '../scripts/backup-e7.mjs'

function root(t){
 const parent=mkdtempSync(join(tmpdir(),'swc-e7-'))
 t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:3}))
 return parent
}
async function fixture(t){
 const parent=root(t),config=config7e(parent),site=await init7e(config),auth=identity(site.runtime)
 const a=await auth.register('本机管理',randomUUID()),password=randomUUID(),b=await auth.register('第二成员',password)
 site.sealAdmin(a.user)
 for(const lib of site.libraries)put(join(lib.root,'.c71-owner.json'),{owner:a.user.id})
 const save=connect(openDurable(site.current.root),b.user.id,a.user.id,'person',undefined,{integrated:true})
 save({op:'favorite',text:'只有成员能看到的海风'})
 return {parent,config,site,auth,password,a,b,save,dir:join(parent,'backups')}
}

test('正式候选：启动补查、四小时轮换、登录不重复备份、手动固定、隔离旧演练',async t=>{
 const {config,site,auth,b,dir,save,parent}=await fixture(t)
 assert.throws(()=>startBackups7e(config));assert.throws(()=>backup75(config,dir))
 assert.throws(()=>captureSite(config,join(parent,'wrong')))
 const unlock=acquire(site)
 t.mock.timers.enable({apis:['setInterval']})
 try{
  const job=startBackups7e(config),[first]=list7e(config)
  assert.ok(first.id);assert.equal(first.pinned,false)
  auth.verify(b.token);assert.deepEqual(job.manual(),{id:first.id,created:false});assert.ok(list7e(config)[0].pinned)
  assert.throws(()=>backup7e(config));assert.throws(()=>recover7e(config,first.id,1))
  const count=readdirSync(join(dir,'objects')).length
  save({op:'favorite',text:'另一项新内容'});t.mock.timers.tick(4*3600000)
  assert.equal(list7e(config).length,2);assert.ok(readdirSync(join(dir,'objects')).length<2*count)
  job.stop();assert.throws(job.manual)
 }finally{unlock()}
})

test('正式候选：源站丢失也能恢复到新目录，原密码有效、旧登录无效、管理员不能读取他人私有内容',async t=>{
 const {config,site,parent,password,a,b,dir}=await fixture(t)
 const secret=randomUUID();writeFileSync(join(site.runtime,'vault712.dpapi'),secret)
 const {id}=backup7e(config)
 const solo=recover7e(config,id,1)
 assert.equal(connect(openDurable(solo.target),b.user.id,null)({op:'list'}).items.length,1)
 assert.throws(()=>recover7e(config,id,0));assert.throws(()=>recover7e(config,'../'))
 for(const key of readdirSync(join(dir,'objects'))){
  const data=readFileSync(join(dir,'objects',key));assert.ok(!data.includes(secret)&&!data.includes(b.token))
 }
 renameSync(config.base,join(parent,'simulated-loss'))
 const {target}=recover7e(config,id),copy=inspectRecovered7e(config,target)
 assert.equal(existsSync(config.base),false);assert.equal(copy.current.name,'团队词库')
 assert.ok(!existsSync(join(copy.runtime,'vault712.dpapi')))
 const auth=identity(copy.runtime);assert.equal(auth.verify(b.token),null)
 assert.equal((await auth.login(b.user.name,password)).user.id,b.user.id)
 const store=openDurable(copy.current.root)
 assert.equal(connect(store,a.user.id,a.user.id)({op:'list'}).items.length,0)
 assert.equal(connect(store,b.user.id,a.user.id)({op:'list'}).items[0].text,'只有成员能看到的海风')
 assert.throws(()=>site7e({...config,base:target}));assert.throws(()=>recover7e(config,id,1))
})

test('正式候选：拒绝无身份目录、链接、错站点与损坏对象，保留源站及旧索引',async t=>{
 const {config,parent,dir}=await fixture(t),other=root(t)
 assert.throws(()=>list7e({...config,base:join(other,'site')}))
 symlinkSync(other,dir,'junction');assert.throws(()=>backup7e(config));assert.deepEqual(readdirSync(other),[])
 renameSync(dir,join(parent,'old-junction'))
 const {id}=backup7e(config),index=readFileSync(join(dir,'index.json'))
 const objects=join(dir,'objects');writeFileSync(join(objects,readdirSync(objects)[0]),'模拟损坏')
 assert.throws(()=>recover7e(config,id));assert.throws(()=>backup7e(config));assert.ok(site7e(config))
 assert.deepEqual(readFileSync(join(dir,'index.json')),index)
 assert.ok(readdirSync(parent).every(x=>!x.startsWith('recovered-')))
})

test('完整备份目录被挪到另一个同名站点，不能列举、覆盖或还原',async t=>{
 const a=await fixture(t),b=await fixture(t),{id}=backup7e(a.config)
 renameSync(a.dir,b.dir)
 const index=readFileSync(join(b.dir,'index.json'))
 assert.throws(()=>list7e(b.config));assert.throws(()=>recover7e(b.config,id));assert.throws(()=>backup7e(b.config))
 assert.deepEqual(readFileSync(join(b.dir,'index.json')),index)
})

test('空站首次启动不备空库，注册并封存管理员后创建首点；身份标记丢失拒绝读取',async t=>{
 const parent=root(t),config=config7e(parent),env=init7e(config),unlock=acquire(env)
 try{
  const job=startBackups7e(config)
  try{
   assert.ok(!existsSync(join(parent,'backups')))
   const {user}=await identity(env.runtime).register('新任管理',randomUUID())
   env.sealAdmin(user)
   assert.ok(job.manual().created)
   renameSync(join(parent,'.swc-team7-root.json'),join(parent,'lost-marker'))
   assert.throws(()=>list7e(config));assert.throws(job.manual)
  }finally{job.stop()}
 }finally{unlock()}
})
