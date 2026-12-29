// 7C.1 独立测试库专用。停止测试服务后单进程离线运行，路径均为本机绝对路径。
// import { backup, restore } from './scripts/c71-backup.mjs';
// const snapshot = backup(root, backupDir, users);  // 独立备份目录，各库按编号留最后十份
// restore(snapshot, destination, users);           // 父目录已存在，目标必须不存在
// users 仅传测试账号的 [{ id, name, admin }]；恢复保留原编号，不能把副本和原库同时登记。
// 清单用于检测损坏，不防恶意重签。备份含私人数据，务必放在受控目录，不同步正式云盘。
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, parse, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyDurable } from '../server/spaces/durable.mjs';
import { bookPattern, checkBooks, copyBook } from '../server/spaces/blob713.mjs';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
const project = fileURLToPath(new URL('../',import.meta.url));
const digest = data => createHash('sha256').update(data).digest('hex');
const stat = path => lstatSync(path, { throwIfNoEntry:false });
function check(ok, message = '独立测试库或备份校验失败，已停止操作') {
  if (!ok) throw Error(message);
}

// 不接受链接祖先、非规范路径，输出也不能位于已有库或快照内。
function folder(path, output = false) {
  check(isAbsolute(path) && path === resolve(path) && path !== parse(path).root, '请使用规范的绝对目录');
  separate(project,path);
  if (process.platform === 'win32') check(/^[a-z]:\\/i.test(path) && !/[:]|[. ](?:\\|$)/.test(path.slice(2)));
  let cursor = parse(path).root;
  for (const part of path.slice(cursor.length).split(sep)) {
    cursor = join(cursor,part);
    const s = stat(cursor);
    if (!s && output) break;
    check(s?.isDirectory(), '路径不存在或含链接');
    if (output) {
      for (const marker of ['.library.json','.spaces.json','.c71-library.json','manifest.json','.libraries.json']) {
        check(!stat(join(cursor,marker)), '不能写入已有资源库、程序或快照目录');
      }
      if (stat(join(cursor,'data'))?.isDirectory()) {
        for (const name of ['terms.json','recipes.json','styles.json','captures.jsonl','prompts.json']) {
          check(!stat(join(cursor,'data',name)), '不能写入正式库目录');
        }
      }
    }
  }
}
function separate(a,b) {
  for (const path of [relative(a,b),relative(b,a)]) {
    check(isAbsolute(path) || path === '..' || path.startsWith(`..${sep}`), '输入和输出目录不能重叠');
  }
}
function read(path) {
  const s = stat(path);
  check(s?.isFile() && s.nlink === 1, '文件缺失或含链接');
  return readFileSync(path);
}
function json(data) {
  try { return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(data)); }
  catch { throw Error('测试库文件不是有效的 JSON 数据'); }
}
function inspect(value, ids, pi = false) {
  if (typeof value === 'string') {
    check(!/(?:\bbearer\s+\S|\bsk-[a-z0-9_-]{12,}|-----BEGIN [^\n]*PRIVATE KEY|(?:token|password|secret|api[-_ ]?key|cookie|authorization)["']?\s*[:=])/i.test(value), '检测到疑似凭据，拒绝备份或恢复');
  } else if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      // Pi 原生消息及压缩记录的用量计数不是凭据；字符串或其他字段仍严格检查。
      if (pi && (key === 'totalTokens' || key === 'tokensBefore') && Number.isSafeInteger(child) && child >= 0) continue;
      check(!/(?:token|password|passwd|secret|apikey|privatekey|authorization|cookie|credential|密码|密钥|令牌)/i.test(key.replace(/[-_ ]/g,'')), '检测到凭据字段，拒绝备份或恢复');
      if (['owner','author','by','account','delegate'].includes(key) && child !== null) check(ids.has(child), '归属账号不匹配');
      inspect(child,ids,pi);
    }
  }
}
function accounts(users) {
  check(Array.isArray(users));
  const ids = new Map();
  for (const user of users) {
    check(Object.keys(user).sort().join() === 'admin,id,name', '仅传入不含凭据的测试账号信息');
    const { id, name, admin } = user;
    check(typeof id === 'string' && uuid.test(id) && !ids.has(id) && typeof name === 'string' && name.trim() && typeof admin === 'boolean');
    inspect(name,ids);
    ids.set(id,digest(JSON.stringify([id,name,admin])));
  }
  return ids;
}

// 只从已校验的存储清单取路径，不使用快照声明的任意文件名，也不打包整个目录。
function library(root, ids) {
  const { id } = verifyDurable(root);
  check(typeof id === 'string' && uuid.test(id));
  const catalog = json(read(join(root,'.spaces.json')));
  checkBooks(catalog.books);
  const names = ['.c71-library.json','.c71-owner.json','.spaces.json',...Object.keys(catalog.files).sort()];
  names.push(...Object.keys(catalog.books ?? {}).sort());
  const files = new Map();
  for (const name of names) {
    const member = /^(?:history\/)?members\/([^/]+)\//.exec(name);
    if (member) check(ids.has(member[1]), '私人目录没有对应的账号');
    if (bookPattern.test(name)) {
      // verifyDurable 已逐块核对附件；复制时再核对源文件和副本，不把二进制当 JSON。
      files.set(name,catalog.books[name]);
      continue;
    }
    const bytes = read(join(root,name));
    const value = json(bytes);
    if (name === '.c71-owner.json') check(Object.keys(value).join() === 'owner');
    if (name === '.c71-library.json') check(Object.keys(value).sort().join() === 'id,name');
    inspect(value,ids,name.endsWith('/data/pi711.json'));
    const hash = digest(bytes);
    if (Object.hasOwn(catalog.files,name)) check(catalog.files[name] === hash, '库文件与清单不一致');
    files.set(name,hash);
  }
  return { id, files };
}
function copy(root, dest, files) {
  mkdirSync(dest,{mode:0o700});
  try {
    // 身份文件最后写入，未写完的目录不能作为独立库打开。
    for (const [name, hash] of [...files].reverse()) {
      const target = join(dest,name);
      mkdirSync(dirname(target), { recursive:true, mode:0o700 });
      if (bookPattern.test(name)) {
        copyBook(join(root,name),target,hash);
        continue;
      }
      const bytes = read(join(root,name));
      check(digest(bytes) === hash, '源文件已变化，请停服后重试');
      writeFileSync(target,bytes,{flag:'wx',mode:0o600,flush:true});
      check(digest(read(target)) === hash, '副本回读不一致');
    }
    verifyDurable(dest);
  } catch (error) {
    rmSync(dest,{recursive:true,force:true}); // 仅清理本次独占创建的新目录
    throw error;
  }
}

function manifest({id,files}, users) {
  const checksum = digest(JSON.stringify([id,users,[...files]]));
  return JSON.stringify({format:'c71-backup-1', id, users, checksum});
}
function verify(snapshot, current) {
  folder(snapshot);
  const entries = readdirSync(snapshot).sort();
  check(entries.length === 2 && entries[0] === 'library' && entries[1] === 'manifest.json');
  const text = read(join(snapshot,'manifest.json'));
  const { users } = json(text);
  check(Array.isArray(users));
  const ids = new Map(users);
  check(ids.size === users.length);
  for (const [id,hash] of ids) {
    check(typeof id === 'string' && uuid.test(id) && typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash));
    if (current) check(current.get(id) === hash, '测试账号或权限不一致，不能恢复');
  }
  const root = join(snapshot,'library');
  folder(root);
  const data = library(root,ids);
  check(text.equals(Buffer.from(manifest(data,[...ids].sort()))), '备份清单或内容已损坏');
  return data;
}

