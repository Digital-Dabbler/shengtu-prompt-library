import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import {existsSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,renameSync,rmSync,symlinkSync,writeFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {config7e,init7e,inspectRecovered7e,site7e} from '../server/spaces/site7e.mjs'
import {acquire,put} from '../server/spaces/site.mjs'
import {identity} from '../server/spaces/identity.mjs'
import {openDurable} from '../server/spaces/durable.mjs'
import {connect} from '../server/spaces/service.mjs'
import {backup75} from '../scripts/backup-d75.mjs'
import {captureSite} from '../scripts/site-d75.mjs'
import {snapshots} from '../scripts/snapshot-core7.mjs'
import {backup7e,list7e,recover7e,startBackups7e} from '../scripts/backup-e7.mjs'

test('快照去重前先核实登记目录；别名改变不能沿用旧点，外部离线不能沿用旧摘要',async t=>{
 const {site,config}=await fixture(t)
 const rows=site.libraries.map(l=>({...l,builtin:true,offline:false}))
 const catalog={rows:()=>rows,removed:()=>[],check:id=>rows.find(r=>r.id===id)}
 const {fingerprint}=snapshots({testSite:c=>assert.equal(c,config),open:()=>({...site,catalog})})
 const old=fingerprint(config)
 rows[0].name='另一个显示名'
 assert.notEqual(fingerprint(config),old)
 rows.push({id:randomUUID(),name:'移动硬盘',builtin:false,offline:true})
 assert.throws(()=>fingerprint(config),/离线/)
})

test('恢复点不能只登记外部库，即使物理锚点都存在',async t=>{
 const {site,config,parent,a}=await fixture(t)
 const extra=site.catalog.manage({action:'create',name:'外部登记',root:root(t)},a.user.id)
 const env={...site,catalog:{rows:()=>[extra],removed:()=>[],check:site.catalog.check}}
 const snapshot=snapshots({names:site.libraries.map(l=>l.name),open:()=>env,testSite:()=>{},point:()=>{},restoreCatalog:()=>{}})
 assert.throws(()=>snapshot.captureSite(config,join(parent,'invalid-point')),/内置库/)
 assert.ok(!existsSync(join(parent,'invalid-point')))
})

function root(t){
 const parent=mkdtempSync(join(tmpdir(),'swc-e7-'))
 t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:3}))
 return parent
}
async function fixture(t){
 const parent=root(t),config=config7e(parent),site=await init7e(config,{names:['团队词库','备用词库']}),auth=identity(site.runtime)
 const a=await auth.register('本机管理',randomUUID()),password=randomUUID(),b=await auth.register('第二成员',password)
 site.sealAdmin(a.user)
 for(const lib of site.libraries)put(join(lib.root,'.c71-owner.json'),{owner:a.user.id})
 const save=connect(openDurable(site.current.root),b.user.id,a.user.id,'person',undefined,{integrated:true})
 save({op:'favorite',text:'只有成员能看到的海风'})
 // 默认只有一个内置库；多库备份用例用外部库补第二个。
 return {parent,config,site,auth,password,a,b,save,dir:join(parent,'backups')}
}

