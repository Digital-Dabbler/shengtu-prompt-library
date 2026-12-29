import {createHash} from 'node:crypto';

// 一个库只保留当前队列中各作者的版本，不缓存正文，不下发其他成员的投稿变化。
const queues = new WeakMap();
function authorVersions(store, queue) {
  const previous = queues.get(store);
  if (previous?.queue === queue) return previous.versions;
  const versions = new Map();
  if (queue) for (const entry of store.read('submissions/queue.json')) {
    if (!entry.author) continue;
    if (!versions.has(entry.author)) versions.set(entry.author, createHash('sha256'));
    versions.get(entry.author).update(JSON.stringify([entry.id,entry.revision ?? entry.version]));
  }
  for (const [author,hash] of versions) versions.set(author,hash.digest('hex'));
  queues.set(store,{queue,versions});
  return versions;
}

// account、access 由当前请求的服务端身份和本库授权产生。公共内容改变还需刷新同文投稿的派生状态。
export function changes74(store, account, access) {
  const {assets,queue,policy} = store.sharedVersions();
  return {
    public:assets,
    mine:authorVersions(store,queue).get(account) ?? '',
    review:access.reviewer ? `${queue}:${policy}` : '',
    access
  };
}
