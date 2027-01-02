import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID} from 'node:crypto'
import fs,{cpSync,existsSync,mkdirSync,mkdtempSync,readFileSync,renameSync,rmSync,symlinkSync} from 'node:fs'
import {syncBuiltinESMExports} from 'node:module'
import {join,parse} from 'node:path'
import {tmpdir} from 'node:os'
import {config7e,init7e,inspectRecovered7e,site7e} from '../server/spaces/site7e.mjs'
import {identity} from '../server/spaces/identity.mjs'
import {put,readJson} from '../server/spaces/site.mjs'

async function fixture(t){
 const parent=mkdtempSync(join(tmpdir(),'swc-e7-')),config=config7e(parent)
 t.after(()=>rmSync(parent,{recursive:true,force:true,maxRetries:3}))
 const site=init7e(config,{names:['团队词库','备用词库']}),{user}=await identity(site.runtime).register('演练管理员',randomUUID())
 site.sealAdmin(user)
 const disk=mkdtempSync(join(tmpdir(),'swc-drive-')),root=join(disk,'外置');mkdirSync(root)
 t.after(()=>rmSync(disk,{recursive:true,force:true,maxRetries:3}))
 const manage=(action,props)=>site.catalog.manage({action,...props},user.id)
 return {site,root,manage,user,config}
}

test('创建预览只读且与提交共用权限、位置、重名及占用检查',async t=>{
 const {site,root,user,manage}=await fixture(t),{preview}=site.catalog
 const target=join(root,'新库')
 assert.equal(preview('新库',root,user.id),target)
 assert.ok(!existsSync(target)&&!existsSync(join(site.runtime,'libraries.json')))
 assert.throws(()=>preview('新库',root,randomUUID()),/管理员/)
 assert.throws(()=>preview(site.libraries[0].name,root,user.id),/重复/)
 for(const name of ['NUL','Windows','../外部','\ud800'])assert.throws(()=>preview(name,root,user.id))
 for(const path of [target,site.base,'\\\\host\\share'])assert.throws(()=>preview('新库',path,user.id))
 mkdirSync(target)
 assert.throws(()=>preview('新库',root,user.id),/已存在/)
 assert.throws(()=>manage('create',{root,name:'新库'}),/已存在/)
 assert.ok(!existsSync(join(target,'.c71-library.json')))
})

test('Windows 盘根可只读预览子目录但不能直接登记',{skip:process.platform!=='win32'},async t=>{
 const {site,root,user,manage}=await fixture(t),drive=parse(root).root,name=randomUUID()
 assert.equal(site.catalog.preview(name,drive,user.id),join(drive,name))
 assert.throws(()=>manage('open',{root:drive}),/绝对目录/)
 assert.ok(!existsSync(join(drive,name)))
 // 用临时目录模拟盘根已有旧库，不在真实盘根建文件。
 const data=join(root,'data'),lstat=fs.lstatSync
 mkdirSync(data);put(join(data,'terms.json'),[])
 const mock=t.mock.method(fs,'lstatSync',(path,...options)=>lstat(
  path===join(drive,'data')||path===join(drive,'data','terms.json')?join(root,path.slice(3)):path,...options))
 syncBuiltinESMExports()
 try{assert.throws(()=>site.catalog.preview(name,drive,user.id),/正式库/)}
 finally{mock.mock.restore();syncBuiltinESMExports()}
})

test('旧站只读加载：两内置库身份稳定，旧选择与目录不变',async t=>{
 const {site}=await fixture(t)
 assert.deepEqual(site.catalog.rows(),site.libraries.map(row=>({...row,builtin:true,offline:false})))
 assert.equal(site.catalog.check(site.siteId),site.catalog.rows()[0])
 assert.equal(site.current,site.libraries[0])
 assert.ok(!existsSync(join(site.runtime,'libraries.json')))
 assert.ok(!existsSync(join(site.runtime,'library-required.json')))
})