export function backup(root, backupDir, users) {
  folder(root);
  folder(backupDir,true);
  separate(root,backupDir);
  const ids = accounts(users);
  const data = library(root,ids);
  const bucket = join(backupDir,data.id);
  folder(bucket,true);
  mkdirSync(bucket,{recursive:true,mode:0o700});
  const names = readdirSync(bucket).sort();
  for (const name of names) {
    check(/^\d{14}$/.test(name) && stat(join(bucket,name))?.isDirectory(), '备份目录含未知项目');
  }
  const next = Math.max(Date.now(), Number(names.at(-1) ?? 0) + 1);
  check(next < 1e14);
  const snapshot = join(bucket,String(next).padStart(14,'0'));
  // 轮换前先确认过期项确属本库；异常快照留给人工排查，不能递归清掉。
  const expired = names.slice(0,Math.max(0,names.length-9)).map(name => join(bucket,name));
  for (const path of expired) check(verify(path).id === data.id);
  writeSnapshot(root,snapshot,data,ids);
  for (const path of expired) rmSync(path,{recursive:true});
  return snapshot;
}

// 整站恢复点已有独立的轮换策略，沿用同一套单库复制与回读检查。
export function captureSnapshot(root,snapshot,users) {
  folder(root);
  folder(snapshot,true);
  separate(root,snapshot);
  const ids = accounts(users);
  writeSnapshot(root,snapshot,library(root,ids),ids);
}

export function verifySnapshot(snapshot,users) {
  return verify(snapshot,accounts(users)).id;
}

function writeSnapshot(root,snapshot,data,ids) {
  mkdirSync(snapshot,{mode:0o700});
  try {
    copy(root,join(snapshot,'library'),data.files);
    writeFileSync(join(snapshot,'manifest.json'),manifest(data,[...ids].sort()),{flag:'wx',mode:0o600,flush:true});
    verify(snapshot,ids);
  } catch (error) {
    rmSync(snapshot,{recursive:true,force:true});
    throw error;
  }
}

export function restore(snapshot, destination, users) {
  folder(destination,true);
  check(!stat(destination),'恢复目标已存在，请指定新目录');
  separate(snapshot,destination);
  const { files } = verify(snapshot,accounts(users));
  copy(join(snapshot,'library'),destination,files);
  return destination;
}
