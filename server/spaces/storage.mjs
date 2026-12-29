// 仅供单进程临时模拟库、独立长期测试库使用。调用方负责账号鉴权；不接受浏览器传入路径。
import { createHash, randomUUID } from 'node:crypto';
import { bookName, bookPattern, checkBooks, checkReferences, copyBook, hashBook } from './blob713.mjs';
import { lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isAsyncFunction, isGeneratorFunction } from 'node:util/types';

const marker = '.spaces.json';
const journal = '.pending.json';
const identity = '.c71-library.json';
const owner = '.c71-owner.json';
const project = fileURLToPath(new URL('../../', import.meta.url));
const active = new Set();
const uuid = '[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}';
const validId = new RegExp(`^${uuid}$`);
const privatePath = new RegExp(`^(?:members/${uuid}/data/(?:assets|memory|records|panel|smart|chat|pi711)|history/members/${uuid}/events)\\.json$`);
const mediaPath = new RegExp(`^(?:members/${uuid}|data|submissions)/media/${uuid}\\.json$`);
const shared = ['data/assets.json', 'history/public/events.json', 'submissions/queue.json', 'submissions/policy.json'];
const digest = text => createHash('sha256').update(text).digest('hex');

function check(condition, message = '模拟库路径或内容异常，已停止操作') {
  if (!condition) throw Error(message);
}

function checkValidator(fn) {
  check(typeof fn === 'function' && !isAsyncFunction(fn) && !isGeneratorFunction(fn), '必须提供同步验证函数');
}

function allowed(name) {
  check(typeof name === 'string' && (shared.includes(name) || privatePath.test(name) || mediaPath.test(name)));
  return name;
}

function checkRoot(root) {
  if (root?.durable) {
    const { path, info } = root;
    check(lstatSync(path).isDirectory());
    check(readInfo(path).id === info.id, '测试库身份已变化，请重新打开');
    return;
  }
  const name = basename(root);
  check(/^swc-spaces-[A-Za-z0-9]{6}$/.test(name) && root === join(tmpdir(), name));
  check(lstatSync(root).isDirectory());
}

function readInfo(path) {
  const file = join(path, identity);
  const stat = lstatSync(file, { throwIfNoEntry:false });
  check(stat?.isFile() && stat.nlink === 1, '请选择带独立身份证的长期测试库');
  const info = JSON.parse(readFileSync(file,'utf8').replace(/^\uFEFF/,''));
  check(typeof info?.id === 'string' && validId.test(info.id) && typeof info.name === 'string' && info.name.trim(), '测试库身份证无效');
  return info;
}

export function checkLocation(path, {parent = false} = {}) {
  check(typeof path === 'string' && isAbsolute(path) && resolve(path) === path && dirname(path) !== path, '请选择规范的绝对目录');
  const rel = relative(project,path);
  check(isAbsolute(rel) || rel.startsWith('..'+sep), '不能使用程序或正式库目录');
  const dirs = [];
  for (let p=path; dirname(p)!==p; p=dirname(p)) dirs.push(p);
  for (const dir of dirs.reverse()) {
    check(lstatSync(dir).isDirectory(), '测试库路径不能含链接');
    const exists = name => lstatSync(join(dir,name), { throwIfNoEntry:false });
    const ancestor = parent || dir !== path;
    check(!exists('.library.json') && !exists('.libraries.json') && (!ancestor || !exists(identity)), '不能使用正式库或其他库的目录');
    if (ancestor && exists('data')?.isDirectory()) {
      check(!['terms.json','recipes.json','styles.json','captures.jsonl','prompts.json'].some(name=>exists(`data/${name}`)), '不能在正式库内创建测试库');
    }
  }
}

// name 只能来自 allowed() 或模块内的常量。逐段检查，不能穿过链接。
function locate(root, name, create = false) {
  checkRoot(root);
  let dir = root.path ?? root;
  const parts = name.split('/');
  const leaf = parts.pop();
  for (const part of parts) {
    dir = join(dir, part);
    const stat = lstatSync(dir, { throwIfNoEntry: false });
    if (stat) check(stat.isDirectory());
    else if (create) mkdirSync(dir);
    else return;
  }
  const path = join(dir, leaf);
  const stat = lstatSync(path, { throwIfNoEntry: false });
  if (stat) check(stat.isFile() && stat.nlink === 1);
  if (stat || create) return path;
}