test('多库一经启用，登记表或启用标记缺失、错站均不能退回旧清单',async t=>{
 const {site,config,manage}=await fixture(t)
 manage('rename',{id:site.siteId,name:'显示名称'})
 const file=join(site.runtime,'libraries.json'),marker=join(site.runtime,'library-required.json')
 renameSync(file,file+'.lost')
 assert.throws(()=>site7e(config),/登记/)
 assert.throws(()=>manage('rename',{id:site.siteId,name:'再次改名'}))
 renameSync(file+'.lost',file)
 assert.deepEqual(readJson(marker),{format:1,siteId:site.siteId})
 renameSync(marker,marker+'.lost');assert.throws(()=>site7e(config),/登记/)
 put(marker,{format:1,siteId:randomUUID()});assert.throws(()=>site7e(config),/登记/)
})

test('已移除库保留身份和别名，查询登记历史不会重新接入外盘',async t=>{
 const {site,root,manage,config}=await fixture(t),[a]=site.catalog.rows()
 const ext=manage('create',{root,name:'外部'})
 manage('rename',{id:ext.id,name:'外部别名'})
 for(const {id} of [a,ext])manage('remove',{id})
 renameSync(ext.root,ext.root+'离线')
 const {catalog}=site7e(config)
 assert.deepEqual(catalog.removed().map(({id,name,builtin})=>({id,name,builtin})),[
  {id:a.id,name:a.name,builtin:true},{id:ext.id,name:'外部别名',builtin:false}
 ])
 assert.throws(()=>catalog.check(ext.id))
 assert.ok(!existsSync(ext.root))
})

test('禁止在站点父目录或其子树建库，拒绝 Windows 设备名变体',async t=>{
 const {site,manage}=await fixture(t),parent=join(site.base,'..'),folder=join(parent,'看似独立')
 mkdirSync(folder)
 for(const root of [folder,parent])assert.throws(()=>manage('create',{root,name:'新库'}))
 for(const name of ['NUL .txt','COM¹','Lpt².图片','COM³','CONIN$','ConOut$.txt','PRN   .log']){
  assert.throws(()=>manage('rename',{id:site.siteId,name}),/名称/)
 }
})

test('恢复副本内的隐藏外部库只保留身份，不能指回原盘或接入已有目录',async t=>{
 const {site,config,root,manage}=await fixture(t),row=manage('create',{root,name:'旧库'})
 manage('remove',{id:row.id})
 const base=join(site.base,'..','recovered-'+randomUUID(),'site'),file=join(base,'runtime','libraries.json')
 cpSync(site.base,base,{recursive:true})
 assert.throws(()=>inspectRecovered7e(config,base),/恢复副本/)
 const data=readJson(file),placeholder=join(base,'external',row.id)
 data.removed[0].root=placeholder;put(file,data)
 const copy=inspectRecovered7e(config,base)
 assert.equal(copy.catalog.removed()[0].root,placeholder)
 assert.ok(!existsSync(placeholder))
 mkdirSync(placeholder,{recursive:true})
 assert.throws(()=>inspectRecovered7e(config,base),/隐藏/)
})

test('只改登记：别名、排序、隐藏和重开不触碰旧目录与选择',async t=>{
 const {site,manage,config}=await fixture(t),[a,b]=site.catalog.rows()
 const file=join(site.base,'catalog.json'),before=readFileSync(file)
 assert.equal(manage('rename',{id:a.id,name:'常用'}),a)
 assert.throws(()=>manage('rename',{id:a.id,name:b.name}))
 assert.throws(()=>manage('reorder',{ids:[b.id,b.id]}))
 manage('reorder',{ids:[b.id,a.id]})
 assert.deepEqual(site7e(config).catalog.rows(),[b,a])
 manage('remove',{id:a.id})
 assert.throws(()=>site.catalog.check(a.id))
 assert.throws(()=>manage('remove',{id:b.id}))
 assert.throws(()=>manage('relocate',{id:b.id,root:a.root}))
 assert.equal(manage('open',{root:a.root}).name,'常用')
 assert.deepEqual(readFileSync(file),before)
 assert.equal(readJson(join(a.root,'.c71-library.json')).name,'团队词库')
})

