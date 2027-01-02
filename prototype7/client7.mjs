// 7B 用演练身份，7C 仅接受登录后的会话，不自动选择账号或资源库。
export function client7(request=fetch,live){
 let catalog,token=live?.key,generation=0
 let pictures=new Map(),refresh=0,switching=false,expired=false,directory=0
 const stale=()=>Object.assign(Error('已切换身份或资源库，忽略原请求'),{stale:true})
 function invalidate(status){
   pictures.clear();generation++;token=null;catalog=null;live.invalidate?.(status)
 }
 async function send(path,body,key,signal){
  const epoch=generation
  if(expired&&path!=='/logout')throw Error('此页面的资源库已失效，请复制未保存的内容后刷新。')
  const headers={'Content-Type':'application/json'}
  if(key)headers.Authorization='Bearer '+key
  if(live&&(path==='/api'||catalog?.independentLibraries&&['/switch','/libraries'].includes(path)))headers['X-Library']=catalog.current
  let response,data
  try{
    response=await request(path,body?{method:'POST',headers,body:JSON.stringify(body),signal}:{headers,cache:'no-store'})
    signal?.throwIfAborted()
    if(live&&epoch!==generation)throw stale()
    if(live&&key===token&&[401,412].includes(response.status)){
     if(response.status===412&&catalog?.independentLibraries){
      if(!switching||path==='/switch'){
       expired=true;generation++;pictures.clear();live.invalidate?.(412)
      }
      throw stale()
     }
     invalidate(response.status);throw stale()
   }
   data=await response.json()
  }catch(e){signal?.throwIfAborted();if(e.stale)throw e;throw Error('连接服务失败，请确认服务仍在运行并刷新页面')}
  signal?.throwIfAborted()
  if(live&&epoch!==generation)throw stale()
  if(!response.ok)throw Error(data.error||'操作未完成，请刷新后核对')
  return data
 }
 async function switchTo(user,lib){
  if(live)throw stale()
   pictures.clear();const before=token,epoch=++generation;token=null
  if(before)await send('/logout',{},before)
  const {token:key,...access}=await send('/session',{account:catalog.accounts[user].id,library:catalog.libraries[lib].id})
  if(epoch!==generation){await send('/logout',{},key);throw stale()}
  token=key;return access
 }
 async function libraryAction(body,{signal}={}){
  if(!live||!token||!catalog?.independentLibraries||switching)throw stale()
  if(body.action!=='list'&&catalog.libraryAdmin!==true)throw Error('仅本机管理员可管理资源库')
  if(body.action==='remove'&&body.id===catalog.current)throw Error('不能移除当前资源库')
  const ticket=++directory,epoch=generation
  const data=await send('/libraries',body,token,signal)
  if(ticket!==directory||epoch!==generation||data.current!==catalog.current)throw stale()
  catalog.libraries=data.libraries;catalog.libraryAdmin=data.libraryAdmin===true
  return data
 }
 async function switchLibrary(index){
  if(live&&token&&catalog?.independentLibraries){
   const target=catalog.libraries.find(l=>l.id===index)
   if(!target||target.offline)throw Error('资源库已离线，请重新定位或联系管理员。')
   if(switching)throw stale()
   if(index===catalog.current)return
   switching=true;directory++
   try{
    const result=await send('/switch',{library:target.id},token)
    if(result.ok!==true||result.current!==target.id)throw Error('未能确认切库结果，请保留草稿并刷新核对。')
    catalog.current=target.id;generation++;pictures.clear()
   }finally{switching=false}
   return
  }
  if(!live||!token||!catalog.user.admin||!catalog.libraries[index])throw Error('仅管理员可切换资源库')
  await send('/switch',{library:catalog.libraries[index].id},token)
  invalidate('switch')
 }
 async function logout(){
  if(!live||!token)return
  const key=token
   pictures.clear();generation++;token=null;catalog=null
  await send('/logout',{},key)
 }
 async function api(body){
  if(!token||!catalog)throw stale()
  const epoch=generation
  try{return await send('/api',body,token)}finally{if(epoch!==generation)throw stale()}
 }
 async function rows(previous){
   const ticket=++refresh,epoch=generation,next=new Map()
  const [{items},{items:prompts}]=previous
   ?[await api({op:'list',scope:'public',includeImages:true}),{items:[]}]
   :await Promise.all([api({op:'list'}),api({op:'prompts'})])
  const info=new Map(prompts.map(x=>[x.id,x]))
  const result=previous?previous.filter(x=>x.raw.scope==='mine'):[]
  if(previous)for(const [id,pic] of pictures)if(pic.scope==='mine')next.set(id,pic)
  for(const asset of items){
   if(previous&&asset.scope!=='public')throw stale()
   const raw={...asset,...info.get(asset.id)}
   const {id,version,title,text,scope,star,added,seen,avoid,cover,usage,browseCategory}=raw
   const kind=['term','plan','prompt'].indexOf(raw.kind)
    let img=cover
    if(raw.hasImage){
     const last=pictures.get(id)
     img=version&&last?.version===version&&last.scope===scope?last.img:(await api({op:'image',id,version})).image
     if(epoch!==generation)throw stale()
     next.set(id,{version,scope,img})
    }
   const note=kind===0?(scope==='mine'?raw.visualRole:undefined):usage
   result.push({id,version,title,text,raw,kind,source:scope==='mine'?'个人':'公共',star:!!star,added,seen,avoid,img,note,category:kind?undefined:browseCategory||'未分类'})
  }
   if(epoch!==generation)throw stale()
   if(ticket===refresh)pictures=next
   return result.sort((a,b)=>(b.added||0)-(a.added||0))
 }
  return {start:async()=>catalog=await send('/session',null,token),switchTo,switchLibrary,libraryAction,logout,api,rows,epoch:()=>generation,
  preference:async(key,value)=>(await api({op:'panel',key,value})).value}
}

// 初次加载已取基线，之后仅可见时检查，不并发；离线只重试读取，不重发写入。
export function watch74(check,win=window,doc=document){
 let timer,busy=false,closed=false
 function schedule(){
  clearTimeout(timer)
  if(!closed&&!doc.hidden)timer=setTimeout(tick,12000)
 }
 async function tick(){
  clearTimeout(timer)
  if(closed||doc.hidden||busy)return
  busy=true
  try{await check()}catch(e){if(e.stale)stop()}
  finally{busy=false;schedule()}
 }
 function stop(){
  closed=true;clearTimeout(timer)
  for(const event of ['focus','online'])win.removeEventListener(event,tick)
  doc.removeEventListener('visibilitychange',tick);win.removeEventListener('pagehide',stop)
 }
 for(const event of ['focus','online'])win.addEventListener(event,tick)
 doc.addEventListener('visibilitychange',tick);win.addEventListener('pagehide',stop)
 schedule();return stop
}
