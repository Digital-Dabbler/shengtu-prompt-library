import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {mkdirSync,mkdtempSync,readdirSync,rmSync,existsSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {dirname,join} from 'node:path'
import {request} from 'node:http'
import {createConnection} from 'node:net'
import {config7e,init7e,site7e} from '../server/spaces/site7e.mjs'
import {control7e,supervise7e} from '../scripts/supervisor-e7.mjs'
import {ensureDependencies,launch7e,nodeNotice,npmEntry,prepare7e} from '../scripts/launch-e7.mjs'

function fixture(t,init=true){
 const dir=mkdtempSync(join(tmpdir(),'swc-e7-')),config=config7e(dir),apps=[]
 if(init)init7e(config)
 t.after(async()=>{
  for(const app of apps)await app.stop()
  assert.equal(dir,join(config.base,'..'))
  rmSync(dir,{recursive:true,force:true,maxRetries:3})
 })
 return {config,async start(){const app=await supervise7e(config);apps.push(app);return app},apps}
}
async function register(app){
 const response=await fetch(app.origin+'/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({name:'本机管理员',password:randomUUID()})})
 assert.equal(response.status,200);return (await response.json()).token
}
test('演练目录启动绝不隐式建站；拒绝固定测试端口、任意目录、跨站和公网参数',async t=>{
 const {config,start}=fixture(t,false)
 await assert.rejects(start());assert.ok(!existsSync(config.base))
  await assert.rejects(launch7e(['start'],config));assert.ok(!existsSync(config.base))
 await launch7e(['init'],config);await assert.rejects(launch7e(['init'],config))
 for(const patch of [{port:57837},{port:47823},{base:config.base+'/..'},{release:false},{lanAddress:'0.0.0.0'},{lanAddress:'8.8.8.8'},{lanAddress:'192\x2e168.1.5'}]){
  await assert.rejects(supervise7e({...config,...patch}))
 }
 for(const args of [['start','localhost'],['restart','--lan'],['init','key'],['stop','x'],['status','x'],['--help']])await assert.rejects(launch7e(args,config))
})

test('控制器仅管理同站进程；可见状态、手动备份、重启和正常结束',async t=>{
 const {config,start,apps}=fixture(t),other=fixture(t)
 assert.equal((await control7e(config,'status')).running,false)
 const app=await start();assert.match(app.origin,/^http:\/\/127\.0\.0\.1:\d+$/)
 await assert.rejects(start(),/正在运行/)
 assert.equal((await control7e(config,'status')).origin,app.origin)
 assert.equal((await control7e(other.config,'stop')).running,false)
 await assert.rejects(control7e(config,'unknown'))
 await assert.rejects(control7e(config,'backup'),/备份/)
 const token=await register(app)
 const result=await control7e(config,'backup');assert.ok(result.id)
 const otherApp=await other.start()
 const fresh=await launch7e(['restart'],config);apps.push(fresh)
 assert.equal((await app.done).reason,'stopped')
 const check=await fetch(fresh.origin+'/session',{headers:{authorization:'Bearer '+token}})
 assert.equal(check.status,200);assert.equal((await check.json()).user.admin,true)
 assert.equal((await control7e(config,'stop')).running,false)
 assert.equal((await control7e(config,'status')).running,false)
 assert.equal((await control7e(other.config,'status')).origin,otherApp.origin)
})

test('忙碌时拒绝停止及重启，错误来源或缺少本机令牌不能控制服务',async t=>{
 const {config,start}=fixture(t),app=await start()
 const file=join(site7e(config).runtime,'control-e7.json'),meta=JSON.parse(readFileSync(file,'utf8'))
 const socket=createConnection(app.channel)
 socket.setEncoding('utf8');await once(socket,'connect')
 socket.write(JSON.stringify({action:'stop',secret:randomUUID()})+'\n')
 const [out]=await once(socket,'data',{signal:AbortSignal.timeout(5000)})
 socket.destroy();assert.equal(JSON.parse(out).ok,false);assert.ok(!out.includes(meta.secret))
 const req=request(app.origin+'/register',{method:'POST',headers:{expect:'100-continue','content-type':'application/json'}})
 req.flushHeaders();await once(req,'continue',{signal:AbortSignal.timeout(5000)})
 try{
  await assert.rejects(control7e(config,'stop'),/进行/)
  await assert.rejects(launch7e(['restart'],config),/进行/)
  assert.equal((await control7e(config,'status')).origin,app.origin)
 }finally{req.end(JSON.stringify({name:'测试管理',password:randomUUID()}))}
 const [res]=await once(req,'response');assert.equal(res.statusCode,200);res.resume()
 writeFileSync(file,'{}');await assert.rejects(control7e(config,'stop'))
 assert.ok((await fetch(app.origin+'/')).ok)
})

test('意外退出后保持原来端口和登录；控制台能停止重新启动的子进程',async t=>{
 const {config,start}=fixture(t),app=await start(),token=await register(app),url=app.origin
 const ready=once(app,'restarted',{signal:AbortSignal.timeout(20000)})
 process.kill(app.pid,'SIGKILL');await ready
 assert.equal(app.origin,url);assert.ok((await fetch(url+'/session',{headers:{authorization:'Bearer '+token}})).ok)
 assert.equal((await control7e(config,'stop')).running,false)
 assert.deepEqual(await app.done,{reason:'stopped',restarts:1})
})

test('复制其他站点的控制记录，甚至替换记录内的站点编号，也不能停止其他站点',async t=>{
 const here=fixture(t),there=fixture(t),one=await here.start(),two=await there.start()
 const file=cfg=>join(site7e(cfg).runtime,'control-e7.json')
 const first=file(here.config),saved=readFileSync(first),other=JSON.parse(readFileSync(file(there.config),'utf8'))
 try{
  for(const info of [other,{...other,siteId:site7e(here.config).siteId}]){
   writeFileSync(first,JSON.stringify(info))
   await assert.rejects(control7e(here.config,'stop'))
   assert.equal((await fetch(one.origin+'/')).status,200)
   assert.equal((await fetch(two.origin+'/')).status,200)
  }
 }finally{writeFileSync(first,saved)}
})

// 正式站点固定落在当前用户的应用数据区；测试改指向临时目录，验证首次准备而不接触真实站点。
function machine(t){
 const saved=process.env.LOCALAPPDATA,env=mkdtempSync(join(tmpdir(),'swc-env-'))
 process.env.LOCALAPPDATA=env
 t.after(()=>{process.env.LOCALAPPDATA=saved;rmSync(env,{recursive:true,force:true,maxRetries:3})})
 const config=config7e()
 assert.equal(config.port,47823)
 return {env,config,home:dirname(config.base)}
}

test('Node 版本与验证版本不符时给出提示，不阻断启动',()=>{
 assert.equal(nodeNotice('24.20.3'),null)
 for(const version of ['26.4.0','18.20.4']){
  const notice=nodeNotice(version)
  assert.match(notice,new RegExp('v'+version.replaceAll('.','\\.')))
  assert.match(notice,/v24\.20/)
 }
})

for(const populated of [false,true])test(`旧双库启动原样保留${populated?'有资料':'空'}备用库和外部登记`,async t=>{
 const {config,env}=machine(t),site=init7e(config,{names:['团队词库','备用词库']})
 const {identity}=await import('../server/spaces/identity.mjs'),{openDurable}=await import('../server/spaces/durable.mjs')
 const {user}=await identity(site.runtime).register('演练管理员',randomUUID());site.sealAdmin(user)
 const spare=site.libraries[1];site.select(spare.id)
 if(populated)openDurable(spare.root).commit({[`members/${user.id}/data/smart.json`]:{auto:false,jobs:[]}})
 const other=site.catalog.manage({action:'create',name:'独立库',root:env},user.id)
 const files=[join(spare.root,'.spaces.json'),join(config.base,'catalog.json'),join(site.runtime,'libraries.json')],before=files.map(f=>readFileSync(f))
 for(let i=0;i<2;i++){
  await prepare7e(config,{deps:false,log:()=>{}})
  const loaded=site7e(config);assert.equal(loaded.current.id,spare.id)
  assert.deepEqual(loaded.catalog.rows().map(l=>l.id),[site.siteId,spare.id,other.id]);assert.deepEqual(files.map(f=>readFileSync(f)),before)
 }
})
test('首次启动自动建立本机站点，之后只校验不重建',async t=>{
 const {config,home}=machine(t)
 assert.ok(!existsSync(home))
 assert.equal(await prepare7e(config,{deps:false,log:()=>{}}),true)
 assert.ok(existsSync(join(home,'.swc-team7-root.json')))
 assert.ok(existsSync(join(config.base,'.swc-team7.json')))
 assert.deepEqual(site7e(config).libraries.map(l=>l.name),['团队词库'])
 const before=readFileSync(join(config.base,'catalog.json'),'utf8')
 assert.equal(await prepare7e(config,{deps:false,log:()=>{}}),true)
 assert.equal(readFileSync(join(config.base,'catalog.json'),'utf8'),before)
})

test('建站中断的半成品改名保留后重建，已有站点的损坏不会被删除',async t=>{
 const {config,home,env}=machine(t)
 mkdirSync(join(config.base,'runtime'),{recursive:true})
 await prepare7e(config,{deps:false,log:()=>{}})
 assert.ok(existsSync(join(home,'.swc-team7-root.json')))
 assert.ok(readdirSync(env).some(name=>name.startsWith('swc-team7.broken-')))
 rmSync(join(config.base,'catalog.json'))
 await assert.rejects(prepare7e(config,{deps:false,log:()=>{}}))
 assert.ok(existsSync(join(config.base,'.swc-team7.json')))
 assert.equal(readdirSync(env).filter(name=>name.startsWith('swc-team7.broken-')).length,1)
})

test('运行依赖只在缺失时安装，安装命令走 node 而不是会失败的 npm.cmd',async t=>{
 const {execFileSync}=await import('node:child_process')
 const dir=mkdtempSync(join(tmpdir(),'swc-deps-'))
 t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:3}))
 const base=join(dir,'server','pi-sdk'),marker=join(base,'node_modules','@earendil-works','pi-coding-agent','package.json')
 const entry=npmEntry()
 assert.equal(entry.file,process.execPath)
 assert.match(entry.args[0],/npm-cli\.js$/)
 assert.match(execFileSync(entry.file,[...entry.args,'--version'],{stdio:'pipe'}).toString().trim(),/^\d+\.\d+\.\d+/)
 const calls=[],install=(cmd,args,options)=>{
  calls.push({cmd,args,cwd:options.cwd})
  mkdirSync(dirname(marker),{recursive:true});writeFileSync(marker,'{}')
 }
 assert.equal(await ensureDependencies({base,run:install,log:()=>{}}),true)
 assert.equal(calls.length,1)
 assert.equal(calls[0].cmd,process.execPath)
 assert.deepEqual(calls[0].args.slice(-2),['ci','--ignore-scripts'])
 assert.equal(calls[0].cwd,base)
 assert.equal(await ensureDependencies({base,run:install,log:()=>{}}),false)
 assert.equal(calls.length,1)
 await assert.rejects(ensureDependencies({base:join(dir,'missing'),run:()=>{throw Object.assign(Error('boom'),{status:1})},log:()=>{}}),/安装失败/)
})