test('外部库创建、离线、重连与重开，保留目录，不允许移除最后在线库',async t=>{
 const {site,root,manage,user,config}=await fixture(t),[a,b]=site.catalog.rows()
 assert.throws(()=>site.catalog.manage({action:'create',name:'新库',root},randomUUID()))
 const row=manage('create',{root,name:'新库'})
 assert.equal(row.root,join(root,'新库'))
 assert.equal(site.catalog.check(row.id),row)
 assert.equal(readJson(join(row.root,'.c71-owner.json')).owner,user.id)
 assert.equal(readJson(join(row.root,'.spaces.json')).siteId,site.siteId)
 assert.throws(()=>manage('open',{root:row.root}))
 manage('remove',{id:a.id})
 assert.throws(()=>manage('remove',{id:b.id}),/内置/)
 const moved=join(root,'离线');renameSync(row.root,moved)
 assert.throws(()=>site.catalog.check(row.id),/离线/)
 assert.ok(site7e(config).catalog.rows().find(r=>r.id===row.id).offline)
 assert.throws(()=>manage('remove',{id:b.id}))
 assert.equal(manage('relocate',{id:row.id,root:moved}).root,moved)
 manage('remove',{id:row.id})
 assert.ok(existsSync(moved))
 assert.equal(site7e(config).catalog.manage({action:'open',root:moved},user.id).id,row.id)
})

test('拒绝重复、嵌套、链接、备份、系统和不安全名称',async t=>{
 const {site,root,manage}=await fixture(t),row=manage('create',{root,name:'Alpha'})
 const alias=join(root,'链接'),backup=join(root,'backups');mkdirSync(backup)
 symlinkSync(backup,alias,'junction')
 for(const dir of [site.base,site.runtime,row.root,alias,backup,process.cwd()]){
  assert.throws(()=>manage('create',{root:dir,name:'非法'}))
 }
 for(const name of ['alpha','../新库','CON','a:b','a.',' ','x\\y'])assert.throws(()=>manage('create',{root,name}))
 assert.equal(site.catalog.rows().length,3)
 assert.throws(()=>manage('create',{root,name:'Windows'}))
 assert.ok(!existsSync(join(root,'Windows')))
 assert.throws(()=>manage('open',{root:join(root,'不存在')}),error=>!error.message.includes(root))
})

test('同 ID 副本、非本站库、替换身份和祖先目录链接均不得接管原库',async t=>{
 const {site,root,manage}=await fixture(t),other=await fixture(t)
 const {id,root:original}=manage('create',{root,name:'外置'})
 const copy=join(root,'复制');cpSync(original,copy,{recursive:true})
 assert.throws(()=>other.manage('open',{root:original}))
 assert.throws(()=>manage('relocate',{id,root:copy}))
 manage('remove',{id});assert.throws(()=>manage('open',{root:copy}))
 manage('open',{root:original})
 const meta=join(original,'.spaces.json');put(meta,{...readJson(meta),siteId:other.site.siteId})
 assert.throws(()=>site.catalog.check(id))
 const moved=root+'移动';renameSync(root,moved);symlinkSync(moved,root,'junction')
 assert.throws(()=>manage('relocate',{id,root:copy}))
 assert.throws(()=>site.catalog.check(id))
})

test('登记清单被替换或历史记录冲突时拒绝覆盖',async t=>{
 const {site,manage,config}=await fixture(t),[a,b]=site.catalog.rows()
 manage('remove',{id:a.id})
 const file=join(site.runtime,'libraries.json'),saved=readJson(file)
 put(file,{...saved,removed:saved.entries})
 assert.throws(()=>site7e(config))
 assert.throws(()=>manage('rename',{id:b.id,name:'冲突'}))
 assert.equal(b.name,'备用词库')
})
