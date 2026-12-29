// 演练版只接收已授权的投稿副本与公共状态。服务层负责本库审核权限和最后的原子提交。
import {createHash,randomUUID} from 'node:crypto';
import {apply,undo} from './ledger.mjs';
import {planFields} from './plans.mjs';
import {collected,copyText,precheck,signature,waiting} from './submissions.mjs';

const key = item => JSON.stringify([item.kind,item.title,item.text,item.refs??[],item.snapshots??[],planFields(item)]);

function classify(entry,existing,assets) {
  if (existing.has(key(entry))) return {category:'duplicate'};
  // 仅用于展示两种审核路径，不判断实际表达质量或语义相似度。
  if (entry.kind!=='plan' && entry.title.startsWith('待整理')) {
    const cleaned=entry.text.replace(/\s+/gu,' ').trim();
    return {category:'edit',suggestion:cleaned===entry.text ? `画面表现：${entry.text}` : cleaned};
  }
  if (entry.title.startsWith('相似')) {
    const name=entry.title.slice(2).trim();
    const reference=assets.find(x=>x.kind===entry.kind && x.title===name);
    const similar=reference ? `公共版本「${reference.title}」：${reference.text}` : '模拟相似提示：没有找到同名公共版本，请人工判断差异。';
    return {category:'similar',similar};
  }
  return {category:'ready'};
}

function summarize(queue,assets,existing,integrated,policyVersion) {
  const groups=new Map();
  const history=[];
  for (const entry of queue) {
    for (const {action,at,reason} of entry.decisions??[]) history.push({title:entry.title,action,at,...(reason?{reason}:{})});
    if (!waiting(entry) || (integrated&&collected(entry,existing))) continue;
    // 不同投稿者授权的图片必须分别核对，正文去重仍按原规则。
    const groupKey=integrated?signature(entry):JSON.stringify([key(entry),entry.imageId??null,entry.browseCategory??null]);
    if (!groups.has(groupKey)) groups.set(groupKey,[]);
    groups.get(groupKey).push(entry);
  }
  const byId=new Map();
  const items=[];
  for (const entries of groups.values()) {
    const first=entries[0],{id}=first;
    const result=integrated?precheck(first,assets):classify(first,existing,assets);
    const item={id,...copyText(first),hasImage:!integrated && !!first.imageId,...result,count:entries.length,
      deferred:integrated?entries.some(e=>e.deferred===true):entries.every(e=>e.deferred===true)};
    // 版本同时绑定审核时看到的建议、成员列表和暂缓次数，不暴露投稿者身份。
    item.version=createHash('sha256').update(JSON.stringify([item,policyVersion,entries.map(e=>[e.id,e.decisions?.length??0,e.imageId])])).digest('hex');
    items.push(item);
    byId.set(id,{item,entries});
  }
  history.reverse().sort((a,b)=>b.at.localeCompare(a.at));
  return {items,history,byId};
}