function load(root, name) {
  const path = locate(root, name);
  return path ? readFileSync(path, 'utf8') : null;
}

function replace(root, name, text) {
  if (text === null) {
    const path = locate(root, name);
    if (path) unlinkSync(path);
    return;
  }
  const target = locate(root, name, true);
  const stage = locate(root, '.writing', true);
  writeFileSync(stage, text, { flush: true, mode: 0o600 });
  renameSync(stage, target);
}

function catalog(root, text = load(root, marker)) {
  const meta = JSON.parse(text);
  check(root.durable ? meta?.library === root.info.id : !meta?.library, '测试库与清单不匹配');
  check(meta?.format === 'swc-spaces-1' && meta.files?.constructor === Object);
  checkBooks(meta.books);
  for (const [name, hash] of Object.entries(meta.files)) {
    allowed(name);
    check(/^[a-f0-9]{64}$/.test(hash));
  }
  return meta;
}

function checkedText(root, name, meta) {
  const text = load(root, allowed(name));
  check(text === null ? !Object.hasOwn(meta.files, name) : meta.files[name] === digest(text));
  return text;
}

function recover(root) {
  const pending = load(root, journal);
  if (pending === null) return;
  const { body, hash } = JSON.parse(pending);
  check(digest(body) === hash, '中断记录损坏，已停写');
  const { before, previous, book } = JSON.parse(body);
  const prior = catalog(root,previous);
  // 导入未完成则丢弃新副本；删除已先解除会话引用，中断后继续删除。
  if (book !== undefined) {
    check(typeof book === 'string' && bookPattern.test(book) && !Object.hasOwn(prior.books ?? {},book));
    replace(root,book,null);
  }
  for (const [name,text] of Object.entries(before)) {
    allowed(name);
    check(text===null ? !Object.hasOwn(prior.files,name) : typeof text==='string' && digest(text)===prior.files[name], '中断记录与旧清单不匹配');
  }
  for (const [name, text] of Object.entries(before)) replace(root, allowed(name), text);
  replace(root, marker, previous);
  if (root.durable) verifyFiles(root,prior);
  unlinkSync(locate(root, journal));
}

export function openStorage(root) {
  check(typeof root === 'string');
  return open(root);
}

// 长期库入口与临时目录完全分开；只有专用身份证不能代替清单。
export function durableStorage(path, compile, readonly) {
  checkValidator(compile);
  checkLocation(path);
  return open({durable:true, path, info:readInfo(path), compile}, readonly);
}

function verifyFiles(root, meta) {
  inspectTree(root,meta);
  const files = new Map();
  for (const name of Object.keys(meta.files)) {
    files.set(name, JSON.parse(checkedText(root,name,meta)));
  }
  checkReferences(files,meta.books);
  root.compile(files,root.info.id);
}

function inspectTree(root, meta) {
  checkLocation(root.path);
  const remaining = new Set(Object.keys(meta?.books ?? {}));
  const dirs = new RegExp(`^(?:data(?:/media)?|submissions(?:/media)?|members(?:/${uuid}(?:/data|/media|/books)?)?|history(?:/public|/members(?:/${uuid})?)?)$`);
  function walk(dir, prefix='') {
    for (const entry of readdirSync(dir)) {
      const name = prefix + entry;
      const path = join(dir,entry);
      const stat = lstatSync(path);
      if (stat.isDirectory()) {
        check(dirs.test(name),'测试库有未登记的目录');
        walk(path,name+'/');
      } else {
        check(stat.isFile() && stat.nlink===1, '测试库不能包含链接');
        if (bookPattern.test(name)) {
          if (meta) check(remaining.delete(name), '测试库有未登记的附件');
        } else if (![identity,owner,marker,journal,'.writing'].includes(name)) {
          allowed(name);
          if (meta) check(Object.hasOwn(meta.files,name), '测试库有未登记的文件');
        }
      }
    }
  }
  walk(root.path);
  check(!remaining.size,'附件缺失');
  const text = load(root,owner);
  if (text!==null) {
    const id = JSON.parse(text)?.owner;
    check(id===null || (typeof id==='string' && validId.test(id)), '测试库负责人无效');
  }
}

