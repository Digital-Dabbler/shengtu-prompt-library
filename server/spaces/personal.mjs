import { randomUUID } from 'node:crypto';
import {copyText,signature,waiting} from './submissions.mjs';

// 只处理已按资源库、身份隔离的本人数据。模拟推荐不调用模型，不读取其他成员的投稿内容。
const key = x => JSON.stringify([x.kind, x.title, x.text]);
const related = x => x.refs?.length || x.snapshots?.length ||
  (x.kind==='plan' && (x.cover || x.avoid || x.usage || x.styleText)); // 附加信息只允许在方案详情确认后投稿
const project = ({id, version, title, text, kind}) => ({id, version, title, text, kind});

function shortlist(assets, shared, submitted, ignored, integrated) {
  const identify=integrated?signature:key;
  const seen = new Set(shared.filter(x => integrated || !related(x)).map(identify));
  const pending=new Set();
  const submittedVersions=new Set();
  for (const x of submitted) {
    seen.add(identify(x));
    if(waiting(x)) pending.add(x.source);
    submittedVersions.add(x.version);
  }
  for (const x of assets) if (ignored.has(x.id)) seen.add(identify(x));
  return assets.filter(x => {
    if (related(x) || (!integrated && x.title.startsWith('不推荐')) || seen.has(identify(x))) return false;
    if(integrated && (pending.has(x.id) || submittedVersions.has(x.version))) return false;
    seen.add(identify(x));
    return true;
  });
}

export function personal(request, state, shared, queue, memory = {}, account, integrated=false) {
  if (!account) throw new Error('请先选择本人身份');
  const {op} = request;
  const next = {...memory};
  const ok = {ok:true};
  if (op === 'preference') {
    if (typeof request.text !== 'string' || request.text.length > 1000) throw new Error('偏好请填写不超过一千字的文字');
    next.preference = request.text.trim();
    return {result:ok, memory:next};
  }
  if (op === 'later') return {result:ok, memory:{...next, later:true}};

  // 按累计创建数而非当前数量计算，删除、撤销和修改不会重复触发。
  let created = 0;
  for (const event of state.events) {
    for (const change of event.changes) if (!change.before && change.after) created++;
  }
  const submitted = queue.filter(x => x.author === account);
  const ignored = new Set(memory.ignored ?? []);
  const scan = op === 'scan' || (op === 'recommendations' && created - (memory.scannedAt ?? 0) >= 30);
  const versions = new Set(memory.versions ?? []);
  const pool = scan ? state.assets : state.assets.filter(x => versions.has(x.version));
  const items = shortlist(pool, shared, submitted, ignored, integrated).map(x=>integrated?{...project(x),...copyText(x)}:project(x));
  if (scan) {
    next.scannedAt = created;
    next.versions = items.map(x => x.version);
    next.later = false;
  }
  if (op === 'scan') return {result:ok, memory:next};
  if (op === 'recommendations') {
    const result = {items, notice:next.later ? 0 : items.length, preference:next.preference ?? ''};
    return scan ? {result, memory:next} : {result};
  }
  if (!['ignore','submitBatch'].includes(op)) throw new Error('不支持的个人操作');
  if (!Array.isArray(request.items) || !request.items.length) throw new Error('请至少选择一条推荐');
  const available = new Map(items.map(x => [x.id,x]));
  const selected = new Set();
  const additions = [];
  for (const choice of request.items) {
    if (!choice?.id || !choice.version || selected.has(choice.id)) throw new Error('选择无效或重复');
    selected.add(choice.id);
    if (op === 'submitBatch' && submitted.some(x => x.source === choice.id && x.version === choice.version)) continue;
    const asset = available.get(choice.id);
    if (!asset || asset.version !== choice.version) throw new Error('推荐已变化，请刷新后重新选择');
    if (op === 'ignore') ignored.add(asset.id);
    else {
      const {id, version, kind, title, text} = asset;
      const copy=integrated?{...copyText(asset),revision:randomUUID()}:{kind,title,text};
      additions.push({id:randomUUID(), author:account, source:id, version, ...copy});
    }
  }
  if (op === 'ignore') next.ignored = [...ignored];
  next.versions = items.filter(x => !selected.has(x.id)).map(x => x.version);
  return additions.length ? {result:ok, memory:next, queue:[...queue,...additions]} : {result:ok, memory:next};
}
