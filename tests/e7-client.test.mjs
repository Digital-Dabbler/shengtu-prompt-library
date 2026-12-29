import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile,readdir,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {createContext,runInContext} from 'node:vm'
import {pack} from '../scripts/pack-e7.mjs'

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