test('伪造正式端口也不能在应用数据区外建站',async t=>{
 const {env}=machine(t),outside=mkdtempSync(join(tmpdir(),'swc-out-'))
 t.after(()=>rmSync(outside,{recursive:true,force:true,maxRetries:3}))
 await assert.rejects(prepare7e({base:join(outside,'site'),port:47823,release:true},{deps:false,log:()=>{}}),/应用数据区/)
 assert.ok(!existsSync(join(outside,'site')))
 assert.ok(existsSync(env))
})

test('双击启动自动选本机内网地址，跳过代理和虚拟网卡',async()=>{
 const {detectLanAddress,pickLanAddress}=await import('../scripts/launch-e7.mjs')
 const targets=[{name:'WLAN',address:'192\x2e168.71.69'},{name:'以太网',address:'192\x2e168.71.51'},{name:'tun0',address:'172\x2e19.0.1'}]
 assert.equal(pickLanAddress({probe:'192\x2e168.71.69',targets}),'192\x2e168.71.69')
 assert.equal(pickLanAddress({probe:'172\x2e19.0.1',targets}),'192\x2e168.71.51')
 assert.equal(pickLanAddress({targets}),'192\x2e168.71.51')
 assert.equal(pickLanAddress({targets:[{name:'WLAN',address:'192\x2e168.71.69'},{name:'tun0',address:'172\x2e19.0.1'}]}),'192\x2e168.71.69')
 assert.equal(pickLanAddress({targets:[{name:'tun0',address:'172\x2e19.0.1'}]}),null)
 assert.equal(pickLanAddress({targets:[{name:'以太网',address:'8.8.8.8'}]}),null)
 const detected=await detectLanAddress({probe:null,interfaces:{以太网:[{family:'IPv4',internal:false,address:'192\x2e168.71.51'}],回环:[{family:'IPv4',internal:true,address:'127.0.0.1'}]}})
 assert.equal(detected,'192\x2e168.71.51')
 const {hasLocalAddress}=await import('../scripts/launch-e7.mjs'),ifaces={以太网:[{family:'IPv4',internal:false,address:'192\x2e168.71.51'}],回环:[{family:'IPv4',internal:true,address:'127.0.0.1'}]}
 assert.equal(hasLocalAddress('192\x2e168.71.51',ifaces),true)
 assert.equal(hasLocalAddress('127.0.0.1',ifaces),true)
 assert.equal(hasLocalAddress('192\x2e168.71.99',ifaces),false)
})

