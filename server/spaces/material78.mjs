// 只读取会话可见的素材视图；不向模型提供原始账本、配图、用户标记或操作接口。
import {isDeepStrictEqual} from 'node:util'
import {randomUUID} from 'node:crypto'
import {planFields} from './plans.mjs'
import {prepareTerms} from './smart-terms.mjs'
import {approvedBatch,undoApprovedBatch,categoryNames} from './service.mjs'

function check(ok,message){if(!ok)throw Error(message)}
function content(row){
 const {title,text,browseCategory}=row
 return {title,text,...planFields(row),...browseCategory&&{browseCategory}}
}
function visible(run,items=run({op:'list',cover:false}).items,all=items){
 // 只有私人提示词本身需要额外的来源描述。拆词的来源标题从同一份可见列表取。
 const prompts=new Map()
 if(items.some(x=>x.kind==='prompt'&&x.scope==='mine')){
  for(const x of run({op:'prompts'}).items)prompts.set(x.id,x)
 }else if(items.some(x=>x.promptId)){
  for(const x of all)if(x.kind==='prompt')prompts.set(x.id,x)
 }
 return items.map(row=>{
  const {id,version,kind,scope,promptId}=row
  const source=prompts.get(promptId)
  const origin=scope==='public'?'公共分享':prompts.get(id)?.origin??(source?`来自「${source.title}」`:'我的素材')
  return {id,version,kind,scope,origin,...content(row),...source&&{promptId}}
 })
}

