import {signature} from './share-key.mjs'
const words=[
 ['暖金色轮廓光','光影','warm golden rim lighting tracing the edges of the subject','从背后勾勒金色边缘，适合黑金产品摄影。'],
 ['柔和漫反射','光影','soft diffuse bounce light, subtle tonal transitions','让暗部保留细节，减少生硬的明暗分界。'],
 ['细腻磨砂玻璃','材质','finely frosted glass, translucent satin finish','透光但不透明，适合香水瓶和器皿。'],
 ['电影级逆光','光影','cinematic backlighting, luminous halo, deep silhouettes','强调轮廓与光晕。'],
 ['黑金配色','色彩','obsidian black and muted gold palette','以黑为底，让少量金色突出主体。'],
 ['低机位仰拍','构图','low angle shot, camera close to the ground','让主体更显挺拔。'],
 ['丝绒质感','材质','dense velvet pile, soft directional sheen','绒毛随角度显现微光。'],
 ['晨雾青灰','色彩','misty blue grey tones, restrained saturation','冷灰调的清晨氛围。'],
 ['侧逆光','光影','three-quarter backlight, delicate highlights'],['留白构图','构图','negative space around the focal subject'],['微距特写','构图','macro close-up, shallow depth of field'],['氧化黄铜','材质','aged brass with a fine patina'],['青橙对比','色彩','teal shadows and amber highlights'],['自然窗光','光影','diffused daylight through a sheer curtain'],['垂直俯拍','构图','overhead flat lay, parallel planes'],['湿润石板','材质','wet slate with soft reflections'],['落日珊瑚','色彩','coral orange with blush pink accents'],['丁达尔光束','光影','volumetric sun rays filtering through haze'],['对角线构图','构图','diagonal composition, dynamic tension'],['透明水晶','材质','clear faceted crystal with sharp refractions'],['深海蓝','色彩','deep marine blue, cool muted tones'],['硬质侧光','光影','hard lateral lighting, crisp shadows'],['长焦压缩','构图','telephoto perspective, compressed layers'],['拉丝金属','材质','brushed metal, fine directional grain']]
const scenes=[
 ['黑金商业摄影','深邃黑色背景，暖金色轮廓光，细腻金属反射，克制的高光。','香氛与腕表','过曝、杂乱背景','黑金之夜 · 香水','一瓶琥珀色香水置于镜面石台，瓶身向右微倾，金色瓶盖下有一道细长的反光。'],
 ['青山烟岚','青灰远山，水墨层次，雾气穿过山谷，画面上方留白。','山水海报','高饱和色','山间的第一缕雾','清晨静谧的湖面倒映着山谷，远处一叶小舟。'],
 ['海岸日光','正午清透的海蓝，柔亮沙滩，俯视视角。','旅行画册','阴天','夏日海湾','白色海浪沿岸边形成一道弧线，浅水处波光粼粼。'],
 ['霓虹夜色','蓝紫色雨夜，暖红灯牌，湿润石板反光。','城市街拍','强烈日光','雨夜街道','长街延伸至画面中央，店铺在水洼里投下细碎的光。'],
 ['鲜橙硬光','暖红背景，高饱和橙黄，几何硬阴影。','饮品广告','灰暗色调','午后三点的橙子','鲜橙切面和卷曲果皮摆在桌面上，汁水晶莹。'],
 ['温室微光','植物层叠，淡绿色透光，旧玻璃漫反射。','生活方式摄影','冷白灯','春日花房','窗框落下交叉的影子，几簇花朵从叶片间伸出。']]
