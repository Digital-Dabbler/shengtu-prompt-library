// 原始 HTML、链接、图片始终是文字。交互仅允许本地选择与复制。
import {escapeHTML as esc} from './model.mjs'
import {icon} from './icons.mjs'

function inline(text){
 const marks=/`([^`]+)`|\*\*([^*]+)\*\*|\*([^*]+)\*|(?<![\w_])__([^_]+)__(?![\w_])|(?<![\w_])_([^_]+)_(?![\w_])/g
 return esc(text).replace(marks,(_,code,bold,italic,strong,em)=>{
  if(code)return `<code>${code}</code>`
  if(bold||strong)return `<strong>${bold||strong}</strong>`
  return `<em>${italic||em}</em>`
 })
}

function cells(line){
 return line.trim().replace(/^\||(?<!\\)\|$/g,'').split(/(?<!\\)\|/).map(s=>s.trim().replaceAll('\\|','|'))
}
function tableStart(header,next){
 if(!header.includes('|')||!next?.includes('|'))return false
 const rule=cells(next)
 return rule.every(s=>/^:?-+:?$/.test(s))&&rule.length===cells(header).length
}

// 只影响换行与按钮文案，不改动复制内容。无语言标记时以便于阅读为先。
function proseBlock(label,body){
 if(label)return /^(?:text|plain[ -]?text|txt|plain|md|markdown|文本|纯文本|(?:中文|英文|正向|反向|负向|完整|生图)?提示词|(?:positive|negative|image|system)?[ _-]?prompt(?:s)?)$/i.test(label)
 const codeLine=/^[ \t]*(?:(?:const|let|var|def|class|function|import|export|async function)\s+[\w$]+|from\s+[\w.]+\s+import\s|#!\/|[\w$.]+\([^\n]*\);|[\w$.]+\s*=\s*[^=]|(?:select|insert|create|update)\s+.+\s+(?:from|into|table|set)\b)/im
 return !codeLine.test(body)&&!/^\s*(?:[\[{]\s*"|<\/?[a-z][^>]*>)/i.test(body)
}

export const replyActions=Object.freeze({translate:'翻译成英文',shorten:'精简正文',expand:'丰富细节',variants:'再写两版',refine:'定向修改'})
function decisionSpec(value,valid){
 const compare=value.type==='compare',list=compare?value.rows:value.fields
 const only=(obj,keys)=>Object.keys(obj).every(k=>keys.includes(k))
 const distinct=(items,max,n)=>Array.isArray(items)&&items.length>=2&&items.length<=max&&items.every(x=>valid(x,n))&&new Set(items.map(x=>x.trim())).size===items.length
 if(!only(value,compare?['type','title','versions','rows']:['type','title','fields'])||!valid(value.title,60))return
 if(compare&&!distinct(value.versions,4,30))return
 if(!Array.isArray(list)||!list.length||list.length>8||!list.every(x=>valid(x?.label,40)))return
 if(new Set(list.map(x=>x.label.trim())).size!==list.length)return
 for(const row of list){
  if(compare){
   if(!only(row,['label','values'])||!Array.isArray(row.values)||row.values.length!==value.versions.length||!row.values.every(x=>valid(x,500)))return
  }else if(['single','multi'].includes(row.kind)){
   if(!only(row,['label','kind','options'])||!distinct(row.options,8,100))return
  }else if(!['text','range'].includes(row.kind)||!only(row,['label','kind']))return
 }
 return value
}

// 查看版本、选用片段和写入草稿是三个独立操作。所有控件只引用本次绘制的整数索引。
function decisionCard(spec,state,codes,locked){
 const {versions,rows,title}=spec,fields=rows??spec.fields,answers=state.answers
 const index=codes.push('')-1
 const version=v=>rows.map(r=>r.values[v]).join('，')
 const attributes=n=>`name="replyDecision" data-i="${index}" data-field="${n}"`
 function summary(){
  if(state.invalid.size)return ''
  const lines=[]
  fields.forEach((f,n)=>{
   const a=answers[n]
   if(a===undefined)return
   let text
   if(rows)text=f.values[a]
   else if(f.kind==='multi')text=f.options.filter((_,i)=>a.has(i)).join('、')
   else if(f.kind==='single')text=f.options[a]
   else text=f.kind==='range'?a+'%':a.trim()
   if(text)lines.push(f.label+'：'+text)
  })
  return lines.length?[rows?'请融合以下选定内容，生成完整提示词：':title,...lines].join('\n'):''
 }
 function change(n,value,checked){
  if(rows&&n===-1){
   if(!/^\d+$/.test(value)||!versions[Number(value)])return
   state.view=Number(value);codes[index+1]=version(state.view)
  }else if(rows&&n===-2)state.diff=checked
  else{
   const f=fields[n];if(!f)return
   if(f.kind==='range'){
    state.invalid.delete(n);delete answers[n]
    if(value!==''){
     const percent=Number(value)
     if(Number.isInteger(percent)&&percent>=0&&percent<=100)answers[n]=percent
     else state.invalid.set(n,value)
    }
   }else if(f.kind==='text')answers[n]=value.slice(0,600)
   else if(value==='')delete answers[n]
   else{
    const i=Number(value)
    if(!Number.isInteger(i)||i<0||i>=(versions??f.options).length)return
    if(f.kind==='multi'){
     const set=answers[n]??=new Set()
     if(checked)set.add(i);else set.delete(i)
    }else answers[n]=i
   }
  }
  codes[index]=summary()
  return {text:codes[index],display:display(),preview:rows?codes[index+1]:null,diff:state.diff}
 }
 const display=()=>state.invalid.size?'请输入 0 到 100 的整数，或清空该项。':codes[index]
 function segments(n,items,current,descriptions){
  const option=(i,s,desc)=>`<label><input type="radio" name="replyOption-${index}-${n}" data-i="${index}" data-field="${n}" value="${i??''}"${i===current?' checked':''}><span>${esc(s)}${desc?`<small>${esc(desc)}</small>`:''}</span></label>`
  return `<div class="ch-segments${descriptions?' ch-details':''}">${n===-1?'':option(undefined,'不指定')}${items.map((s,i)=>option(i,s,descriptions?.[i])).join('')}</div>`
 }
 function field(f,n){
  const a=answers[n],label=esc(f.label)
  if(rows){
   const same=f.values.every(v=>v===f.values[0])
   return `<fieldset class="ch-part${same?' ch-same':''}"><legend>${label}</legend>${segments(n,same?['各版相同']:versions,a,f.values)}</fieldset>`
  }
  if(f.kind==='multi')return `<fieldset><legend>${label}</legend>${f.options.map((s,i)=>`<label><input type="checkbox" ${attributes(n)} value="${i}"${a?.has(i)?' checked':''}>${esc(s)}</label>`).join('')}</fieldset>`
  if(f.kind==='text')return `<label>${label}<textarea ${attributes(n)} maxlength="600" rows="2">\n${esc(a??'')}</textarea></label>`
  if(f.kind==='range')return `<fieldset class="ch-tuner"><legend>${label}</legend><div><input type="range" ${attributes(n)} aria-label="${label}百分比" aria-valuetext="${a===undefined?'不指定':a+'%'}" min="0" max="100" value="${a??50}"><input type="number" ${attributes(n)} aria-label="${label}精确值，清空为不指定" min="0" max="100" step="1" placeholder="不指定" value="${esc(state.invalid.get(n)??String(a??''))}">%</div></fieldset>`
  return `<fieldset><legend>${label}</legend>${segments(n,f.options,a)}</fieldset>`
 }
 codes[index]=summary()
 let head=''
 if(rows){
  codes.push(version(state.view))
  head=`<fieldset aria-label="查看方案">${segments(-1,versions,state.view)}</fieldset><p class="ch-version">${esc(codes[index+1])}</p><div class="ch-view-tools"><label><input type="checkbox" ${attributes(-2)}${state.diff?' checked':''}>只看差异</label><button type="button" data-chat="copyCode" data-i="${index+1}">${icon('copy')}复制当前版</button></div>`
 }
 const plain=rows?versions.map((v,i)=>v+'：'+version(i)):fields.map(f=>[f.label,...(f.options??[])].join(' · '))
 const identical=rows?.every(r=>r.values.every(v=>v===r.values[0]))
 const html=`<fieldset class="ch-decision"${locked?' disabled':''} data-diff="${!!state.diff}"><legend>${esc(title)}</legend>${head}${fields.map(field).join('')}
  ${identical?'<small class="ch-identical">各版没有差异，可取消筛选查看共同内容。</small>':''}
  <output>${esc(display())}</output><button type="button" data-chat="quoteReply" data-i="${index}"${codes[index]?'':' disabled'}>${icon('quote')}${rows?'融合到草稿':'加入草稿'}</button></fieldset>`
 return {html,plain:[title,...plain].join('\n'),change}
}
function parseWidget(raw){
 if(raw.length>24000)return
 let value
 try{value=JSON.parse(raw)}catch{return}
 const valid=(s,n)=>typeof s==='string'&&s.trim()&&s.length<=n&&!/[\u0000-\u001f]/.test(s)
  if(value?.type==='form'||value?.type==='compare')return decisionSpec(value,valid)
 if(value?.type==='gallery'){
  const {indices,title}=value
  if(!valid(title,60)||Object.keys(value).some(k=>!['type','indices','title'].includes(k)))return
  if(!Array.isArray(indices)||!indices.length||indices.length>8||new Set(indices).size!==indices.length)return
  if(indices.every(n=>Number.isSafeInteger(n)&&n>0))return {type:'gallery',title,indices}
  return
 }
 if(value?.type==='prompt'){
  const {title,text,actions=[]}=value
  if(Object.keys(value).some(k=>!['type','title','text','actions'].includes(k)))return
  if(!valid(title,60)||typeof text!=='string'||!text.trim()||text.length>12000||text.includes('\0'))return
  if(!Array.isArray(actions)||actions.length>3||new Set(actions).size!==actions.length||!actions.every(a=>typeof a==='string'&&Object.hasOwn(replyActions,a)))return
  return {type:'prompt',title,text,actions}
 }
 if(raw.length>4096)return
 if(value?.type!=='choices'||Object.keys(value).some(k=>!['type','title','items'].includes(k)))return
 const {title,items}=value
 if(!valid(title,60)||!Array.isArray(items)||items.length<2||items.length>12||!items.every(s=>valid(s,200)))return
 const labels=items.map(s=>s.trim())
 if(new Set(labels).size===labels.length)return {title,items:labels}
}

// 每个聊天挂载实例独立；不写本地磁盘，不把候选内容拼入 DOM 属性。
export function replyChoices(){
 const selections=new Map(),visible=new Map(),edits=new Map(),decisions=new Map()
 function forReply(account,session,message,locked=false,gallery){
  if(!account||!session||!message)return
  let ordinal=0
  return (raw,codes)=>{
   if(ordinal>=4)return
   const spec=parseWidget(raw)
   if(!spec)return
    const key=JSON.stringify([account,session,message,ordinal++,spec])
    if(spec.type==='gallery')return gallery?.(spec,key,locked)
    if(spec.type==='form'||spec.type==='compare'){
     const state=decisions.get(key)??{answers:[],view:0,diff:false,invalid:new Map()}
     const index=codes.length,card=decisionCard(spec,state,codes,locked)
     visible.set(index,{change(...args){
      const result=card.change(...args)
      if(result)decisions.set(key,state)
      return result
     }})
     return card
    }
   if(spec.type==='prompt'){
    const body=edits.get(key)??spec.text,index=codes.push(body)-1
    visible.set(index,{key,spec,codes,message})
    const button=(action,label)=>`<button type="button" data-chat="${action}" data-i="${index}">${icon(({copyCode:'copy',quoteReply:'quote',restoreReply:'history',refine:'edit'})[action]??'spark')}${label}</button>`
    const actions=spec.actions.map(a=>button(a,replyActions[a]+(a==='refine'?' · 草稿':' · 调用模型'))).join('')
    const html=`<section class="ch-body"><div><strong>${esc(spec.title)}</strong>${button('copyCode','复制正文')}${button('quoteReply','引用到草稿')}${button('restoreReply','还原原文')}</div>
     <textarea name="replyBody"${locked?' readonly':''} aria-label="编辑${esc(spec.title)}" data-i="${index}" rows="5" maxlength="12000">\n${esc(body)}</textarea>${actions?`<div>${actions}</div>`:''}</section>`
    return {html,plain:()=>spec.title+'\n'+codes[index]}
   }
   const selected=selections.get(key)??new Set()
   const text=()=>spec.items.filter((_,i)=>selected.has(i)).join('\n')
   const index=codes.push(text())-1
   visible.set(index,{key,selected,text,codes,size:spec.items.length})
   const rows=spec.items.map((item,i)=>`<label><input type="checkbox" name="replyChoice" data-i="${index}" value="${i}"${selected.has(i)?' checked':''}><span>${esc(item)}</span></label>`)
   const html=`<fieldset class="ch-choices"><legend>${esc(spec.title)}</legend>${rows.join('')}<div><button type="button" data-chat="copyCode" data-i="${index}"${selected.size?'':' disabled'}>${icon('copy')}复制所选</button><button type="button" data-chat="quoteReply" data-i="${index}"${selected.size?'':' disabled'}>${icon('quote')}引用所选</button></div></fieldset>`
   return {html,plain:[spec.title,...spec.items].join('\n')}
  }
 }
 function toggle(index,item,checked){
  const entry=visible.get(index)
  if(!entry?.selected||!Number.isInteger(item)||item<0||item>=entry.size)return
  const {key,selected,text,codes}=entry
  if(checked)selected.add(item);else selected.delete(item)
  selections.delete(key)
  if(selected.size)selections.set(key,selected)
  if(selections.size>200)selections.delete(selections.keys().next().value)
  codes[index]=text()
  return codes[index]
 }
 function edit(index,value){
  const entry=visible.get(index)
  if(!entry?.spec)return
  const {key,spec,codes}=entry
  if(value===undefined||value===spec.text)edits.delete(key)
  else edits.set(key,value)
  return codes[index]=edits.get(key)??spec.text
 }
 function allows(index,action){
  const entry=visible.get(index)
  return !!entry&&(action==='quoteReply'||entry.spec?.actions.includes(action))
 }
 const decide=(index,...args)=>visible.get(index)?.change?.(...args)
 return {forReply,toggle,edit,allows,decide,parent:index=>visible.get(index)?.message,reset:()=>visible.clear(),clear:()=>{visible.clear();selections.clear();edits.clear();decisions.clear()}}
}

// codes 仅属于当前一次绘制；按钮只带数字索引，不把原文拼进属性。
export function renderMarkdown(text,codes=[],interactive,onCopyText){
 // 保留行尾，单独复制代码时还原原有的换行格式。
 const parts=String(text??'').split(/(\r\n?|\n)/),out=[],paragraph=[]
 const lines=parts.filter((_,i)=>i%2===0)
 let copyStart=0
 const copyParts=[]
 function flush(){
  if(paragraph.length)out.push(`<p>${paragraph.join('\n')}</p>`)
  paragraph.length=0
 }
 for(let i=0;i<lines.length;){
  const line=lines[i++],fence=line.match(/^ {0,3}(`{3,}|~{3,})(.*)$/)
  const heading=line.match(/^ {0,3}(#{1,6})\s+(.+)$/)
  const bullet=/^\s*[-*+]\s+/,number=/^\s*\d+[.)]\s+/,quote=/^\s*> ?/
  const marker=bullet.test(line)?bullet:number.test(line)?number:quote.test(line)?quote:null
  const table=tableStart(line,lines[i])
  if(line.trim()&&!fence&&!heading&&!marker&&!table){paragraph.push(inline(line));continue}
  flush()
  if(fence){
   const end=new RegExp(`^ {0,3}${fence[1][0]}{${fence[1].length},}\\s*$`),start=i
   while(i<lines.length&&!end.test(lines[i]))i++
   const code=parts.slice(start*2,i*2-1).join('')
   const widget=i<lines.length&&fence[2].trim()==='xk-ui'&&interactive?.(code,codes)
   i++
   if(widget){
    out.push(widget.html)
    copyParts.push(parts.slice(copyStart,(start-1)*2).join(''),widget.plain)
    copyStart=i*2-1
    continue
   }
   const index=codes.push(code)-1
   const label=fence[2].trim(),prose=proseBlock(label,code)
   out.push(`<div class="ch-code${prose?' ch-prompt':''}"><div><small>${esc(label)}</small><button type="button" data-chat="copyCode" data-i="${index}">${prose?'复制':'复制代码'}</button></div><pre tabindex="0"><code>${esc(code)}</code></pre></div>`)
  }else if(heading){
   const tag='h'+heading[1].length
   out.push(`<${tag}>${inline(heading[2])}</${tag}>`)
  }else if(marker){
   const items=[inline(line.replace(marker,''))]
   while(i<lines.length&&marker.test(lines[i]))items.push(inline(lines[i++].replace(marker,'')))
   const tag=marker===number?'ol':'ul'
   out.push(marker===quote?`<blockquote>${items.join('<br>')}</blockquote>`:`<${tag}><li>${items.join('</li><li>')}</li></${tag}>`)
  }else if(table){
   const row=(s,tag)=>`<tr>${cells(s).map(v=>`<${tag}>${inline(v)}</${tag}>`).join('')}</tr>`
   out.push(`<div class="ch-table" tabindex="0"><table><thead>${row(line,'th')}</thead><tbody>`)
   i++
   while(i<lines.length&&lines[i].includes('|')&&!/^ {0,3}(`{3,}|~{3,})/.test(lines[i]))out.push(row(lines[i++],'td'))
   out.push('</tbody></table></div>')
  }
 }
 flush()
 if(copyStart){
  copyParts.push(parts.slice(copyStart).join(''))
  onCopyText?.(()=>copyParts.map(x=>typeof x==='function'?x():x).join(''))
 }
 return `<div class="ch-md">${out.join('')}</div>`
}