// 相邻字对的重合度只用于排列候选，不能据此认定等价或覆盖旧素材。
const normalize=s=>s.trim().replace(/\s+/gu,' ').toLowerCase()
function pairs(text,max=Infinity){
 const result=new Set()
 let previous=''
 for(const char of text){
  if(previous)result.add(previous+char)
  if(result.size>max)return null
  previous=char
 }
 return result
}
function similarity(queryPairs,field){
 if(queryPairs.size<2||field.length<3)return 0
 // 即使查询的字对全部命中，候选字对超过三倍时得分也严格小于 0.5。
 const candidate=pairs(field,3*queryPairs.size)
 if(!candidate)return 0
 let common=0
 for(const key of candidate)if(queryPairs.has(key))common++
 return 2*common/(candidate.size+queryPairs.size)
}
export function materials(run){
 function pick(ids){
  check(Array.isArray(ids)&&ids.length<=10,'一次最多选择 10 条素材')
  if(!ids.length)return []
  const {items}=run({op:'list',cover:false})
  const wanted=new Set(ids)
  const rows=new Map(visible(run,items.filter(x=>wanted.has(x.id)),items).map(x=>[x.id,x]))
  return ids.map(id=>{
   check(rows.has(id),'素材不存在或不可见，请重新选择')
   return rows.get(id)
  })
 }
 function ranked(query,rows){
  const q=normalize(query)
  if(!q)return []
  const keys=pairs(q),hits=[],exact=query.trim()
  for(const row of rows){
   const {title,text,origin,browseCategory,avoid,usage,styleText}=row
   let score=0,match='关键词'
   if(exact===text.trim()){score=3;match='重复'}
   else {
    const name=normalize(title),body=normalize(text)
    if(name.includes(q)||body.includes(q)||[origin,browseCategory,avoid,usage,styleText].some(x=>x&&normalize(x).includes(q)))score=2
    else {
     score=Math.max(similarity(keys,name),similarity(keys,body))
     if(score<0.5)continue
     match='相似'
    }
   }
   hits.push({score,row:{...row,match}})
  }
  return hits.sort((a,b)=>b.score-a.score).map(x=>x.row)
 }
 function search(q){
  check(typeof q==='string'&&q.length<=20000,'请提供有效的素材关键词')
  return q.trim()?ranked(q,visible(run)).slice(0,10):[]
 }
 function historical(mode,id){
  if(mode==='history'){
   const {events}=run({op:'history',scope:'mine',details:true})
   return events.flatMap(({id:batch,at,executor,changes})=>changes.map(({id,title,kind,action,undone})=>
    ({batch,at,executor,id,title,kind,action,undone})))
  }
  const current=mode==='versions'?pick([id])[0]:null
  check(!current||current.scope==='mine','只能查看本人素材的历史版本')
  const {items}=run({op:mode,scope:'mine',id,cover:false})
  // 旧文本不标当前空间，避免当成已查看的现版；恢复时仍需批次及当前版本。
  return items.map(({batch,at,asset})=>({batch,at,id:asset.id,kind:asset.kind,...content(asset),...current&&{version:current.version}}))
 }
 function related(mode,id,scope,items,rows){
  const index=rows.findIndex(x=>x.id===id&&(scope==='all'||scope===x.scope))
  check(index!==-1,'素材不存在或不可见，请重新选择')
  const row=rows[index],raw=items[index]
  const prompt=row.promptId&&rows.find(x=>x.id===row.promptId&&x.kind==='prompt')
  if(mode==='source'){
   const jobIds=row.scope==='mine'?run({op:'sourceImages',id,scope:'mine'}).items.map(x=>x.jobId):[]
   return [{...row,jobIds,...prompt&&{prompt}}]
  }
  const result=[]
  if(prompt)result.push({...prompt,relation:'拆自'})
  rows.forEach((x,i)=>{
   if(x.promptId===id)result.push({...x,relation:'拆出'})
   if(row.scope!==x.scope)return
   if(raw.refs.includes(x.id))result.push({...x,relation:'引用'})
   if(items[i].refs.includes(id))result.push({...x,relation:'被引用'})
  })
  // 固定副本没有可验证的原编号，不凭同名或相同正文猜测双向引用。
  for(const {kind,title,text} of raw.snapshots??[])result.push({kind,title,text,relation:'固定副本'})
  return result
 }
 function query(input){
  const {mode,id,batch,kind,scope='all',category,q='',page=1,limit=10}=input??{}
  check(Number.isSafeInteger(page)&&page>0&&Number.isInteger(limit)&&limit>=1&&limit<=10,'请指定有效页码，每页最多 10 条')
  check(['mine','public','all'].includes(scope)&&[undefined,'prompt','term','plan'].includes(kind),'请选择有效的范围和类型')
  check(category===undefined||typeof category==='string'&&category.trim(),'请选择有效的分类')
  check(typeof q==='string'&&q.length<=20000&&(mode!=='search'||q.trim()),'请提供有效的素材关键词')
  function paginate(rows){
   const start=(page-1)*limit
   return {items:rows.slice(start,start+limit),total:rows.length,page,limit,hasMore:start+limit<rows.length}
  }
  const matches=x=>(!kind||x.kind===kind)&&(!category||x.browseCategory===category)
  if(['versions','history','trash'].includes(mode)){
   check(scope!=='public','只能查询本人的历史记录')
   const rows=historical(mode,id).filter(x=>matches(x)&&(id===undefined||x.id===id)&&(batch===undefined||x.batch===batch))
   return paginate(q.trim()?rows.filter(x=>normalize(`${x.title} ${x.text??''}`).includes(normalize(q))):rows)
  }
  check(['list','search','recent','stats','categories','source','references'].includes(mode),'请选择有效的查询方式')
  const {items}=run({op:'list',cover:false})
  if(mode==='source'||mode==='references')return paginate(related(mode,id,scope,items,visible(run,items)))
  let rows=items.filter(x=>matches(x)&&(scope==='all'||x.scope===scope)&&(id===undefined||id===x.id))
  if(q.trim())rows=ranked(q,visible(run,rows,items))
  else if(mode==='list'){
   const result=paginate(rows)
   result.items=visible(run,result.items,items)
   return result
  }
  if(mode==='recent'){
   if(!q.trim())rows=visible(run,rows,items)
   // 没有时间记录的旧素材和公共素材只按入库顺序排列，不能推断收录日期。
   const hits=new Map(rows.map(x=>[x.id,x]))
   rows=items.filter(x=>hits.has(x.id)).reverse().map(x=>({...hits.get(x.id),added:x.added??null}))
   rows.sort((a,b)=>b.added-a.added)
  }
  if(mode==='stats'||mode==='categories'){
   const counts=field=>Object.fromEntries(Object.entries(Object.groupBy(rows.filter(x=>x[field]),x=>x[field])).map(([key,group])=>[key,group.length]))
   const byCategory=counts('browseCategory')
   if(mode==='categories')return paginate(Object.entries(byCategory).map(([category,count])=>({category,count})))
   return {items:[],total:rows.length,page,limit,hasMore:false,byKind:counts('kind'),byScope:counts('scope'),byCategory}
  }
  return paginate(rows)
 }
 function prepare(proposal,extended=false){
  const {action,kind,id,version,scope}=proposal??{}
  check(['save','edit','delete'].includes(action)&&['prompt','plan','term'].includes(kind),'请选择允许的素材操作')
  check(scope===undefined||scope==='mine','只能修改自己的私人素材')
  let current
  if(action==='save')check(id===undefined&&version===undefined,'新增素材不能指定编号或版本')
  else {
   current=pick([id])[0]
   check(current.scope==='mine'&&current.kind===kind,'只能修改自己的同类私人素材')
   check(version===current.version,'素材版本已变化，请重新核对')
   if(action==='delete')return {action,kind,id,version,...content(current)}
  }
  const title=proposal.title===undefined?current?.title:proposal.title
  const text=proposal.text===undefined?current?.text:proposal.text
  check(typeof title==='string'&&title.trim()&&[...title.trim()].length<=120,'请提供 1 至 120 字的标题')
  check(typeof text==='string'&&text.trim()&&text.length<=20000,'请提供不超过两万字的正文')
  if(kind==='term'&&!current){
   check(typeof proposal.quote==='string'&&proposal.quote.length<=20000,'请提供有效的小词引文')
   const {items,duplicates}=prepareTerms([proposal],run({op:'list',cover:false}).items)
   check(!duplicates,'已有相同的小词，请直接复用')
   check(items.length,'请核对小词名称、正文、分类、视觉职责和引文，一条只写一个效果')
   const {status,...term}=items[0]
   return {action,...term}
  }
  check(extended||!current||kind!=='prompt'||text===current.text,'完整提示词只能改标题，请将新原文另存')
  const fields={title:title.trim(),text,...planFields(proposal,current)}
  if(kind==='term'){
   check([...fields.title].length<=24,'小词名称最多 24 字')
   fields.text=text.trim()
    if(current.browseCategory)fields.browseCategory=current.browseCategory
    if(extended&&proposal.browseCategory!==undefined){
     check(categoryNames.includes(proposal.browseCategory),'小词分类无效')
     fields.browseCategory=proposal.browseCategory
    }
  }
  if(!current)return {action,kind,...fields}
  const before=content(current)
  check(!isDeepStrictEqual(fields,before),'素材内容没有变化')
  return {action,kind,id,version,before,...fields}
 }

 // 仅由会话层在本人点头后，传入服务端保存的预览。绝不透传模型指定的操作或参数。
 function approve(prepared){
  const checked=prepare(prepared)
  check(isDeepStrictEqual(checked,prepared),'预览已变化，请重新核对')
  const {action,before,...item}=checked
  const {kind,id,version,title}=item
  let result
  if(action==='delete')result=run({op:'delete',id,version})
  else if(action==='edit'&&kind==='prompt')result=run({op:'metadata',id,version,title})
  else if(action==='save'&&kind==='term'){
   result=run({op:'smartSave',sourceId:randomUUID(),terms:[{...item,status:'machine-only'}]})
   check(result.added===1,'已有相同的小词，请直接复用')
   return {ok:true,batch:result.batch,id:result.newTerms[0].id,title}
  }
  else result=run({op:'save',items:[item]})
  return {ok:true,batch:result.batch,id:id??result.items[0].id,title}
 }
 function prepareItem(raw){
  const {action,kind,id,batch,version,scope}=raw
  check(!scope||scope==='mine','只能操作本人素材')
  if(action==='undo'){
   const changes=historical('history').filter(x=>x.batch===batch&&!x.undone)
   const ids=raw.ids??changes.map(x=>x.id)
   check(Array.isArray(ids)&&ids.length&&new Set(ids).size===ids.length,'请选择本人的有效操作')
   const titles=ids.map(key=>{
    const row=changes.find(x=>x.id===key);check(row,'原操作已变化，请重新核对')
    return `${({create:'撤回新增',edit:'还原修改',delete:'恢复删除',share:'撤回申请',restore:'撤回恢复'})[row.action]??'撤销'}：${row.title}`
   })
   return {action,batch,ids,title:`撤销 ${ids.length} 项变更`,text:titles.join('\n')}
  }
  if(action==='share'){
   const current=pick([id])[0]
   check(current.scope==='mine'&&current.version===version&&current.kind===kind,'请重新查看本人的最新素材')
   return {action,kind,id,version,...content(current)}
  }
  if(action==='restore'||action==='restoreVersion'){
   const old=historical(action==='restore'?'trash':'versions',id).find(x=>x.id===id&&x.batch===batch)
   check(old&&old.kind===kind&&old.version===version,'恢复对象已变化，请重新核对')
   return {action,...old,...version&&{before:content(pick([id])[0])}}
  }
  return prepare(raw,true)
 }
 function approveItems(items){
  const checked=items.map(prepareItem)
  check(isDeepStrictEqual(checked,items),'预览已变化，请重新核对')
  return approvedBatch(run,checked)
 }
 return {pick,search,query,prepare,approve,prepareItem,approveItems,undoBatch:batch=>undoApprovedBatch(run,batch)}
}
