// 草稿不是写入凭据。只允许修改四个创作字段，依据和来源始终取自原候选。
import {randomUUID,createHash} from 'node:crypto'
import {termKeys,termIssue} from './smart-terms.mjs'

const editable=['title','text','browseCategory','visualRole']
const fields=[...editable,'quote','sourcePromptId','sourcePromptVersion']
function requireDraft(ok,reason){if(!ok)throw Error(reason)}
export function candidate(raw,visible){
 const item={}
 for(const k of fields){
  if(k.startsWith('source')&&raw[k]===undefined)continue
  item[k]=typeof raw[k]==='string'?raw[k]:''
 }
 if(item.sourcePromptId!==undefined||item.sourcePromptVersion!==undefined){
  const source=visible.find(x=>x.kind==='prompt'&&x.scope==='mine'&&x.id===item.sourcePromptId&&x.version===item.sourcePromptVersion)
  if(!source){delete item.sourcePromptId;delete item.sourcePromptVersion;item.invalidSource=true}
 }
 return item
}
export function draftBatch(items){
 requireDraft(Array.isArray(items)&&items.length>0&&items.length<=100,'每条回复可保留 1 至 100 个候选')
 requireDraft(JSON.stringify(items).length<=500000,'候选内容太长，请分批整理')
 return {revision:randomUUID(),items}
}
export function checkedTerms(items,materials,prior=[],indices){
 const seen=new Set(prior.filter(x=>x.kind==='term'&&x.action==='save').flatMap(termKeys))
 const ready=[],accepted=[],errors=[]
 let prepare
 for(const [i,row] of items.entries()){
   delete row.issue;delete row.savedBy;delete row.duplicate;delete row.retryable
  try{
   requireDraft(!row.invalidSource,'来源未核实，请重新选择原提示词')
   const issue=termIssue(row);requireDraft(!issue,issue)
   const values=Object.fromEntries(fields.filter(k=>row[k]!==undefined).map(k=>[k,row[k]]))
   prepare??=materials.termBatch?.()??materials.prepareItem
   const p=prepare({action:'save',kind:'term',...values})
   const keys=termKeys(p)
   if(keys.some(k=>seen.has(k)))throw Object.assign(Error('与本批另一项正文重复'),{duplicateTerm:true})
   keys.forEach(k=>seen.add(k));ready.push(p);accepted.push(i)
  }catch(e){
    if(e.duplicateTerm)row.duplicate=true
    row.issue=e instanceof TypeError?'无法校验，请重新核对':e.message.slice(0,160)
    if(!row.duplicate)errors.push(`第 ${(indices?.[i]??i)+1} 项：${row.issue}`)
  }
 }
 return {ready,accepted,errors}
}
export function selectDraft(target,revision,changes,materials,prior){
 const draft=target?.termDraft
 requireDraft(draft&&draft.revision===revision&&!draft.proposalId,'候选已变化或已有待确认提案，请刷新核对')
 requireDraft(Array.isArray(changes)&&changes.length&&changes.length<=draft.items.length,'请勾选候选小词')
 const seen=new Set(),items=structuredClone(draft.items)
 const rows=changes.map(change=>{
  const n=change?.index
  requireDraft(Number.isInteger(n)&&items[n]&&!seen.has(n),'候选编号无效或重复')
  if(draft.closed)requireDraft(pendingTerm(items[n]),'已结束的收录不能重新编辑，请到词库单独修改')
  seen.add(n)
  for(const [k,v] of Object.entries(change))if(k!=='index'){
   requireDraft(editable.includes(k)&&typeof v==='string','只能编辑小词名称、正文、分类和画面作用')
   items[n][k]=v
  }
  return items[n]
 })
 const next=draftBatch(items),{ready,accepted,errors}=checkedTerms(rows,materials,prior,changes.map(c=>c.index))
 if(draft.closed)next.closed=true
 return {next,ready,errors,indices:accepted.map(i=>changes[i].index)}
}
const pendingTerm=row=>!!(row.issue||row.retryable)&&!row.savedBy&&!row.duplicate&&!row.completed

// 点击即确认。只接收用户勾选的新增项，拒绝替换依据、批量混入其他动作或缩小出错的选择集。
export function collectSelection(target,body,materials){
 const draft=target?.termDraft
 requireDraft(body.previewVersion===5,'请刷新页面，核对最新候选再收录')
 requireDraft(draft&&draft.revision===body.revision&&!draft.proposalId,'候选已变化，请刷新后核对')
 const changes=body.items
 if(draft.finished)requireDraft(Array.isArray(changes)&&changes.length&&changes.every(c=>draft.items[c?.index]&&pendingTerm(draft.items[c.index])),'已结束的收录不能再修改，请到词库单独修改')
 const selected=selectDraft(target,body.revision,changes,materials)
 const {next,ready}=selected
 if(draft.finished)next.closed=true
 const priorDuplicates=next.items.filter((x,i)=>x.duplicate&&!x.completed&&!changes.some(c=>c.index===i))
 if(!draft.finished&&priorDuplicates.length)checkedTerms(priorDuplicates,materials,ready)
 if(priorDuplicates.some(x=>!x.duplicate)||changes.some(({index})=>pendingTerm(next.items[index])||!!draft.items[index].duplicate!==!!next.items[index].duplicate)){
  if(draft.finished)for(const i of selected.indices)next.items[i].retryable=true
  next.notice='所选内容有变化或缺项，本次未写入。请核对后再收录。'
  target.termDraft=next;return
 }
 if(!ready.length){next.closed=true;target.termDraft=next;return}
 return selected
}

