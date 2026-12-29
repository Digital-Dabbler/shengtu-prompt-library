import { durableStorage } from './storage.mjs';
import { connect } from './service.mjs';
import { validateChat } from './chat78.mjs';
import { validatePi } from './chat711.mjs';
import { planCover, readImage, readSubmissionImage } from './media.mjs';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const validId = value => typeof value === 'string' && uuid.test(value);
function check(ok) {
  if (!ok) throw Error('测试库数据或历史不完整，已停止操作');
}

function unique(rows) {
  check(Array.isArray(rows));
  const ids = new Set();
  for (const row of rows) {
    check(validId(row?.id) && !ids.has(row.id));
    ids.add(row.id);
  }
}

// 在内存只读副本上复用服务原有的视图编译，不调用旧词库脚本，也不生成正式库文件。
function compile(files, libraryId) {
  const store = {read:(key, fallback) => files.has(key) ? files.get(key) : fallback};
  const members = new Set();
  for (const [path, rows] of files) {
    const account = path.match(/^(?:history\/)?members\/([^/]+)\//)?.[1];
    if (account) members.add(account);
    if (path.endsWith('/assets.json')) {
      unique(rows);
      const terms = new Set(rows.filter(x=>x.kind==='term').map(x=>x.id));
      for (const row of rows) {
        check(validId(row.version) && Array.isArray(row.refs) && (!row.refs.length || (row.kind==='plan' && row.refs.every(id=>terms.has(id)))));
        if (row.cover) check(account && row.kind==='plan' && planCover(row.cover));
        if (row.imageId) readImage(store,row,account??null);
      }
    } else if (path.endsWith('/events.json')) {
      unique(rows);
      for (const event of rows) {
        check(validId(event.account) && (!account || account===event.account) && Number.isFinite(Date.parse(event.at)));
        unique(event.changes);
        check(event.changes.length>0);
        for (const change of event.changes) {
          check(change.before || change.after);
          for (const value of [change.before,change.after]) {
            if (value!==null) check(value?.id===change.id && validId(value.version));
            if (value?.imageId) readImage(store,value,account??null);
          }
        }
      }
    } else if (path.endsWith('/chat.json')) {
      validateChat(rows,account);
    } else if (path.endsWith('/pi711.json')) {
      validatePi(rows,account);
    } else if (path==='submissions/queue.json') {
      unique(rows);
      for (const entry of rows) {
        check(entry.example===true || (validId(entry.author) && validId(entry.source) && validId(entry.version)));
        check(['term','plan','prompt'].includes(entry.kind) && typeof entry.title==='string' && entry.title.trim() && typeof entry.text==='string' && entry.text.trim());
        if (entry.imageId) readSubmissionImage(store,entry);
      }
    } else {
      check(rows?.constructor===Object);
      if (path==='submissions/policy.json') check(typeof rows.rule==='string' && (rows.delegate===null || validId(rows.delegate)));
      if (path.includes('/media/')) {
        const image = {kind:'prompt',imageId:path.split('/').at(-1).slice(0,-5)};
        if (path.startsWith('submissions/')) readSubmissionImage(store,image);
        else readImage(store,image,account??null);
      }
    }
  }
  connect(store,libraryId,null)({op:'export',scope:'public'});
  for (const account of members) connect(store,account,null)({op:'export',scope:'mine'});
}

export function openDurable(root) {
  return durableStorage(root, compile, false);
}

export function verifyDurable(root) {
  return durableStorage(root, compile, true);
}
