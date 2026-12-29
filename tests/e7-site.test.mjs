import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,randomBytes} from 'node:crypto'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,renameSync,readdirSync,rmSync,existsSync,symlinkSync,linkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {config7e,init7e,site7e,backupRoot7e,inspectRecovered7e} from '../server/spaces/site7e.mjs'
import {put,readJson} from '../server/spaces/site.mjs'
import {site711} from '../server/spaces/site711.mjs'
import {identity} from '../server/spaces/identity.mjs'

function fixture(t){
 const parent=mkdtempSync(join(tmpdir(),'swc-e7-'))
 t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:3}))
 const config=config7e(parent)
 return {config,parent,base:config.base}
}
function source(parent){
 const dir=join(parent,'swc-pi711'),runtime=join(dir,'runtime')
 mkdirSync(dir);mkdirSync(runtime)
 put(join(dir,'.swc-pi711.json'),{format:'swc-pi711-1'})
 const bytes=randomBytes(128),file=join(runtime,'vault712.dpapi')
 writeFileSync(file,bytes);writeFileSync(join(runtime,'spaces-identity.json'),'不应被复制')
 return {file,bytes,runtime}
}

test('7E 初始化与打开分开，双空库各自独立、切库不改变站点编号',t=>{
 const {parent,base,config}=fixture(t)
 assert.deepEqual(config,{base:join(parent,'site'),port:0,release:true})
 assert.throws(()=>site7e(config));assert.throws(()=>backupRoot7e(config))
 const env=init7e(config)
 assert.equal(backupRoot7e(config),parent);assert.equal(env.defaultAdminOwner,true)
 assert.deepEqual(env.libraries.map(l=>l.name),['团队词库','备用词库'])
 assert.deepEqual(readdirSync(env.runtime),[])
 for(const lib of env.libraries)assert.deepEqual(readJson(join(lib.root,'.spaces.json')).files,{})
 assert.throws(()=>init7e(config));assert.throws(()=>site711(config))
 const second=env.libraries[1].id
 assert.throws(()=>env.select(randomUUID()));env.select(second)
 assert.equal(site7e(config).current.id,second);assert.equal(site7e(config).siteId,env.siteId)
 assert.notEqual(init7e(fixture(t).config).siteId,env.siteId)
 renameSync(base,base+'-lost');assert.throws(()=>site7e(config));assert.throws(()=>init7e(config))
 assert.equal(backupRoot7e(config),parent)
})

test('7E 首位管理员封存后账号缺失或被另一站点替换时拒绝重新开放注册',async t=>{
 const {config}=fixture(t),env=init7e(config)
 const auth=identity(env.runtime),{user}=await auth.register('甲方',randomUUID())
 assert.throws(()=>env.sealAdmin({...user,id:randomUUID()}))
 env.sealAdmin(user);env.sealAdmin(user);assert.equal(site7e(config).siteId,env.siteId)
 const file=join(env.runtime,'spaces-identity.json')
 renameSync(file,file+'.lost');assert.throws(()=>site7e(config),/账号/)
 await auth.register('乙方',randomUUID());assert.throws(()=>site7e(config),/账号/)
})

test('7E 默认不读旧配置；显式继承仅带模拟保险箱，隔离旧账号及旧库',t=>{
 const a=fixture(t);source(a.parent)
 assert.deepEqual(readdirSync(init7e(a.config).runtime),[])
 const b=fixture(t),{bytes,file}=source(b.parent),env=init7e(b.config,{inheritVault:true})
 assert.deepEqual(readdirSync(env.runtime),['vault712.dpapi']);assert.deepEqual(identity(env.runtime).users(),[])
 const dest=join(env.runtime,'vault712.dpapi')
 assert.ok(readFileSync(dest).equals(bytes));writeFileSync(dest,'changed');assert.ok(readFileSync(file).equals(bytes))
})

test('7E 拒绝越界端口、混用标记、目录链接和可疑配置源，不留下可启动目录',t=>{
 const {parent,config}=fixture(t)
 for(const bad of [{port:47823},{release:false},{base:join(parent,'swc-pi711')},{base:join(parent,'site','..','other')}])assert.throws(()=>init7e({...config,...bad}))
 writeFileSync(join(parent,'.d74'),'offline-74');assert.throws(()=>init7e(config))
 const b=fixture(t),c=fixture(t),{file}=source(b.parent)
 linkSync(file,join(c.parent,'linked'));assert.throws(()=>init7e(b.config,{inheritVault:true}));assert.ok(!existsSync(b.base))
 const d=fixture(t);symlinkSync(c.parent,d.base,'junction');assert.throws(()=>init7e(d.config));assert.throws(()=>site7e(d.config))
 const e=fixture(t);assert.throws(()=>init7e(e.config,{inheritVault:true}));assert.ok(!existsSync(e.base))
})

test('7E 备份副本只供检查，不能凭改路径直接启动或覆盖原站点',async t=>{
 const {parent,config,base}=fixture(t),env=init7e(config)
 const {user}=await identity(env.runtime).register('测试',randomUUID());env.sealAdmin(user)
 const copy=join(parent,'recovered-'+randomUUID());mkdirSync(copy)
 const other=join(copy,'site');renameSync(base,other)
 assert.equal(inspectRecovered7e(config,other).siteId,env.siteId)
 assert.throws(()=>site7e({...config,base:other}));assert.throws(()=>inspectRecovered7e(config,base))
 const marker=join(other,'.swc-team7.json'),stamp=readJson(marker)
 stamp.ids.reverse();put(marker,stamp);assert.throws(()=>inspectRecovered7e(config,other))
})

test('7E 演练和正式父标记不可混用；运行区若被替换为链接则拒绝读取',t=>{
 const {parent,config}=fixture(t),other=fixture(t),env=init7e(config)
 const file=join(parent,'.swc-team7-root.json'),prior=readJson(file)
 put(file,{...prior,deployment:'local'});assert.throws(()=>site7e(config));assert.throws(()=>backupRoot7e(config))
 put(file,prior);renameSync(env.runtime,env.runtime+'-old');symlinkSync(other.parent,env.runtime,'junction')
 assert.throws(()=>site7e(config));assert.deepEqual(readdirSync(other.parent),[])
})

test('7E 模拟配置继承不运行外部设置验证，正式路径模拟仅用假目录检查预检失败',t=>{
 const trial=fixture(t);source(trial.parent)
 assert.throws(()=>init7e(trial.config,{inheritVault:true,validateSettings:assert.fail}),/演练/)
 const old=process.env.LOCALAPPDATA,base=mkdtempSync(join(tmpdir(),'e7-local-fixture-'))
 try{
  process.env.LOCALAPPDATA=base
  const config=config7e();source(base)
  assert.throws(()=>init7e(config,{inheritVault:true}),/预检/)
  assert.ok(!existsSync(config.base))
 }finally{
  if(old===undefined)delete process.env.LOCALAPPDATA;else process.env.LOCALAPPDATA=old
  rmSync(base,{recursive:true,force:true,maxRetries:3})
 }
})
