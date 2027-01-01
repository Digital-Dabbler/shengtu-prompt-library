// 一次处理一个已授权的空间。账号、空间选择与资产正文校验由服务层负责。
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';

function indexAssets(assets) {
  const index = new Map(assets.map(asset => [asset.id, asset]));
  if (index.size !== assets.length) throw new Error('空间内有重复的资产编号，已停止操作');
  return index;
}

export function legacyDependency(assets,id){
  const plan=assets.find(x=>x.kind==='plan'&&x.refs?.includes(id));
  if(plan)throw Error(`旧方案「${plan.title}」尚未固定正文，请打开方案编辑并核对保存后再操作`);
}

function finish(index, events, original) {
  const prior=new Map(original.filter(x=>x.kind==='term').map(x=>[x.id,x.text]));
  for (const asset of index.values()) {
    for (const id of asset.refs ?? []) {
      const term=index.get(id);
      if(term?.kind!=='term'||prior.get(id)!==term.text)throw Error(`旧方案「${asset.title}」仍依赖该词，请先核对并固定方案正文`);
    }
  }
  return { assets: [...index.values()], events };
}

// 只对尚未固定的旧数据留存当时的词文。恢复时转为私人固定副本，绝不套用当前同编号的新内容。
export function restorePlan(change,assets){
  const old=change.before;
  if(old?.kind!=='plan'||!old.refs?.length)return old;
  const words=change.legacyWords;
  if(!Array.isArray(words)||words.length!==old.refs.length||!words.every(t=>t?.kind==='term'&&t.text?.trim()&&t.title?.trim()))throw Error('旧方案缺少历史词文，不能自动恢复，请核对后另存');
  // 明确撤回时，若同一批编号的词文和名称仍完全一致，原样还原；不能把新词文当旧词文。
  if(old.refs.every((id,i)=>{
    const term=assets.get(id);
    return term?.kind==='term'&&term.text===words[i].text&&term.title===words[i].title;
  }))return old;
  if(!words.every(t=>old.text.split(/\r?\n/).includes(t.text)))throw Error('旧方案正文未完整包含历史词文，不能自动恢复，请核对后另存');
  return {...old,refs:[],snapshots:[...(old.snapshots??[]),...words]};
}

export function apply(state, { account, executor }, items, {restores=new Map(),shares=new Map()}={}) {
  if (!Array.isArray(items) || !items.length) throw new Error('请至少选择一条内容');
  const { assets, events } = structuredClone(state);
  const index = indexAssets(assets);
  const seen = new Set();
  const changes = items.map(item => {
    const creating = item.id === undefined;
    const id = creating ? randomUUID() : item.id;
    if (seen.has(id)) throw new Error('同一批次不能重复操作同一条内容');
    seen.add(id);
    const before = index.get(id) ?? null;
    // 文字申请有自己的编号和版本，进入同一批次的历史，但不进入私人素材表。
    if (shares.has(id)) {
      const after=shares.get(id);
      if (before || after.author!==account || after.id!==id) throw Error('分享申请已变化');
      return {id,title:after.title,undone:false,share:true,before:null,after};
    }
    if (restores.has(id)) {
      const source=events.findLast(e=>e.changes.some(c=>c.id===id&&!c.undone));
      const deleted=source?.changes.find(c=>c.id===id);
      if (before || source?.account!==account || source.id!==restores.get(id) || deleted.after!==null ||
          deleted.before?.kind!==item.kind || deleted.before.id!==id) throw Error('原删除记录已变化，请重新核对');
      const after={...restorePlan(deleted,index),version:randomUUID()};
      index.set(id,structuredClone(after));
      return {id,title:after.title,undone:false,before:null,after,restoredFrom:source.id};
    }
    if (creating ? item.delete || item.version !== undefined : !before) {
      throw new Error('指定的内容不存在，请刷新后重试');
    }
    if (before && (!item.version || item.version !== before.version)) {
      throw new Error(`「${before.title}」版本已变化，请刷新后重试`);
    }
    const after = item.delete ? null : { ...structuredClone(item), id, version: randomUUID() };
    if (after) index.set(id, structuredClone(after));
    else index.delete(id);
    const change={id,title:(after??before).title,undone:false,before,after};
    if(before?.kind==='plan'&&before.refs?.length)change.legacyWords=before.refs.map(key=>{
      const term=state.assets.find(x=>x.id===key&&x.kind==='term');
      if(!term)throw Error('旧方案缺少引用原文，请先核对');
      return {kind:'term',title:term.title,text:term.text};
    });
    return change;
  });
  events.push({ id: randomUUID(), account, executor, at: new Date().toISOString(), changes });
  return finish(index, events, state.assets);
}

