import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,randomBytes} from 'node:crypto'
import {workspace7} from '../prototype7/workspace7.mjs'

function mock(t,bootstrap=false){
 const nodes=new Map(),calls=[],saved=new Map()
 function get(id){
  if(!nodes.has(id))nodes.set(id,{value:'',querySelector:get,replaceChildren(){},focus(){},select(){}})
  return nodes.get(id)
 }
 const env={window:{addEventListener(){}},location:{hostname:bootstrap?'127.0.0.1':'192\x2e168.1.2'},
  document:{getElementById:get,body:{dataset:{site:'site',...bootstrap&&{bootstrap:''}}}},
  sessionStorage:{getItem:k=>saved.get(k),setItem:(k,v)=>saved.set(k,v)},
  fetch:async(path,opts)=>{
   const body=JSON.parse(opts.body);calls.push({path,body})
   if(body.invite==='invalid')return Response.json({error:'邀请码无效或已关闭'},{status:403})
   return Response.json({token:'session'})
  }}
 for(const [k,v] of Object.entries(env)){
  const old=globalThis[k];globalThis[k]=v;t.after(()=>{if(old===undefined)delete globalThis[k];else globalThis[k]=old})
 }
 get('authName').value='新成员'
 return {get,calls,saved,submit:()=>get('authForm').onsubmit({preventDefault(){}})}
}

test('内网成员可以自己注册，仅提交时带邀请码，成功后仅保留会话',async t=>{
 const {get,calls,saved,submit}=mock(t)
 const {enterLive}=await import('../prototype7/live7.mjs?member')
 const login=enterLive()
 assert.ok(!get('authMode').hidden);assert.match(get('auth7').innerHTML,/邀请码/)
 get('authMode').onclick();assert.equal(get('authInvite').disabled,false)
 const password=randomUUID(),code=randomBytes(16).toString('base64url')
 get('authPassword').value=password;await submit()
 assert.match(get('authError').textContent,/邀请码/);assert.equal(calls.length,0)
 get('authInvite').value='invalid';await submit();assert.match(get('authError').textContent,/无效/)
 assert.equal(get('authPassword').value,'');assert.equal(get('authInvite').value,'')
 get('authPassword').value=password;get('authInvite').value=' '+code+' ';await submit()
 assert.deepEqual(calls.at(-1),{path:'/register',body:{name:'新成员',password,invite:code}})
 assert.equal((await login).key,'session');assert.deepEqual([...saved.values()],['session']);assert.equal(get('authInvite').value,'')
})
test('切回登录清除邀请码和密码，不把邀请码带入登录请求',async t=>{
 const {get,calls,submit}=mock(t)
 const {enterLive}=await import('../prototype7/live7.mjs?login')
 const login=enterLive();get('authMode').onclick()
 get('authInvite').value=randomUUID();get('authPassword').value=randomUUID();get('authMode').onclick()
 assert.equal(get('authInvite').value,'');assert.equal(get('authPassword').value,'');assert.equal(get('authInvite').disabled,true)
 get('authPassword').value=randomUUID();await submit();await login
 assert.equal(calls[0].path,'/login');assert.ok(!('invite' in calls[0].body))
})
test('首次本机建管理员无需邀请码，旧版测试账号注册行为保持独立',async t=>{
 const {get,calls,submit}=mock(t,true)
 const {enterLive}=await import('../prototype7/live7.mjs?first')
 const login=enterLive();assert.ok(get('authMode').hidden);assert.doesNotMatch(get('auth7').innerHTML,/邀请码/)
 get('authPassword').value=randomUUID();await submit();await login
 assert.equal(calls[0].path,'/register');assert.ok(!('invite' in calls[0].body))
})

test('即使客户端能力标志误置，普通账号不显示注册管理入口',async t=>{
 mock(t)
 globalThis.fetch=async()=>Response.json({user:{id:'u',admin:false},memberAdmin:true,current:'l',libraries:[{id:'l'}]})
 const remote=await workspace7({live:{key:'test'},menu:{},toast:assert.fail})
 assert.equal(remote.memberAdmin,false)
})

async function inviteMenu(){
 const {openInvites}=await import('../prototype7/live7.mjs?admin')
 const calls=[],code=randomBytes(16).toString('base64url'),menu=new EventTarget()
 let box,input,epoch=0,allowed=true
 menu.querySelector=q=>q==='#invite7'?box:input
 const ctx={menu,epoch:()=>epoch,confirm:async()=>allowed,
  showMenu(title,body){menu.open=true;menu.html=title+body;box={};input={focus(){},select(){}}},
  api:async body=>{calls.push(body);return {revision:String(calls.length),enabled:body.action==='rotate',...body.action==='rotate'&&{code}}}}
 await openInvites(ctx)
 return {ctx,menu,calls,code,input:()=>input,expire:()=>epoch++,allow:value=>allowed=value,
  click:action=>box.onclick({target:{closest:()=>({dataset:{invite:action}})}})}
}
test('管理员开启注册一次显示邀请码，换码与关闭需要确认和对应版本，关闭窗口清除显示',async t=>{
 const {menu,calls,click,code,input,allow}=await inviteMenu()
 assert.deepEqual(calls,[{op:'invite',action:'get'}]);assert.match(menu.html,/开启/)
 await click('rotate');assert.deepEqual(calls[1],{op:'invite',action:'rotate',revision:'1'})
 assert.equal(input().value,code);assert.ok(!menu.html.includes(code));assert.match(menu.html,/关闭注册/)
 allow(false);await click('rotate');await click('close');assert.equal(calls.length,2)
 allow(true);await click('rotate');assert.deepEqual(calls[2],{op:'invite',action:'rotate',revision:'2'})
 const shown=input();menu.open=false;menu.dispatchEvent(new Event('close'));assert.equal(shown.value,'')
 const next=await inviteMenu();await next.click('rotate');await next.click('close')
 assert.deepEqual(next.calls[2],{op:'invite',action:'close',revision:'2'});assert.match(next.menu.html,/已关闭/)
})
test('离开管理页或切换身份后不展示迟到的邀请码，状态冲突不自动重发',async t=>{
 const {ctx,click,menu,input,code}=await inviteMenu()
 let writes=0
 ctx.api=async()=>{writes++;throw Error('版本已变化')}
 await click('rotate');assert.equal(writes,1);assert.match(menu.html,/重新/)
 const next=await inviteMenu(),gate=Promise.withResolvers()
 next.ctx.api=()=>gate.promise
 const work=next.click('rotate');next.expire();gate.resolve({enabled:true,code,revision:'2'});await work
 assert.notEqual(next.input().value,code);assert.notEqual(input().value,code)
})