function open(root, readonly=false) {
  checkRoot(root);
  const path = root.path ?? root;
  const key = process.platform === 'win32' ? path.toLowerCase() : path;
  check(!active.has(key));
  if (root.durable) inspectTree(root);
  const entries = readdirSync(path);
  if (!readonly && (root.durable ? entries.every(x=>[identity,owner].includes(x)) : !entries.length)) {
    replace(root, marker, JSON.stringify({ format: 'swc-spaces-1', library:root.info?.id, files: {} }));
  }
  catalog(root);
  if (readonly) check(!locate(root,journal) && !locate(root,'.writing'), '上次写入未完成，请先重新打开测试库');
  else recover(root);
  const initial = catalog(root);
  for (const [name,hash] of Object.entries(initial.books ?? {})) check(hashBook(locate(root,name)) === hash,'附件已损坏');
  if (root.durable) verifyFiles(root,initial);
  if (readonly) return root.info;
  let validating = false;

  function ready() {
    if (root.durable) checkLocation(root.path);
    check(!active.has(key) && !locate(root, journal), '上次写入未完成，请重新打开模拟库');
  }

  function read(name, fallback) {
    if (!validating) ready();
    const text = checkedText(root, name, catalog(root));
    return text === null ? fallback : JSON.parse(text);
  }

  // 仅供变化提示，不参与鉴权和正文读取。提交以新文件替换清单，其他句柄写入也能发现。
  let cached;
  function sharedVersions() {
    ready();
    const {dev,ino,size,mtimeNs,ctimeNs} = lstatSync(locate(root,marker),{bigint:true});
    const key = `${dev}:${ino}:${size}:${mtimeNs}:${ctimeNs}`;
    if (cached?.key !== key) {
      const {files} = catalog(root);
      cached = {key,versions:Object.freeze({
        assets:files['data/assets.json'] ?? '', queue:files['submissions/queue.json'] ?? '',
        policy:files['submissions/policy.json'] ?? ''
      })};
    }
    return cached.versions;
  }

  function commit(changes, validate = () => {}) {
    ready();
    checkValidator(validate);
    active.add(key);
    try {
      check(changes && [Object.prototype, null].includes(Object.getPrototypeOf(changes)));
      const meta = catalog(root);
      if (root.durable) verifyFiles(root,meta);
      const before = {}, after = {};
      for (const [name, value] of Object.entries(changes)) {
        before[name] = checkedText(root, name, meta);
        after[name] = JSON.stringify(value);
        meta.files[name] = digest(after[name]);
      }
      const body = JSON.stringify({ before, previous: load(root, marker) });
      const pending = JSON.stringify({ body, hash: digest(body) });
      replace(root, journal, pending);
      try {
        for (const [name, text] of Object.entries(after)) replace(root, name, text);
        replace(root, marker, JSON.stringify(meta));
        validating = true;
        const result = validate();
        check(result !== false && typeof result?.then !== 'function', '必须通过同步验证');
        check(load(root, journal) === pending, '中断记录损坏，已停写');
        check(load(root, marker) === JSON.stringify(meta), '模拟库清单损坏');
        if (root.durable) verifyFiles(root,meta);
        else for (const name of Object.keys(after)) checkedText(root, name, meta);
        unlinkSync(locate(root, journal)); // 删除中断记录才算提交成功。
        cached = undefined;
      } catch (error) {
        // 验证期间若日志意外消失，先用内存中同一份快照补回，再执行正常恢复。
        if (root.durable && !locate(root,journal)) replace(root,journal,pending);
        recover(root);
        throw error;
      }
    } finally {
      validating = false;
      active.delete(key);
    }
  }
  function bookPath(account,id) {
    if (!validating) ready();
    const name = bookName(account,id), hash = catalog(root).books?.[name];
    check(hash,'附件不存在');
    const path = locate(root,name);
    check(hashBook(path) === hash,'附件已损坏');
    return path;
  }

  function changeBook(name,source,remove) {
    ready();
    const meta = catalog(root);
    meta.books ??= {};
    if (remove) {
      if (!Object.hasOwn(meta.books,name)) return;
      locate(root,name); // 先拒绝链接，避免写入无法恢复的删除日志。
      delete meta.books[name];
      const key = `members/${name.split('/')[1]}/data/pi711.json`;
      const data = read(key);
      if (data) checkReferences([[key,data]],meta.books);
    } else check(!Object.hasOwn(meta.books,name) && !locate(root,name));
    const body = JSON.stringify({ before:{}, previous:JSON.stringify(meta), book:name });
    replace(root,journal,JSON.stringify({ body, hash:digest(body) }));
    try {
      if (remove) replace(root,name,null);
      else meta.books[name] = copyBook(source,locate(root,name,true));
      replace(root,marker,JSON.stringify(meta));
      unlinkSync(locate(root,journal));
    } catch (error) {
      recover(root);
      throw error;
    }
  }
  function importBook(account,sourcePath) {
    const id = randomUUID();
    changeBook(bookName(account,id),sourcePath,false);
    return id;
  }
  function dropBook(account,id) { changeBook(bookName(account,id),null,true); }

  function backup(destination) {
    ready();
    checkEmpty(destination);
    const meta = catalog(root);
    if (root.durable) verifyFiles(root,meta);
    const { files } = meta;
    for (const name of Object.keys(files)) {
      const text = checkedText(root, name, { files });
      const path = backupPath(name);
      replace(destination, path, text);
      check(load(destination, path) === text, '备份回读不一致');
    }
    const { books } = meta;
    for (const [name,hash] of Object.entries(books ?? {})) {
      copyBook(locate(root,name),locate(destination,name,true),hash);
    }
    // 附件备份用新版标识，避免旧程序忽略附件后报告恢复成功。
    const body = JSON.stringify({ format: books ? 'swc-backup-2' : 'swc-backup-1', files, books });
    replace(destination, 'manifest.json', JSON.stringify({ body, hash: digest(body) }));
    return destination;
  }
  return { read, commit, backup, importBook, bookPath, dropBook, sharedVersions };
}

