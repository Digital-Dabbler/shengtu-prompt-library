// 仅供单进程测试服务。目录由启动方指定，不导入正式账号和配置，不接受请求传入路径。
// 每次从磁盘读最新状态，读、改、原子替换之间不让出事件循环，跨实例也不会覆盖更新。
import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { lstatSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { isAbsolute, join } from 'node:path';

const idle = 90 * 86400000;
const validName = /^[\w\u4e00-\u9fa5·-]{2,20}$/;
const digest = token => createHash('sha256').update(token).digest('hex');
const publicUser = ({ id, name, admin }) => ({ id, name, admin });
const normalize = name => typeof name === 'string' ? name.trim() : '';
const matches = (db, name) => db.users.find(u => u.name.toLowerCase() === name.toLowerCase());

function valid(db) {
  if (db?.format !== 'spaces-identity-1' || !Array.isArray(db.users) || !db.users.length ||
      db.tokens?.constructor !== Object) return false;
  const ids = new Set(), names = new Set();
  for (const [i, u] of db.users.entries()) {
    if (![u.id, u.name, u.salt, u.hash].every(value => typeof value === 'string') ||
        !Number.isSafeInteger(u.fails ?? 0) || !Number.isSafeInteger(u.lockUntil ?? 0)) return false;
    if (!/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(u.id) || ids.has(u.id) ||
        !validName.test(u.name) || names.has(u.name.toLowerCase()) || u.admin !== (i === 0) ||
        !/^[a-f0-9]{32}$/.test(u.salt) || !/^[a-f0-9]{128}$/.test(u.hash)) return false;
    ids.add(u.id);
    names.add(u.name.toLowerCase());
  }
  return Object.entries(db.tokens).every(([key, rec]) =>
    /^[a-f0-9]{64}$/.test(key) && ids.has(rec.id) && Number.isSafeInteger(rec.expiresAt));
}

export function identity(dir) {
  if (typeof dir !== 'string' || !isAbsolute(dir) || !lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) {
    throw Error('必须指定已存在的独立测试运行目录');
  }
  const file = join(dir, 'spaces-identity.json');

  function read() {
    try {
      if (!lstatSync(dir).isDirectory()) throw Error();
      const stat = lstatSync(file, { throwIfNoEntry: false });
      if (!stat) return { format: 'spaces-identity-1', users: [], tokens: {} };
      if (!stat.isFile() || stat.nlink !== 1) throw Error();
      const db = JSON.parse(readFileSync(file, 'utf8'));
      if (valid(db)) return db;
    } catch { /* 异常时不能把损坏的账号文件当作空库重新注册管理员。 */ }
    throw Error('测试账号文件异常，已停止操作');
  }

  function save(db) {
    const temp = `${file}.${randomUUID()}.tmp`;
    try {
      writeFileSync(temp, JSON.stringify(db), { mode: 0o600, flag: 'wx', flush: true });
      renameSync(temp, file);
    } catch {
      throw Error('测试账号状态保存失败');
    }
  }

  function issue(db, user) {
    const now = Date.now();
    for (const [key, rec] of Object.entries(db.tokens)) {
      if (rec.expiresAt <= now) delete db.tokens[key];
    }
    const token = randomBytes(32).toString('hex');
    db.tokens[digest(token)] = { id: user.id, expiresAt: now + idle };
    save(db);
    return { token, user: publicUser(user) };
  }

  async function register(rawName, password, requiredAdmin) {
    const name = normalize(rawName);
    if (!validName.test(name)) throw Error('用户名要 2–20 个字，可用中文、字母、数字、下划线、中点或短横线');
    if (typeof password !== 'string' || password.length < 6 || password.length > 72) throw Error('密码要 6–72 位');
    const db = read();
    if (requiredAdmin !== undefined && (!db.users[0]?.admin || db.users[0].id !== requiredAdmin)) {
      throw Error('管理员账号记录已变化，已停止注册，请核对备份');
    }
    if (matches(db, name)) throw Error('这个用户名已经有人用了');
    const salt = randomBytes(16).toString('hex');
    const hash = scryptSync(password, salt, 64).toString('hex');
    const user = { id: randomUUID(), name, admin: !db.users.length, salt, hash };
    db.users.push(user);
    return issue(db, user);
  }

  async function login(rawName, password) {
    const db = read();
    const user = matches(db, normalize(rawName));
    if (!user || typeof password !== 'string' || password.length > 72) throw Error('用户名或密码不对');
    if (user.lockUntil > Date.now()) throw Error('密码错太多次了，请等 60 秒再试');
    if (!timingSafeEqual(scryptSync(password, user.salt, 64), Buffer.from(user.hash, 'hex'))) {
      user.fails = (user.fails ?? 0) + 1;
      if (user.fails >= 5) {
        user.lockUntil = Date.now() + 60000;
        user.fails = 0;
      }
      save(db);
      throw Error('用户名或密码不对');
    }
    delete user.fails;
    delete user.lockUntil;
    return issue(db, user);
  }

  function verify(token, renew = true) {
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) return null;
    const db = read();
    const rec = db.tokens[digest(token)];
    const now = Date.now();
    if (!rec || rec.expiresAt <= now) return null;
    if (renew) {
      rec.expiresAt = now + idle;
      save(db);
    }
    return publicUser(db.users.find(u => u.id === rec.id));
  }

  function logout(token) {
    if (typeof token !== 'string') return;
    const db = read();
    const key = digest(token);
    if (!db.tokens[key]) return;
    delete db.tokens[key];
    save(db);
  }

  return { register, login, verify, logout, users: () => read().users.map(publicUser) };
}