// 只在展示时从服务端历史计算，旧卡也能收折。独立记录已撤销，不将其重新变成编辑任务。
function finishSummary(draft,history){
 const receipts=history.filter(({receipt:r})=>r.approved&&!r.approving)
 if(!draft.closed&&!receipts.length&&!draft.items.every(x=>x.duplicate))return
 const done=new Set(),active=new Set(),receiptIds=[],mergedIds=[]
 for(const {receipt,indices,offset} of receipts){
  if(receipt.directTerms&&!receiptIds.includes(receipt.id))receiptIds.push(receipt.id)
  // 只合并属于同一候选卡的纯小词回执，保留跨卡和混合业务的完整审批历史。
  const links=receipt.draftLinks
  if(!receipt.directTerms&&!mergedIds.includes(receipt.id)&&links.every(l=>l.id===links[0].id)&&
    links.reduce((sum,l)=>sum+l.indices.length,0)===receipt.proposal.items.length&&
    receipt.proposal.items.every(p=>p.kind==='term'&&p.action==='save'))mergedIds.push(receipt.id)
  indices.forEach((n,i)=>{if(receipt.selected?.includes(offset+i)){done.add(n);if(!receipt.undone&&!receipt.undoneIndices?.includes(offset+i))active.add(n)}})
 }
 const other=draft.items.filter((_,i)=>!done.has(i))
 const duplicates=other.filter(x=>x.duplicate).length,remaining=other.filter(pendingTerm).length
 draft.items.forEach((row,i)=>{row.outcome=active.has(i)?'已收录':done.has(i)?'已撤销':row.duplicate?'重复跳过':row.retryable?'可补收':pendingTerm(row)?'未通过':'未选'})
 return {added:active.size,duplicates,remaining,skipped:other.length-duplicates-remaining,mergedIds,receiptIds,receiptId:receiptIds.at(-1),undone:done.size>0&&!active.size}
}
export function attachDraft(target,receipt,result,offset=0){
 const {next,indices}=result
 target.termDraft=next
 if(!indices.length)return
 next.proposalId=receipt.id
 const links=receipt.draftLinks??=[]
 links.push({id:target.id,indices,offset})
}
export function releaseDraft(session,receipt){
 const touched=new Set()
 for(const link of receipt.draftLinks??[]){
  const draft=session.messages.find(m=>m.id===link.id)?.termDraft
  if(draft?.proposalId!==receipt.id)continue
  if(receipt.selected)link.indices.forEach((n,i)=>{
   if(receipt.selected.includes(link.offset+i))Object.assign(draft.items[n],{issue:'已收录，请勿重复提交',savedBy:receipt.id})
  })
  touched.add(draft)
 }
 // 一张卡可以被分次引用，处理完所有偏移才解锁。回退再升级时读到同一终态也要产生相同版本。
 for(const draft of touched){delete draft.proposalId;draft.revision=receipt.id}
}
export function reconcileDrafts(session,materials){
 const byId=new Map(session.messages.map(m=>[m.id,m]))
 const history=new Map()
 let undone
 for(const r of session.messages){
  if(!r.approvedBatch||r.undone||!r.draftLinks?.length||!r.selected)continue
  undone??=materials.termUndoHistory?.()??new Map()
  const flags=undone.get(r.approvedBatch)
  if(!flags||flags.length!==r.selected.length)continue
  r.undoneIndices=[...r.selected].sort((a,b)=>a-b).filter((_,i)=>flags[i])
  if(flags.every(Boolean))r.undone=true
 }
 for(const receipt of session.messages)for(const link of receipt.draftLinks??[]){
  if(!history.has(link.id))history.set(link.id,[])
  history.get(link.id).push({...link,receipt})
 }
 for(const m of session.messages){
  const draft=m.termDraft
  if(!draft)continue
  delete draft.finished
  const receipt=byId.get(draft.proposalId)
  if(receipt&&!receipt.approving&&(receipt.approved||receipt.rejected))releaseDraft(session,receipt)
  for(const row of draft.items){
   if(['已有相同的小词，请直接复用','与本批另一项正文重复'].includes(row.issue))row.duplicate=true
   const saved=byId.get(row.savedBy)
    if(!saved||saved.approving)continue
    const partial=saved.draftLinks?.some(l=>l.id===m.id&&l.indices.some((n,i)=>draft.items[n]===row&&saved.undoneIndices?.includes(l.offset+i)))
    if(!saved.undone&&!partial)continue
   checkedTerms([row],materials)
   row.completed=true
   // 兼容旧程序完成的撤销。只读刷新不得生成不同的版本号。
   draft.revision=createHash('sha256').update(JSON.stringify([draft.revision,saved.id,'undo'])).digest('hex').slice(0,32)
  }
  const finished=finishSummary(draft,history.get(m.id)??[])
  if(finished)draft.finished=finished
 }
}
