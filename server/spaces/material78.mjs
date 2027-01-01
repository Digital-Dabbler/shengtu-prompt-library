// 只读取会话可见的素材视图；普通查询不返回图片、原始账本或操作接口。
import {isDeepStrictEqual} from 'node:util'
import {randomUUID} from 'node:crypto'
import {planFields,privatePlanFields} from './plans.mjs'
import {prepareTerms,termEditFields,termIssue,termKeys} from './smart-terms.mjs'
import {libraryImage} from './photo72.mjs'
import {checkPhoto,planCover} from './media.mjs'
import {approvedBatch,undoApprovedBatch,categoryNames} from './service.mjs'
import {legacyDependency} from './ledger.mjs'

function check(ok,message){if(!ok)throw Error(message)}
function content(row,shared=row.scope==='public'){
 const {title,text,browseCategory,visualRole}=row
 return {title,text,...(shared?planFields(row):privatePlanFields(row)),...browseCategory&&{browseCategory},
  ...!shared&&row.kind==='term'&&visualRole&&{visualRole}}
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
  const origin=scope==='public'?'公共分享':prompts.get(id)?.origin??(source?`来自「${source.title}」`:row.termOrigin||'我的素材')
  return {id,version,kind,scope,origin,star:row.star===true,...content(row),...source&&{promptId},...source&&row.sourcePromptVersion&&{sourcePromptVersion:row.sourcePromptVersion}}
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
   const {title,text,origin,browseCategory,visualRole,avoid,usage,styleText}=row
   let score=0,match='关键词'
   if(exact===text.trim()){score=3;match='重复'}
   else {
    const name=normalize(title),body=normalize(text)
    if(name.includes(q)||body.includes(q)||[origin,browseCategory,visualRole,avoid,usage,styleText].some(x=>x&&normalize(x).includes(q)))score=2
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
 function checkDuplicates(texts){
  check(Array.isArray(texts)&&texts.length>0&&texts.length<=10,'每批最多核对 10 项')
  const matches=new Map(texts.map((text,i)=>{
   check(typeof text==='string'&&text.length<=20000,`批量查重第 ${i+1} 条：请提供有效的素材关键词`)
   return [text.trim(),[]]
  }))
  for(const {text,id,version,kind,scope,title} of run({op:'list',cover:false}).items){
   const hit=text&&matches.get(text.trim())
   if(hit&&hit.length<10)hit.push({id,version,kind,scope,title})
  }
  return texts.map((text,i)=>({index:i+1,matches:matches.get(text.trim())}))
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
  if(mode==='termGaps'){
   check(scope!=='public'&&(!kind||kind==='term'),'只能检查本人小词的缺项')
   const {items}=run({op:'list',scope:'mine',cover:false})
   const terms=items.filter(x=>x.scope==='mine'&&x.kind==='term'&&matches(x)&&(id===undefined||id===x.id))
   const rows=visible(run,terms,items),selected=q.trim()?ranked(q,rows):rows
   const byField={title:0,text:0,browseCategory:0,visualRole:0},keys=Object.keys(byField),gaps=[]
   for(const row of selected){
    const missing=keys.filter(key=>key==='browseCategory'?!categoryNames.includes(row[key]):!row[key]?.trim())
    for(const key of missing)byField[key]++
    if(missing.length)gaps.push({...row,missing})
   }
   return {...paginate(gaps),checked:selected.length,byField}
  }
  if(mode==='preference'){
   check(scope!=='public','只能查询本人的创作偏好')
   return {items:[],preference:run({op:'readPreference'}).preference}
  }
  if(['versions','history','trash'].includes(mode)){
   check(scope!=='public','只能查询本人的历史记录')
   const rows=historical(mode,id).filter(x=>matches(x)&&(id===undefined||x.id===id)&&(batch===undefined||x.batch===batch))
   return paginate(q.trim()?rows.filter(x=>normalize(`${x.title} ${x.text??''} ${x.visualRole??''}`).includes(normalize(q))):rows)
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
 // 仅供一次同步校验使用，不能跨轮、跨确认复用可见范围。
 function termBatch(){
  const sources=new Map(),keys=new Set()
  for(const row of run({op:'list',cover:false}).items){
   if(row.kind==='prompt'&&row.scope==='mine')sources.set(row.id,row)
   if(row.kind==='term'&&row.text?.trim())for(const key of termKeys(row))keys.add(key)
  }
  const snapshot={sources,keys}
  return raw=>prepareItem(raw,snapshot)
 }
 function prepare(proposal,extended=false,snapshot){
  const {action,kind,id,version,scope}=proposal??{}
  check(['save','edit','delete'].includes(action)&&['prompt','plan','term'].includes(kind),'请选择允许的素材操作')
  if(proposal.media!==undefined)check(extended&&action!=='delete'&&kind!=='term','图片仅支持方案或提示词的新增与编辑提案')
  check(scope===undefined||scope==='mine','只能修改自己的私人素材')
  let current
  if(action==='save')check(id===undefined&&version===undefined,'新增素材不能指定编号或版本')
  else {
   current=pick([id])[0]
   check(current.scope==='mine'&&current.kind===kind,'只能修改自己的同类私人素材')
   check(version===current.version,'素材版本已变化，请重新核对')
   if(kind==='term'&&(action==='delete'||typeof proposal.text==='string'&&proposal.text.trim()!==current.text))legacyDependency(run({op:'list',scope:'mine',cover:false}).items,id)
   if(action==='delete')return {action,kind,id,version,...content(current)}
  }
  const title=proposal.title===undefined?current?.title:proposal.title
  const text=proposal.text===undefined?current?.text:proposal.text
  check(typeof title==='string'&&title.trim()&&[...title.trim()].length<=120,'请提供 1 至 120 字的标题')
  check(typeof text==='string'&&text.trim()&&text.length<=20000,'请提供不超过两万字的正文')
  if(kind==='term'&&!current){
   check(typeof proposal.quote==='string'&&proposal.quote.length<=20000,'请提供有效的小词引文')
   const {items,duplicates}=prepareTerms([proposal],snapshot?[]:run({op:'list',cover:false}).items)
   if(duplicates||snapshot&&items.length&&termKeys(items[0]).some(k=>snapshot.keys.has(k)))throw Object.assign(Error('已有相同的小词，请直接复用'),{duplicateTerm:true})
   check(items.length,termIssue(proposal)||'请核对小词字段')
   const {status,...term}=items[0]
   return {action,...term}
  }
  check(extended||!current||kind!=='prompt'||text===current.text,'完整提示词只能改标题，请将新原文另存')
  const fields={title:title.trim(),text,...privatePlanFields(proposal,current)}
  if(proposal.media!==undefined){
   const {media}=proposal
   check(media===null?!!current:typeof media==='string'&&media.length>0,'请选择有效图片，新增时不可移除图片')
   fields.media=media===null?null:kind==='plan'?planCover(media):checkPhoto(media)
   if(!current&&kind==='prompt'){
    const mine=run({op:'list',scope:'mine',cover:false}).items
    check(!mine.some(x=>x.kind==='prompt'&&x.text.trim()===text.trim()),'已有相同正文的提示词，请编辑原提示词的配图')
   }
  }
  if(kind==='term'){
   check([...fields.title].length<=24,'小词名称最多 24 字')
   fields.text=text.trim()
   Object.assign(fields,termEditFields({...proposal,...fields},current))
  }
  if(!current)return {action,kind,...fields}
  const before=content(current)
  if(fields.media!==undefined)before.media=libraryImage(run,id,version)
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
 function prepareItem(raw,snapshot){
  const {action,kind,id,batch,version,scope}=raw
  check(!scope||scope==='mine','只能操作本人素材')
  check(raw.media===undefined||action==='edit'||action==='save','本操作不允许附带图片')
  if(raw.sourcePromptId!==undefined||raw.sourcePromptVersion!==undefined){
   check(action==='save'&&kind==='term','只有新增小词时才能指定来源提示词')
   const source=snapshot?snapshot.sources.get(raw.sourcePromptId):pick([raw.sourcePromptId])[0]
   check(source?.scope==='mine'&&source.kind==='prompt'&&source.version===raw.sourcePromptVersion,'来源提示词不可用或版本已变化')
   const term=prepare(raw,true,snapshot)
   check(source.text.includes(term.quote),'引文必须是来源提示词中的连续原文')
   return {...term,sourcePromptId:source.id,sourcePromptVersion:source.version,sourcePromptTitle:source.title}
  }
  if(action==='star'){
   const current=pick([id])[0]
   check(current.version===version&&current.kind===kind,'请重新查看最新素材')
   check(typeof raw.star==='boolean'&&current.star!==raw.star,'请核对当前收藏状态')
   return {action,kind,id,version,title:current.title,originScope:current.scope,summary:[...current.text].slice(0,80).join(''),star:raw.star,before:{star:current.star}}
  }
  if(action==='preference'){
   check(kind===undefined&&id===undefined&&version===undefined,'创作偏好不是素材')
   check(typeof raw.text==='string'&&raw.text.length<=1000,'偏好请填写不超过一千字的文字')
   const text=raw.text.trim(),before={text:run({op:'readPreference'}).preference}
   check(text!==before.text,'创作偏好没有变化')
   return {action,title:'我的创作偏好',text,before}
  }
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
   return {action,kind,id,version,...content(current,true)}
  }
  if(action==='restore'||action==='restoreVersion'){
   const old=historical(action==='restore'?'trash':'versions',id).find(x=>x.id===id&&x.batch===batch)
   check(old&&old.kind===kind&&old.version===version,'恢复对象已变化，请重新核对')
   const result={action,...old,...version&&{before:content(pick([id])[0])}}
   if(kind!=='term'){
    const {asset}=run({op:action==='restore'?'trash':'versions',scope:'mine',id,batch}).items[0]
    check(!asset.restoreIssue,asset.restoreIssue)
    result.historyImage=asset.cover??asset.image??null
    if(version)result.currentImage=libraryImage(run,id,version)
   }
   return result
  }
  return prepare(raw,true,snapshot)
 }
 function previewLegacy(item){
  if(item.kind==='term'&&['edit','delete','restore','restoreVersion'].includes(item.action)&&item.visualRole===undefined&&item.before?.visualRole===undefined){
   const updated=prepareItem(item),original=structuredClone(updated)
   delete original.visualRole
   if(original.before)delete original.before.visualRole
   check(isDeepStrictEqual(original,item),'小词预览已变化，请重新生成')
   return updated
  }
  if(!['restore','restoreVersion'].includes(item.action)||item.kind==='term'||item.historyImage!==undefined)return item
  const updated=prepareItem(item)
  const {historyImage,currentImage,...original}=updated
  check(isDeepStrictEqual(original,item),'历史预览已变化，请重新生成')
  return updated
 }
 function approveItems(items){
  const checkTerm=items.some(x=>x.kind==='term'&&x.action==='save')?termBatch():null
  const checked=items.map(item=>item.kind==='term'&&item.action==='save'?checkTerm(item):prepareItem(item))
  check(isDeepStrictEqual(checked,items),'预览已变化，请重新核对')
  const prompts=checked.filter(x=>x.action==='save'&&x.kind==='prompt')
  for(const item of prompts)if(item.media){
   check(!prompts.some(x=>x!==item&&x.text.trim()===item.text.trim()),'同批带图提示词正文重复，请只选择一条')
  }
  return approvedBatch(run,checked)
 }
 function termUndoHistory(){
  const {events}=run({op:'history',scope:'mine',details:true})
  return new Map(events.filter(e=>e.changes.some(c=>c.undone)).map(e=>[e.id,e.changes.map(c=>!!c.undone)]))
 }
 return {pick,search,checkDuplicates,query,prepare,approve,prepareItem,termBatch,previewLegacy,approveItems,termUndoHistory,libraryImage:(id,version)=>libraryImage(run,id,version),undoBatch:batch=>undoApprovedBatch(run,batch)}
}