export function review(request,queue,state,actor,{integrated=false,policyVersion}={}) {
  const identify=integrated?signature:key;
  const existing=new Set(state.assets.map(identify));
  const nextQueue=request.op==='report' ? queue : structuredClone(queue);
  const {items,history,byId}=summarize(nextQueue,state.assets,existing,integrated,policyVersion);
  if (request.op==='report') return {result:{items,history,...(integrated?{examples:queue.some(x=>x.example)}:{})}};
  if (request.op!=='decide' || actor.executor!=='person') throw Error('必须由审核人本人确认');
  if (!Array.isArray(request.decisions) || !request.decisions.length) throw Error('请选择要审核的内容');
  const at=new Date().toISOString();
  const additions=[];
  const accepted=[];
  for (const {id,action,version,reason} of request.decisions) {
    const group=byId.get(id);
    if (!group || version!==group.item.version) throw Error('投稿或审核结果已变化，请刷新后重试');
    byId.delete(id);
    const {item,entries}=group;
    if(integrated && request.decisions.length>1) {
      if(action!=='approve'||item.category!=='ready'||item.deferred) throw Error('批量操作仅限可通过项');
    }
    if (action==='approve' || action==='edited') {
      if(integrated && item.deferred) throw Error('暂缓稿请先恢复后再发布');
      if (action==='edited' && !item.suggestion) throw Error('没有可采用的整理建议');
      const asset={...copyText(item),text:action==='edited'?item.suggestion:item.text,refs:[],submission:id};
      if(item.hasImage && item.kind==='prompt') asset.imageId=randomUUID();
      if(integrated && action==='edited' && existing.has(identify(asset))){
        for(const entry of entries){entry.matchedKey=identify(asset);entry.revision=randomUUID();}
        (entries[0].decisions??=[]).push({action:'collected',at,by:actor.account,count:entries.length});
        continue;
      }
      if (existing.has(identify(asset))) throw Error('已有完全重复的内容，请核对后重新选择');
      existing.add(identify(asset));
      additions.push(asset);
      accepted.push(entries);
    } else if (action==='reject') {
      if(integrated && (typeof reason!=='string'||!reason.trim()||reason.length>300)) throw Error('请填写不超过300字的退回原因');
      for (const entry of entries) entry.rejected={at,by:actor.account,...(integrated?{reason:reason.trim()}:{})};
    } else if (action!=='defer' && !(action==='resume' && item.deferred)) throw Error('不支持的审核方式');
    if(integrated) for(const entry of entries) entry.revision=randomUUID();
    for (const entry of entries) entry.deferred=action==='defer';
    const log=entries[0].decisions??=[];
    log.push({action,at,by:actor.account,count:entries.length,...(integrated&&action==='reject'?{reason:reason.trim()}:{})});
  }
  const nextState=additions.length ? apply(state,actor,additions) : state;
  const result={ok:true};
  if(additions.length) {
    const event=nextState.events.at(-1);
    for(const [i,entries] of accepted.entries()) {
      const change=event.changes[i];
      change.submissions=entries.map(e=>e.id);
      for(const entry of entries) entry.published={batch:event.id,by:actor.account,at};
    }
    if(integrated) Object.assign(result,{batch:event.id,until:Date.parse(event.at)+8000});
  }
  return {result,queue:nextQueue,state:nextState};
}

// 快捷撤销是原审核人整批纠错。负责人可以在历史里按条管理，二者共享同一版本、引用与投稿校验。
export function undoPublication(request,queue,state,actor) {
  const {batch,ids}=request;
  const event=state.events.find(e=>e.id===batch);
  if(!event) throw Error('没有找到这个发布批次');
  if(request.op==='undoPublish') {
    const elapsed=Date.now()-Date.parse(event.at);
    if(event.account!==actor.account || ids!==undefined || !(elapsed>=0 && elapsed<8000) || event.changes.some(c=>c.undone)) {
      throw Error('撤销已过期或无权操作，请联系负责人');
    }
  }
  const restored=undo(state,actor,batch,ids);
  const nextQueue=structuredClone(queue);
  const index=new Map(nextQueue.map(x=>[x.id,x]));
  for(const change of event.changes) {
    if(change.undone || (ids && !ids.includes(change.id))) continue;
    // 旧演练记录只保存了组首编号，以当时相同副本及批次恢复同组投稿。
    const first=index.get(change.after?.submission);
    if(!first) throw Error('未找到原投稿，未撤销');
    const entries=change.submissions?.map(id=>index.get(id)) ?? nextQueue.filter(x=>
      x.published?.batch===batch && key(x)===key(first) && x.imageId===first.imageId);
    if(!entries.includes(first) || entries.some(x=>x?.published?.batch!==batch || x.rejected || x.withdrawn)) {
      throw Error('发布记录已变化，未撤销');
    }
    for(const x of entries) {
      delete x.published;
      x.revision=randomUUID();
    }
    (first.decisions??=[]).push({action:'undo',at:new Date().toISOString(),by:actor.account,count:entries.length});
  }
  return {state:restored,queue:nextQueue};
}