function checkEmpty(root) {
  check(typeof root === 'string');
  checkRoot(root);
  check(readdirSync(root).length === 0, '请选择全新的空模拟目录');
}

function backupPath(name) {
  allowed(name);
  if (name.startsWith('submissions/')) return name;
  if (name.startsWith('data/media/')) return `public/media/${basename(name)}`;
  if (shared.includes(name)) return `public/${basename(name)}`;
  return name.replace(/^history\//, '').replace('/data/', '/');
}

export function restore(source, newRoot, validate = () => {}) {
  check(typeof source === 'string');
  checkValidator(validate);
  checkEmpty(newRoot);
  const manifest = JSON.parse(load(source, 'manifest.json'));
  check(manifest && digest(manifest.body) === manifest.hash, '备份清单不完整');
  const { format, files, books } = JSON.parse(manifest.body);
  check(format === (books === undefined ? 'swc-backup-1' : 'swc-backup-2') && files?.constructor === Object);
  checkBooks(books);
  const changes = {};
  for (const [name, hash] of Object.entries(files)) {
    const text = load(source, backupPath(name));
    check(text !== null && digest(text) === hash, '备份文件缺失或损坏');
    changes[name] = JSON.parse(text);
  }
  checkReferences(Object.entries(changes),books);
  for (const [name,hash] of Object.entries(books ?? {})) {
    check(hashBook(locate(source,name)) === hash,'备份附件缺失或损坏');
  }
  const target = openStorage(newRoot);
  const initial = catalog(newRoot);
  try {
    if (books) {
      for (const [name,hash] of Object.entries(books)) copyBook(locate(source,name),locate(newRoot,name,true),hash);
      replace(newRoot,marker,JSON.stringify({ ...initial, books }));
    }
    target.commit(changes, () => validate(target));
  } catch (error) {
    if (books && !locate(newRoot,journal)) {
      replace(newRoot,marker,JSON.stringify(initial));
      for (const name of Object.keys(books)) replace(newRoot,name,null);
    }
    throw error;
  }
  return target;
}
