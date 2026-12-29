// 附件仅属于对话。存档保留解析后的原文，发往模型时才按分支和问题选段。
const invalid=()=>{throw Error('附件内容无效或过长，请分成较小的文件。')}
export function documents(files){
 if(!Array.isArray(files)||files.length>8)throw Error('每次最多添加 8 个普通文件。')
 let total=0
 return files.map(file=>{
  const {name,size,note='',sections}=file||{}
  if(typeof name!=='string'||!name.trim()||name.length>255||/[\\/\x00-\x1f]/.test(name)||typeof note!=='string'||note.length>1000)invalid()
  if(size!==undefined&&(!Number.isSafeInteger(size)||size<=0||size>20*1024**2))invalid()
  if(!Array.isArray(sections)||!sections.length||sections.length>1000)invalid()
  let length=0
  const clean=sections.map(s=>{
   const {label,text}=s||{}
   if(typeof label!=='string'||label.length>120||typeof text!=='string'||text.includes('\0'))invalid()
   length+=text.length;total+=text.length
   if(length>300000||total>600000)invalid()
   return {label,text}
  })
  if(!clean.some(s=>s.text.trim()))invalid()
  return {name,...size&&{size},note,sections:clean}
 })
}

function select(file,query,limit){
 const parts=[]
 for(const {label,text} of file.sections){
  for(let offset=0;offset<text.length;offset+=1500){
   const chunk=text.slice(offset,offset+1500),heading=label.replace(/\s/g,'').toLowerCase()
   const lower=chunk.toLowerCase()
   const score=query.reduce((n,w)=>n+(heading===w?100:heading.includes(w)?6:lower.includes(w)?1:0),0)
   parts.push({label,text:chunk,index:parts.length,score})
  }
 }
 const chosen=[]
 for(const p of parts.sort((a,b)=>b.score-a.score)){
  if(limit<=0)break
  const text=p.text.slice(0,limit)
  chosen.push({...p,text});limit-=text.length+32+p.label.length
 }
 const sections=chosen.sort((a,b)=>a.index-b.index).map(({label,text})=>({label,text}))
 const partial=sections.reduce((n,s)=>n+s.text.length,0)<file.sections.reduce((n,s)=>n+s.text.length,0)
 return {name:file.name,sections,note:[file.note,partial?'仅提供选段，未读取全文':''].filter(Boolean).join('；'),partial}
}

export function attachmentContext(rows,question){
 const query=question.toLowerCase().replace(/\s/g,'').slice(0,256)
 const words=[...new Set([...query.matchAll(/第\d+页|[a-z0-9_-]+/g)].map(m=>m[0]).concat(Array.from({length:query.length-1},(_,i)=>query.slice(i,i+2))))].slice(0,64)
 const files=rows.flatMap(r=>r.files||[])
 const limit=Math.floor(32000/Math.max(1,Math.min(files.length,8)))
 let remaining=8,images=30,skipped=0,partial=0
 for(const row of [...rows].reverse()){
  if(row.images){
   skipped+=Math.max(0,row.images.length-images)
   row.images=row.images.slice(0,images);images-=row.images.length
  }
  if(!row.files)continue
  skipped+=Math.max(0,row.files.length-remaining)
  row.files=row.files.slice(0,remaining).map(file=>{
   const {partial:cut,...selected}=select(file,words,limit)
   if(cut)partial++
   return selected
  });remaining-=row.files.length
 }
 return [partial?`${partial} 份资料仅发送相关选段，可按页码、工作表名或关键词追问。`:'',skipped?`本轮未发送较早的 ${skipped} 个附件。`:''].filter(Boolean).join(' ')
}
