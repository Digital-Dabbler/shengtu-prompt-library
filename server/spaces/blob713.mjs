// 原始附件只以独立文件保存；清单和中断日志只记相对路径与摘要。
import { createHash } from 'node:crypto';
import { closeSync, constants, copyFileSync, lstatSync, openSync, readSync } from 'node:fs';

const uuid = '[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}';
const valid = new RegExp(`^${uuid}$`);
export const bookPattern = new RegExp(`^members/${uuid}/books/${uuid}\\.bin$`);

export function bookName(account,id) {
  if (![account,id].every(x => typeof x === 'string' && valid.test(x))) throw Error('附件编号或账号无效');
  return `members/${account}/books/${id}.bin`;
}

export function checkBooks(books = {}) {
  if (books?.constructor !== Object) throw Error('附件清单异常');
  for (const [name,hash] of Object.entries(books)) {
    if (!bookPattern.test(name) || typeof hash !== 'string' || !/^[a-f0-9]{64}$/.test(hash)) throw Error('附件清单异常');
  }
}

export function checkReferences(files,books = {}) {
  for (const [key, data] of files) {
    if (!key.endsWith('/data/pi711.json')) continue;
    const account = key.split('/')[1];
    for (const session of data.sessions) for (const message of session.messages) {
      for (const file of message.files ?? []) {
        if (file.bookId !== undefined && !Object.hasOwn(books,bookName(account,file.bookId))) throw Error('会话附件缺失或归属异常');
      }
    }
  }
}

export function hashBook(path) {
  const stat = path && lstatSync(path);
  if (!stat?.isFile() || stat.nlink !== 1) throw Error('附件缺失或含链接');
  const hash = createHash('sha256'), buf = Buffer.allocUnsafe(256*1024);
  const fd = openSync(path,'r');
  try {
    let n;
    while ((n = readSync(fd,buf,0,buf.length,null))) hash.update(buf.subarray(0,n));
    return hash.digest('hex');
  } finally { closeSync(fd); }
}

export function copyBook(source,target,expected) {
  const hash = hashBook(source);
  if (expected !== undefined && expected !== hash) throw Error('附件已损坏');
  copyFileSync(source,target,constants.COPYFILE_EXCL);
  if (hashBook(target) !== hash) throw Error('附件副本校验失败');
  return hash;
}
