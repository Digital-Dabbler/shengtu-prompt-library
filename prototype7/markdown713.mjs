// 小库回复只认排版符号。原始 HTML、链接、图片始终是文字，绝不生成请求或操作。
import {escapeHTML as esc} from './model.mjs'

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

// codes 仅属于当前一次绘制；按钮只带数字索引，不把原文拼进属性。
export function renderMarkdown(text,codes=[]){
 // 保留行尾，单独复制代码时还原原有的换行格式。
 const parts=String(text??'').split(/(\r\n?|\n)/),out=[],paragraph=[]
 const lines=parts.filter((_,i)=>i%2===0)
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
   const code=parts.slice(start*2,i*2-1).join(''),index=codes.push(code)-1
   i++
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
 return `<div class="ch-md">${out.join('')}</div>`
}