function revert(index, change, { account, executor }, undoneAt, prior) {
  if (change.undone) throw new Error(`「${change.title}」已撤销`);
  const { id, before, after } = change;
  const expected = after && { ...after, version: change.expectedVersion ?? after.version };
  if (!isDeepStrictEqual(index.get(id) ?? null, expected)) {
    throw new Error(`「${change.title}」版本已变化，不能直接撤销`);
  }
  if (before) {
    const version = randomUUID();
    index.set(id, { ...structuredClone(restorePlan(change,index)), version });
    change.restoredVersion = version;
    if (prior) prior.expectedVersion = version;
  } else {
    index.delete(id);
  }
  Object.assign(change, { undone: true, undoneAt, undoneBy: account, undoExecutor: executor });
}

// 收录只允许撤回新增项，不回退中途的编辑。整组共用一份副本，最后统一检查引用。
export function undoIntake(state, actor, batches) {
  if (!Array.isArray(batches) || !batches.length || new Set(batches).size !== batches.length) {
    throw new Error('请重新选择收录批次');
  }
  const { assets, events } = structuredClone(state);
  const index = indexAssets(assets);
  const byBatch = new Map(events.map(e => [e.id, e]));
  const undoneAt = new Date().toISOString();
  for (const batch of batches) {
    const event = byBatch.get(batch);
    if (!event || event.account !== actor.account || event.executor !== 'person') throw new Error('没有找到这个收录批次');
    if (event.changes.every(c => c.undone)) throw new Error('这批内容已撤销');
    for (const change of event.changes) {
      const { before, after } = change;
      if (before || !(after?.kind === 'prompt' && after.source?.origin || after?.kind === 'term' && after.source?.sourceId)) {
        throw new Error('只能撤销新增的收录内容');
      }
      if (change.undone) continue;
      revert(index, change, actor, undoneAt);
    }
  }
  return finish(index, events, state.assets);
}

// 只恢复逐词撤回的创建快照。原编号与创建批次不变，旧版本不能用于覆盖恢复后的词。
export function restoreIntakeTerm(state, actor, receipt, job) {
  const { assets, events } = structuredClone(state);
  const event = events.find(e => e.id === receipt.batch && e.account === actor.account && e.executor === 'person');
  const change = event?.changes.find(c => c.id === receipt.termId);
  const term = change?.after;
  if (!change?.undone || change.before || change.undoneBy !== actor.account || change.undoExecutor !== 'person' ||
      change.undoneAt !== receipt.at || term?.kind !== 'term' || term.id !== receipt.termId ||
      term.source?.sourceId !== job.id || term.source.promptId !== job.savedId || assets.some(x => x.id === term.id)) {
    throw Error('原收录或小词已变化，不能恢复。');
  }
  const restored = { ...structuredClone(term), version: randomUUID() };
  const following = new Set(event.changes.slice(event.changes.indexOf(change)+1).map(c => c.id));
  const position = assets.findIndex(x => following.has(x.id));
  assets.splice(position < 0 ? assets.length : position, 0, restored);
  Object.assign(change, { undone:false, expectedVersion:restored.version });
  delete change.undoneAt;
  delete change.undoneBy;
  delete change.undoExecutor;
  return finish(indexAssets(assets), events, state.assets);
}

export function undo(state, actor, batch, ids, withdraw) {
  const { assets, events } = structuredClone(state);
  const index = indexAssets(assets);
  const event = events.find(entry => entry.id === batch);
  if (!event) throw new Error('没有找到这个批次');
  const changes = new Map(event.changes.map(change => [change.id, change]));
  if (ids === undefined) {
    ids = event.changes.filter(change => !change.undone).map(change => change.id);
    if (!ids.length) throw new Error('这批内容已撤销');
  }
  if (!Array.isArray(ids) || !ids.length) throw new Error('请至少选择一条要撤销的内容');
  if (new Set(ids).size !== ids.length) throw new Error('选择了重复的内容');

  // 仅关注这些资产上一条未撤销的变更。恢复时换新版本，原始快照保持不变。
  const previous = new Map();
  let later=false;
  for (const entry of events) {
    if (entry === event) {later=true;continue;}
    for (const change of entry.changes) {
      if (change.undone || !changes.has(change.id)) continue;
      if (!later) previous.set(change.id,change);
      else if (!changes.get(change.id).after && ids.includes(change.id)) throw Error('删除记录已变化，不能直接撤销');
    }
  }
  const undoneAt = new Date().toISOString();
  for (const id of ids) {
    const change = changes.get(id);
    if (!change) throw new Error('所选内容不属于这个批次');
    if (change.share) {
      if (change.undone || !withdraw || event.account!==actor.account) throw Error('不能撤回这份分享申请');
      withdraw(change.after);
      Object.assign(change,{undone:true,undoneAt,undoneBy:actor.account,undoExecutor:actor.executor});
      continue;
    }
    revert(index, change, actor, undoneAt, previous.get(id));
  }
  return finish(index, events, state.assets);
}
