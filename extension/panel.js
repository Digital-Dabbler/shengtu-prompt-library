(async()=>{
  const $=id=>document.getElementById(id)
  const form=$('connect'),input=$('address'),submit=$('submit'),cancel=$('cancel'),status=$('status'),host=$('host')
  const send=message=>chrome.runtime.sendMessage(message).catch(()=>null)
  let state,frame,timer,confirmed,changing=false,ready=false,deferred
  function display(connected){
    form.hidden=connected;host.hidden=$('bar').hidden=!connected
    if(connected)frame.contentWindow.focus()
  }
  function reset(){
    clearTimeout(timer);ready=false;frame=null;host.replaceChildren()
    cancel.hidden=true;confirmed=null
  }
  function fail(text){
    reset();display(false);status.textContent=text
    submit.disabled=input.disabled=false;submit.textContent='重新连接'
  }
  function load(){
    reset();display(false)
    $('server').textContent=input.value=new URL(state.site).host
    submit.disabled=input.disabled=true;status.textContent='正在连接 '+input.value+'…'
    frame=document.createElement('iframe')
    frame.title='生图词库';frame.referrerPolicy='no-referrer'
    frame.setAttribute('sandbox','allow-scripts allow-same-origin allow-forms allow-modals')
    frame.setAttribute('allow','clipboard-write')
    frame.src=state.site;host.replaceChildren(frame)
    timer=setTimeout(()=>fail('无法连接新版词库。请核对版本、地址和网络，确认管理员已启动服务。'),10000)
  }
  function switched(target){
    if(!state||target?.version===state.version)return
    if(changing){deferred=target;return}
    fail('其他窗口已更换服务器。请核对地址后再连接。')
    state={...state,site:target?.site??null,version:target?.version??null}
    input.value=serverSite(state.site)?new URL(state.site).host:''
  }
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area==='local'&&changes.target)switched(changes.target.newValue??{})
  })
  input.oninput=()=>{confirmed=null;submit.textContent='连接词库';status.textContent=''}
  $('edit').onclick=()=>{
    if(!ready)return
    display(false);cancel.hidden=false;input.disabled=submit.disabled=false
    input.value=new URL(state.site).host;input.oninput();input.focus()
  }
  cancel.onclick=()=>{if(ready&&!changing)display(true)}
  async function connect(address){
    if(changing||!state)return
    if(address===state.site&&ready)return display(true)
    if(address!==state.site&&state.site&&confirmed!==address){
      confirmed=address;submit.textContent='确认更换服务器'
      status.textContent='将断开所有窗口的旧侧栏，未保存的页面草稿会丢失。请先保存，再确认切换。'
      return
    }
    changing=true;submit.disabled=input.disabled=true
    const result=await send({...state,type:'e7:change',address})
    changing=false
    if(!result?.ok||result.site!==address){
      status.textContent='未能更换地址，请检查浏览器存储空间。当前页面有草稿时请先返回保存。'
      input.disabled=submit.disabled=false
    }
    else{state={...state,site:result.site,version:result.version};load()}
    if(deferred){const next=deferred;deferred=null;switched(next)}
  }
  form.onsubmit=async event=>{
    event.preventDefault()
    if(changing||!state||submit.disabled||input.disabled)return
    const address=serverSite(input.value)
    if(!address){status.textContent='请输入本机或内网地址，只支持 47823 端口。';return}
    await connect(address)
  }
  window.addEventListener('message',async event=>{
    if(!frame||event.source!==frame.contentWindow||event.origin!==new URL(state.site).origin)return
    const message=event.data
    if(message?.type==='d7:ready'){
      clearTimeout(timer)
      // 同地址的登录、退出及切库也会重新加载页面，先解除上一身份的配对。
      if(ready){
        ready=false
        const result=await send({...state,type:'e7:change',address:state.site})
        if(!frame||event.source!==frame.contentWindow)return
        if(!result?.ok)return fail('请重新打开侧栏，以核对当前服务器和账号。')
      }
      if(message.version!==7)return fail('服务器版本不匹配，请向管理员确认新版词库地址。')
      if(!frame||event.source!==frame.contentWindow)return
      ready=true;display(true);return
    }
    if(!ready||changing||!['c74:sync','d7:web'].includes(message?.type)||event.ports.length!==1)return
    const {type,scope,previous,claim,ack}=message,originFrame=frame
    const result=await send({...state,type,scope,previous,claim,ack})
    if(frame===originFrame&&ready)event.ports[0].postMessage(result)
  })
  try{
    const {id:windowId}=await chrome.windows.getCurrent()
    const result=await send({type:'e7:start',windowId})
    if(!result?.ok)throw Error()
    state={windowId,site:result.site,panel:result.panel,version:result.version}
    if(serverSite(state.site))load()
    else{
      // 发布时可带默认地址：首次打开直接连接，连不上再退回手填。
      const preset=typeof defaultServer==='string'?serverSite(defaultServer):null
      submit.disabled=input.disabled=false
      if(preset){input.value=new URL(preset).host;await connect(preset)}
      else input.focus()
    }
  }catch{status.textContent='未能读取连接设置，请重新打开侧栏。'}
})()