export function library(lib=0,user=0){
 const rows=[]
 function put(kind,i,obj){
  const source=(i+kind)%2?'公共':'个人'
  if(source==='个人' && (lib||user) && i%3===(lib?0:1))return
  rows.push({kind,id:`${kind}-${i}`,source,star:i%4===1||i===0,...obj})
 }
 words.forEach(([title,category,text,note],i)=>put(0,i,{title,category,text,note}))
 scenes.forEach(([title,text,note,avoid,name,subject],i)=>{
  const img=`./art/${i+1}.svg`
   put(1,i,{title,text,note,avoid,img,privateRefs:i===3});put(2,i,{title:name,text:subject+text,img})
 })
 put(2,6,{title:'纯白静物',text:'白色石膏几何体与透明玻璃杯，柔和的顶光散落在无缝背景纸上。'})
 return rows
}
export function results(rows,{q='',source='',stars=false,category=''}){
 const out=[[],[],[]],needle=q.trim().toLowerCase()
 for(const r of rows){
  if(source&&source!==r.source || stars&&!r.star || !r.kind&&category&&category!==r.category)continue
  if(!needle||[r.title,r.text,r.note,r.avoid,r.category].join(' ').toLowerCase().includes(needle))out[r.kind].push(r)
 }
 // 仅整合版合并展示跨来源的相同正文。先筛选再合并，不改变原件、收藏或单一来源结果。
 if(!source)for(const [i,group] of out.entries()){
   const key=x=>i===1?signature({...x,...x.raw,kind:'plan'}):(x.raw?.text??x.text??'').trim()
  const personal=new Set(group.filter(x=>x.raw?.scope==='mine').map(key))
  out[i]=group.filter(x=>x.raw?.scope!=='public'||!personal.has(key(x)))
 }
 return out
}
export function peekTitle({title,text}){
 // 聊天标题截取 24 个编码单元，收录页则合并空白后取 28 个字符。
 const compact=text.trim().replace(/\s+/gu,' ')
 const generated=Array.from(compact).slice(0,28).join('')
 return title===text || title===text.slice(0,24).trim() || title===generated.trim()?'':title
}
export function previewText(x){
 const esc=escapeHTML
 if(x.kind===0)return `<span class="pr-category">${esc(x.category||'未分类')}</span><p>${esc(x.text)}${x.note?`<span class="pr-meaning">${esc(x.note)}</span>`:''}${x.avoid?`\n避免：${esc(x.avoid)}`:''}</p>`
 const title=peekTitle(x),body=[x.text,x.note,x.avoid&&'避免：'+x.avoid].filter(Boolean).join('\n')
 return `<p>${title?`<strong>${esc(title)}</strong> `:''}${esc(body)}</p>`
}
// 按实际字宽排两行，给末尾的选中项和更多按钮留位置，不改变分类顺序。
export function categorySlots(widths,width,more,selected){
 const all=widths.map((_,i)=>i)
 function fits(sizes){
  let row=1,used=0
  for(const size of sizes){
   if(used&&used+4+size>width){row++;used=0}
   used+=size+(used?4:0)
  }
  return row<=2
 }
 if(fits(widths))return all
 for(let n=all.length-1;n>0;n--){
  const ids=all.slice(0,n)
  if(selected>=n)ids.push(selected)
  if(n===1||fits([...ids.map(i=>widths[i]),more]))return ids
 }
 return all
}
export function peekLayout(height,contentHeight){
 // 与 #peek 的内边距和边框、正文行高、提示行高对应。
 const space=height-26,more=contentHeight>space
 return {lines:Math.max(1,Math.floor((space-(more?20:0))/24)),more}
}
export function position(w,limit,anchor){
 const width=Math.min(320,w-24),below=limit-anchor.bottom-12,above=anchor.top-16
 const height=Math.max(0,Math.min(276,Math.max(above,below)))
 return {width,left:Math.max(12,Math.min(anchor.left,w-width-12)),height,top:below>=above?anchor.bottom+6:anchor.top-height-6}
}
export function escapeHTML(s){return String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;')}
export function collect(rows,input,now=Date.now()){
 const text=input.text.trim(),kind=input.kind
 if(!text)throw new Error('正文不能为空')
 const existing=rows.find(r=>r.kind===kind&&r.source==='个人'&&r.text.trim()===text)
 if(existing)return {row:existing,existing:true}
 const row={...input,title:input.title?.trim()||text.slice(0,24),text,source:'个人',star:false,added:now,seen:false}
 if(!kind)row.category ||= '未分类'
 rows.unshift(row)
 return {row,existing:false}
}
export function fresh(row,now=Date.now()){
 return !row.seen && Number.isFinite(row.added) && now-row.added<7*86400000
}

// 仅用于本页演练。授权范围来自调用方，不能通过对话扩大。
export function lookup(rows,query,visible=[],items=[]){
 if(!/找|搜|查询|检索|有没有|挑选|挑几/.test(query))return null
 const source=/公共|共享/.test(query)?'公共':/私人|个人|私有/.test(query)?'个人':''
 const types=['小词','方案','提示词'],kind=types.findIndex(t=>query.includes(t))
 const within=/当前筛选|当前结果|当前列表|页面上|当前显示/.test(query)
 const selected=/所选|选中|已选/.test(query)
 const pool=rows.filter(x=>(!selected||items.some(i=>i.id===x.id))&&(!within||visible.includes(x))&&(!source||source===x.source)&&
   (!query.includes('收藏')||x.star)&&(kind<0||x.kind===kind))
 const q=query.toLowerCase().replace(/帮我|找一找|找一下|找找|查找|搜索|搜一下|查询|检索|有没有|挑选|挑几个|所有|之前|保存|那套|刚刚|所选|选中|已选|当前筛选|当前结果|当前列表|当前显示|页面上|结果|素材|词库|私人|个人|公共|共享|私有|收藏|方案|小词|提示词|[我在的从中只里找搜几条个套下，。？：\s]/g,'')
 const matches=pool.map(x=>{
   const title=x.title.toLowerCase(),body=[title,x.text,x.category,x.note].join(' ').toLowerCase()
   let score=!q?1:title.includes(q)?100:body.includes(q)?80:q.includes(title)?60:0
   if(!score)for(let i=1;i<q.length;i++)if(body.includes(q.slice(i-1,i+1)))score++
   return {x,score}
 }).filter(m=>m.score).sort((a,b)=>b.score-a.score)
 return matches.slice(0,4).map(({x})=>`【${x.source} · ${types[x.kind]}】${x.title}\n${x.text}`).join('\n\n')||'当前查找范围内没有匹配的素材，试试更短的关键词。'
}
export function asset(path){
  if(path==='/')return 'index.html'
  if(path==='/share-key.mjs')return 'share-key.mjs'
  return /^\/(?:(?:index|panel)\.html|(?:lab|app|icons|model|reverse|dock|share)\.mjs|(?:lab|panel|reverse|dock|share)\.css|art\/[1-6]\.svg)$/.test(path)?path.slice(1):null
}

// 仅在用户点击时写入纯文本。内网 HTTP 通常没有现代剪贴板接口，此时不得先 await。
export async function copyText(text){
 if(typeof text!=='string'||!text.length)return false
 try{
  if(navigator.clipboard?.writeText){await navigator.clipboard.writeText(text);return true}
 }catch{ /* 浏览器拒绝时尝试当前页面的选区复制。 */ }
 if(typeof document==='undefined'||typeof document.execCommand!=='function')return false
 const active=document.activeElement,selection=document.getSelection?.()
 const ranges=Array.from({length:selection?.rangeCount||0},(_,i)=>selection.getRangeAt(i))
 const caret=typeof active?.selectionStart==='number'?[active.selectionStart,active.selectionEnd,active.selectionDirection]:null
 const scroll=[]
 for(let node=active;node;node=node.parentElement)scroll.push([node,node.scrollTop,node.scrollLeft])
 const field=document.createElement('textarea')
 field.dataset.copy8a='';field.readOnly=true;field.tabIndex=-1;field.value=text
 field.style.cssText='position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none;user-select:text'
 try{
  const parent=active?.closest?.('dialog[open]')||document.querySelector('dialog:modal')||document.body
  parent.append(field);field.focus({preventScroll:true});field.select()
  return document.execCommand('copy')===true
 }catch{return false}
 finally{
  field.remove()
  try{
   active?.focus?.({preventScroll:true})
   selection?.removeAllRanges();for(const range of ranges)selection.addRange(range)
   if(caret)active.setSelectionRange(...caret)
  }catch{ /* 原元素可能已经随弹窗关闭。 */ }
  for(const [node,top,left] of scroll){node.scrollTop=top;node.scrollLeft=left}
 }
}

const copyTimers=new WeakMap()
export function copied(button){
 const state=copyTimers.get(button)??{children:[...button.childNodes]}
 clearTimeout(state.timer)
 button.replaceChildren('✓ 已复制')
 state.timer=setTimeout(()=>{
  button.replaceChildren(...state.children)
  copyTimers.delete(button)
 },1500)
 copyTimers.set(button,state)
}
