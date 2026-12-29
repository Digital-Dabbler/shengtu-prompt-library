import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {mkdtempSync,rmSync,existsSync,readFileSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {request} from 'node:http'
import {createConnection} from 'node:net'
import {config7e,init7e,site7e} from '../server/spaces/site7e.mjs'
import {control7e,supervise7e} from '../scripts/supervisor-e7.mjs'
import {launch7e} from '../scripts/launch-e7.mjs'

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
test('启动绝不隐式建站；拒绝固定测试端口、任意目录、跨站和公网参数',async t=>{
 const {config,start}=fixture(t,false)
 await assert.rejects(start());assert.ok(!existsSync(config.base))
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