test('局域网模式同时放行本机回环，公网和其他地址一律拒绝',async()=>{
 const {network7d}=await import('../server/spaces/network7d.mjs')
 const port=47823,host='192\x2e168.71.51:'+port,local='127.0.0.1:'+port
 const req=(fields,peer)=>({method:'GET',url:'/x',headers:{'sec-fetch-site':'same-origin',...fields},socket:{remoteAddress:peer}})
 assert.equal(network7d().listen,'127.0.0.1')
 const lan=network7d({lanAddress:'192\x2e168.71.51'})
 assert.equal(lan.listen,'0.0.0.0');assert.equal(lan.bind,'192\x2e168.71.51')
 assert.equal(lan.accept(req({host,origin:'http://'+host},'192\x2e168.71.66'),port),true)
 assert.equal(lan.accept(req({host:local,origin:'http://'+local},'127.0.0.1'),port),true)
 assert.equal(lan.accept(req({host,origin:'http://'+host},'8.8.8.8'),port),false)
 assert.equal(lan.accept(req({host:'10\x2e0.0.5:'+port,origin:'http://10\x2e0.0.5:'+port},'192\x2e168.71.66'),port),false)
 assert.equal(network7d().accept(req({host,origin:'http://'+host},'192\x2e168.71.66'),port),false)
 for(const value of ['0.0.0.0','8.8.8.8','169.254.1.1'])assert.throws(()=>network7d({lanAddress:value}))
 const {isLocalRequest}=await import('../server/spaces/network7d.mjs')
 for(const address of ['127.0.0.1','::1','::ffff:127.0.0.1'])assert.equal(isLocalRequest({socket:{remoteAddress:address}}),true,address)
 for(const address of ['192\x2e168.71.66','10\x2e0.0.2','8.8.8.8',undefined])assert.equal(isLocalRequest({socket:{remoteAddress:address}}),false,String(address))
 // 本机连自己的内网地址时来源就是该地址，必须算本机；其他成员连同一地址不算。
 assert.equal(isLocalRequest({socket:{remoteAddress:'192\x2e168.71.51'}},'192\x2e168.71.51'),true)
 assert.equal(isLocalRequest({socket:{remoteAddress:'192\x2e168.71.66'}},'192\x2e168.71.51'),false)
})

test('换网络后自动跟随主用网卡，手动指定的地址不会被改写',async()=>{
 const {resolveAddress}=await import('../scripts/launch-e7.mjs')
 const local=address=>['192\x2e168.71.51','192\x2e168.71.69','127.0.0.1'].includes(address)
 const old='192\x2e168.71.51',next='10\x2e0.0.8'
 // 自动记录的地址跟着当前主用网卡变
 assert.equal(resolveAddress({saved:{address:old,auto:true},detected:next,local}),next)
 // 旧地址还在、但主用网卡换了，同样跟着变
 assert.equal(resolveAddress({saved:{address:old,auto:true},detected:'192\x2e168.71.69',local}),'192\x2e168.71.69')
 // 手动指定过的地址保持不动
 assert.equal(resolveAddress({saved:{address:old,auto:false},detected:next,local}),old)
 // 检测不到时退回保存地址，再退回本机
 assert.equal(resolveAddress({saved:{address:old,auto:true},detected:null,local}),old)
 assert.equal(resolveAddress({saved:{address:'10\x2e9.9.9',auto:true},detected:null,local}),'127.0.0.1')
 assert.equal(resolveAddress({saved:null,detected:null,local}),'127.0.0.1')
})
