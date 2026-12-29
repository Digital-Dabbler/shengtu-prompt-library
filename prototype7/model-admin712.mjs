// 只读取公开设置。密钥仅在保存时从输入框取出，不进入草稿或错误提示。
const names=new Map(Object.entries({
 'qwen-token-plan-individual-cn':'千问个人套餐（国内）','qwen-token-plan-individual':'千问个人套餐（国际）',
 'qwen-token-plan-cn':'千问套餐（国内）','qwen-token-plan':'千问套餐（国际）',
 'moonshotai-cn':'月之暗面（国内）',moonshotai:'月之暗面（国际）','minimax-cn':'MiniMax（国内）',
 deepseek:'DeepSeek',openai:'OpenAI',google:'Google',anthropic:'Anthropic',custom:'自定义（兼容 OpenAI）'
}))
const title=id=>names.get(id)||id
const tasks={chat:'小库聊天',image:'图片反推',text:'文字处理'}

function validateCustom({baseUrl,models,apiKey,...choices},saved){
 let url
 try{url=new URL(baseUrl)}catch{return '请填写完整的接口根地址。'}
 const local=url.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(url.hostname)
 if((url.protocol!=='https:'&&!local)||url.username||url.password||/[?#]/.test(baseUrl)||/\/chat\/completions\/?$/i.test(url.pathname))
  return '请填以 https:// 开头的根地址，不带账号、密码、参数或 /chat/completions。本机地址可用 http://。'
 if(saved.configured&&baseUrl!==saved.baseUrl&&!apiKey)return '接口地址已改变，请填写与原来不同的新密钥。'
 if(!models.length||models.length>100)return '请填写 1 至 100 个模型名。'
 if(models.some(m=>!/^[a-zA-Z0-9._:/@+-]{1,200}$/.test(m.id)))return '请检查模型名：每行一个，最多 200 个字符，只用字母、数字或 . _ : / @ + -。'
 if(new Set(models.map(m=>m.id)).size!==models.length)return '模型名重复了。能看图的模型只需填在看图一栏。'
 for(const [key,label] of Object.entries(tasks)){
  if(choices[key].startsWith('custom/')&&!models.some(m=>choices[key]===`custom/${m.id}`&&(key!=='image'||m.vision)))
   return `${label}正在使用要移除或不再适用的模型，请先为这项任务另选模型。`
 }
}

export async function openModelAdmin(ctx){
 const {menu,esc,toast}=ctx,epoch=ctx.epoch()
 ctx.showMenu('模型与服务','<div class="model712">正在读取平台设置…</div>')
 const root=menu.querySelector('.model712')
 const active=()=>menu.open&&epoch===ctx.epoch()&&menu.querySelector('.model712')===root
 const field=name=>root.querySelector(`[name="${name}"]`)
 const op='modelAdmin'
 let config,current
 const assignments=()=>Object.fromEntries(Object.keys(tasks).map(k=>[k,field(k).value]))
 const option=(key,label,value)=>`<option value="${esc(key)}"${key===value?' selected':''}>${esc(label)}</option>`
 const supports=(name,m)=>name!=='image'||m.vision
 function modelOptions(name,platform,selection){
  return platform.models.filter(m=>supports(name,m)).map(m=>option(`${platform.id}/${m.id}`,m.id,selection)).join('')
 }
 function draw(data,provider=data.chat.split('/')[0],selected=data){
  config=data
  const platforms=[...data.providers].sort((a,b)=>Number(b.configured)-Number(a.configured))
  current=platforms.find(p=>p.id===provider)||platforms[0]
  const {id,configured,models,baseUrl}=current
  const modelList=vision=>esc(models.filter(m=>m.vision===vision).map(m=>m.id).join('\n'))
  function task(name){
   const available=platforms.filter(p=>p.models.some(m=>supports(name,m)))
   const platform=available.find(p=>p.id===selected[name].split('/')[0])
   const options=available.map(p=>option(p.id,title(p.id)+(p.configured?'':'（未授权）'),platform.id)).join('')
   return `<fieldset><legend>${tasks[name]}</legend><div class="model-pick">
    <select aria-label="${tasks[name]}平台" name="${name}Provider">${options}</select>
    <select aria-label="${tasks[name]}模型" name="${name}">${modelOptions(name,platform,selected[name])}</select>
   </div></fieldset>`
  }
  root.innerHTML=`<small>所有账号和资源库共用。各平台的密钥分别保存。</small>
   <label><strong>平台授权</strong><select name="provider">${platforms.map(p=>
    option(p.id,`${title(p.id)} · ${p.configured?'已授权':'未授权'}`,id)).join('')}</select></label>
   ${id==='custom'?`<label>接口根地址<input type="url" name="baseUrl" value="${esc(baseUrl)}" placeholder="https://example.com/v1"></label>
    <small>只用可信地址，换地址须换新密钥。每行填一个模型名，保存后可分配给任务。</small>
    <label>纯文字模型<textarea name="plain" rows="2">${modelList(false)}</textarea></label>
    <label>可看图的模型<textarea name="vision" rows="2">${modelList(true)}</textarea></label>`:''}
   <label>服务密钥<input type="password" name="apiKey" autocomplete="new-password" placeholder="${configured?'留空保留原密钥':'在此粘贴密钥'}"></label>
   ${configured?`<details><summary>测试连接或清除授权</summary>
    <label>测试模型<select name="testModel">${models.map(m=>option(m.id,m.id,data.chat.startsWith(id+'/')?data.chat.slice(id.length+1):null)).join('')}</select></label>
    <div class="model-actions"><button data-action="test">测试已保存的连接</button><button data-action="clear">清除本平台密钥</button></div></details>`:''}
   <hr><strong>任务分配</strong><br><small>可分别选择平台。未授权的平台暂时无法执行任务。</small>
   ${Object.keys(tasks).map(task).join('')}
   <button data-action="save" class="pr-main">保存设置</button>
   <button data-menu="home">返回账号设置</button>`
 }
 try{
  const data=await ctx.api({op,action:'get'})
  if(!active())return
  draw(data)
 }catch{
  if(active())root.textContent='无法读取设置，请刷新页面后重试。'
  return
 }
 menu.addEventListener('close',()=>{field('apiKey').value=''},{once:true})
 root.onchange=({target})=>{
  if(!active()||root.inert)return
  if(target.name==='baseUrl'){field('apiKey').value='';return}
  const name=Object.keys(tasks).find(k=>target.name===k+'Provider')
  if(name){
   const platform=config.providers.find(p=>p.id===target.value)
   field(name).innerHTML=modelOptions(name,platform,config[name])
   return
  }
  if(target.name!=='provider')return
  field('apiKey').value=''
  draw(config,target.value,assignments())
  field('provider').focus?.()
 }
 root.onclick=async e=>{
  const {action,menu:destination}=e.target.closest('button')?.dataset||{}
  if(destination==='home'){field('apiKey').value='';return}
  if(!active()||root.inert||!['save','test','clear'].includes(action))return
  const {id:provider,configured}=current
  const request={op,action,revision:config.revision,provider}
  root.inert=true
  try{
   if(action==='save'){
    Object.assign(request,assignments())
    const key=field('apiKey')
    if(key.value.trim())request.apiKey=key.value.trim()
    key.value=''
    if(provider==='custom'){
     request.baseUrl=field('baseUrl').value.trim()
     request.models=['plain','vision'].flatMap(name=>field(name).value.split('\n').map(s=>s.trim()).filter(Boolean)
      .map(id=>({id,vision:name==='vision'})))
     const error=validateCustom(request,current)
     if(error)return toast(error)
    }
   }else{
    if(!configured)return
    if(action==='test'){
     request.model=field('testModel').value
     if(!current.models.some(m=>m.id===request.model))return toast('请选择已保存的测试模型。')
     const target=current.baseUrl||title(provider)
     if(!await ctx.confirm('测试已保存的连接？',`将用已保存的密钥调用一次 ${target} 的 ${request.model}，可能产生费用。`,'确认测试一次'))return
     request.confirmed=true
    }else if(!await ctx.confirm(`清除${title(provider)}密钥？`,'所有账号将无法使用这个平台。其他平台的密钥和任务分配不变。','清除并停用'))return
    if(!active())return
   }
   const data=await ctx.api(request)
   if(!active())return
   if(action==='test')return toast(data.ok===true?'连接成功。':'连接失败，请检查密钥、模型和服务地址。')
   draw(data,provider)
   toast((action==='clear'?'密钥已清除':'设置已保存')+'，请刷新页面。')
  }catch{
   if(active())toast(action==='test'?'测试失败，请检查密钥、模型和服务地址，刷新页面后重试。':'操作未完成，请刷新页面核对最新设置。')
  }finally{root.inert=false}
 }
}