test('未标注内置编号的历史双库快照按原格式校验，兼容外部登记',async t=>{
 const {createHash}=await import('node:crypto'),hash=s=>createHash('sha256').update(s).digest('hex')
 const {site,config,parent,a}=await fixture(t)
 const snap=snapshots({names:['团队词库','备用词库'],archive:'swc-e7-backup-1',open:site7e,testSite:()=>{},point:()=>{},restoreCatalog:()=>{}})
 for(const external of [false,true]){
  if(external)site.catalog.manage({action:'create',name:'其他库',root:root(t)},a.user.id)
  const dir=join(parent,randomUUID());snap.captureSite(config,dir)
  const file=join(dir,'site.json'),{anchors,checksum,...index}=JSON.parse(readFileSync(file))
  const manifests=index.ids.map(id=>hash(readFileSync(join(dir,'libraries',id,'manifest.json'))))
  const data=JSON.parse(readFileSync(join(dir,'runtime','spaces-identity.json')))
  put(file,{...index,checksum:hash(JSON.stringify([index,manifests,data]))})
  assert.deepEqual(snap.verifySite(dir).ids,index.ids)
  put(file,{...index,checksum});assert.throws(()=>snap.verifySite(dir))
 }
})
test('多库恢复点保留别名、排序与隐藏状态，兼容既有双库点和独立单库编号',async t=>{
 const {site,config,a,b,dir,parent}=await fixture(t),[first,second]=site.libraries
 const old=backup7e(config)
 const manage=op=>site.catalog.manage(op,a.user.id)
 const extra=manage({action:'create',name:'外部资料',root:root(t)})
 const added=backup7e(config)
 assert.ok(added.created)
 manage({action:'rename',id:first.id,name:'内置别名'})
 const renamed=backup7e(config)
 assert.ok(renamed.created)
 const other=manage({action:'create',name:'另一外部库',root:root(t)})
 assert.ok(backup7e(config).created)
 manage({action:'reorder',ids:[other.id,first.id,second.id,extra.id]})
 assert.ok(backup7e(config).created)
 manage({action:'remove',id:second.id})
 manage({action:'rename',id:extra.id,name:'外部别名'})
 const point=backup7e(config)
 assert.ok(point.created)
 assert.equal(backup7e(config).created,false)
 connect(openDurable(extra.root),b.user.id,a.user.id,'person',undefined,{integrated:true})({op:'favorite',text:'外库独有'})
 const saved=backup7e(config)
 assert.ok(saved.created)
 for(const key of readdirSync(join(dir,'objects')))assert.ok(!readFileSync(join(dir,'objects',key)).includes(JSON.stringify(extra.root)))
 manage({action:'remove',id:extra.id})
 const readId=number=>JSON.parse(readFileSync(join(recover7e(config,saved.id,number).target,'.c71-library.json'))).id
 assert.equal(readId(2),second.id);assert.equal(readId(3),other.id);assert.equal(readId(4),extra.id)
 assert.throws(()=>recover7e(config,old.id,3));assert.throws(()=>recover7e(config,saved.id,5))
 const original=inspectRecovered7e(config,recover7e(config,old.id).target)
 assert.deepEqual(original.catalog.rows().map(r=>r.name),['团队词库','备用词库'])
 renameSync(config.base,join(parent,'lost-site'))
 const {target}=recover7e(config,saved.id),copy=inspectRecovered7e(config,target)
 assert.deepEqual(copy.libraries.map(r=>r.id),[first.id,second.id])
 assert.deepEqual(copy.catalog.rows().map(r=>[r.id,r.name]),[[other.id,'另一外部库'],[first.id,'内置别名'],[extra.id,'外部别名']])
 const restored=copy.catalog.check(extra.id)
 assert.equal(restored.root,join(target,'external',extra.id))
 assert.equal(connect(openDurable(restored.root),b.user.id,null)({op:'list'}).items[0].text,'外库独有')
 assert.ok(existsSync(extra.root))
})

test('首次成功的登记快照才升级索引，旧点保留，回到默认显示也不降级',async t=>{
 const {config,site,a,dir}=await fixture(t),first=site.libraries[0]
 const format=()=>JSON.parse(readFileSync(join(dir,'index.json'))).format
 const old=backup7e(config)
 assert.equal(format(),'e7-index-1')
 const rename=name=>site.catalog.manage({action:'rename',id:first.id,name},a.user.id)
 rename('临时别名')
 assert.equal(format(),'e7-index-1')
 const release=acquire(site)
 try{
  const job=startBackups7e(config)
  try{
   assert.equal(format(),'e7-index-2')
   assert.equal(job.manual().created,false)
   assert.equal(format(),'e7-index-2')
  }finally{job.stop()}
 }finally{release()}
 rename(first.name)
 assert.ok(backup7e(config).created)
 assert.equal(format(),'e7-index-2')
 assert.ok(recover7e(config,old.id).older)
})

test('副本保留隐藏库身份和别名，隐藏外部库不写原址也不创建空库',async t=>{
 const {config,site,a,dir}=await fixture(t),second=site.libraries[1]
 const manage=op=>site.catalog.manage(op,a.user.id)
 manage({action:'rename',id:second.id,name:'备用别名'})
 manage({action:'remove',id:second.id})
 backup7e(config)
 const external=manage({action:'create',name:'已移除的资料',root:root(t)})
 manage({action:'rename',id:external.id,name:'资料别名'})
 manage({action:'remove',id:external.id})
 const saved=backup7e(config)
 assert.ok(saved.created,'仅移除记录变化也要另建恢复点')
 for(const key of readdirSync(join(dir,'objects')))assert.ok(!readFileSync(join(dir,'objects',key)).includes(JSON.stringify(external.root)))
 const {target}=recover7e(config,saved.id),copy=inspectRecovered7e(config,target)
 const missing=join(target,'external',external.id)
 assert.deepEqual(copy.catalog.removed().map(({id,name,root})=>[id,name,root]),[
  [second.id,'备用别名',copy.libraries[1].root],[external.id,'资料别名',missing]
 ])
 assert.ok(existsSync(copy.libraries[1].root)&&!existsSync(missing)&&existsSync(external.root))
 assert.deepEqual(JSON.parse(readFileSync(join(copy.runtime,'library-required.json'))),{format:1,siteId:site.siteId})
})

test('已启用的登记清单消失后，自动和手动均不改写索引，仍可恢复旧点',async t=>{
 const {config,site,a,dir,save}=await fixture(t)
 site.catalog.manage({action:'create',name:'完整库',root:root(t)},a.user.id)
 t.mock.timers.enable({apis:['setInterval']})
 const release=acquire(site),warn=t.mock.method(console,'warn',()=>{})
 try{
  const job=startBackups7e(config)
  try{
   const index=readFileSync(join(dir,'index.json'))
   renameSync(join(site.runtime,'libraries.json'),join(site.runtime,'lost.json'))
   save({op:'favorite',text:'清单丢失期间的变更'})
   t.mock.timers.tick(4*3600000)
   assert.deepEqual(readFileSync(join(dir,'index.json')),index)
   assert.ok(warn.mock.callCount()>0)
   assert.throws(job.manual)
  }finally{job.stop()}
 }finally{release()}
 const index=readFileSync(join(dir,'index.json'))
 assert.throws(()=>backup7e(config))
 assert.deepEqual(readFileSync(join(dir,'index.json')),index)
 const [point]=list7e(config)
 assert.equal(point.pinned,false)
 assert.equal(inspectRecovered7e(config,recover7e(config,point.id).target).catalog.rows().length,3)
})

test('离线外部库不阻断启动或已有恢复，自动及手动备份均不得发布缺库快照',async t=>{
 const {config,site,a,dir,save}=await fixture(t)
 const extra=site.catalog.manage({action:'create',name:'可拔插库',root:root(t)},a.user.id)
 const saved=backup7e(config),index=readFileSync(join(dir,'index.json'))
 renameSync(extra.root,extra.root+'-offline')
 save({op:'favorite',text:'离线期间未备份的修改'})
 assert.throws(()=>backup7e(config),/离线/)
 const release=acquire(site),warn=t.mock.method(console,'warn',()=>{})
 try{
  const job=startBackups7e(config)
  try{
   assert.match(warn.mock.calls[0].arguments.join(' '),/离线/)
   assert.throws(job.manual,/离线/)
   assert.deepEqual(readFileSync(join(dir,'index.json')),index)
   assert.equal(list7e(config).length,1)
   const copy=inspectRecovered7e(config,recover7e(config,saved.id).target)
   assert.ok(copy.catalog.check(extra.id))
   assert.equal(existsSync(extra.root),false)
   renameSync(extra.root+'-offline',extra.root)
   assert.ok(job.manual().created)
  }finally{job.stop()}
 }finally{release()}
})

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
