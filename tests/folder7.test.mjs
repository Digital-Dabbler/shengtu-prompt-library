import test from 'node:test';
import assert from 'node:assert/strict';
import childProcess from 'node:child_process';
import { PassThrough } from 'node:stream';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chooseFolder, revealFolder } from '../server/spaces/folder7.mjs';
import * as folders from '../server/spaces/folder7.mjs';

const folder = "D:\\中文 空格\\A & B; $(test) '";
function simulate(t, output = '', error = null) {
  const calls = [];
  t.mock.method(childProcess, 'execFile', (exe, args, options, done) => {
    const stdin = new PassThrough();
    const call = { exe, args, options, input: '' };
    calls.push(call);
    stdin.on('data', chunk => { call.input += chunk; });
    queueMicrotask(() => done(error, output));
    return { stdin };
  });
  return calls;
}

test('不接受外部路径或非指定动作，不启动进程', async t => {
  const calls = simulate(t);
  for (const action of [folder, 'open;exit', 'toString', ['open'], null, 'reveal']) {
    await assert.rejects(chooseFolder(action));
  }
  for (const path of ['relative', 'C:folder', 'C:\\', '\\\\host\\share', '\\\\?\\C:\\dir', 'C:\\..\\dir', 'C:\\dir:stream', 'C:\\a"b', 'C:\\a\nb', 'C:\\nul.txt', null]) {
    await assert.rejects(revealFolder(path));
  }
  assert.equal(calls.length, 0);
});

const windows = { skip: process.platform !== 'win32' };
test('三种原生选择保留中文、空格和特殊字符，限定等待时间', windows, async t => {
  const calls = simulate(t, folder);
  for (const action of ['create', 'open', 'relocate']) assert.equal(await chooseFolder(action), folder);
  for (const { exe, args, options } of calls) {
    assert.match(exe, /^[A-Za-z]:\\.*\\WindowsPowerShell\\v1\.0\\powershell\.exe$/i);
    assert.ok(args.includes('-STA') && args.includes('-NoProfile'));
    assert.equal(options.shell, false);
    assert.ok(options.timeout > 0 && options.timeout <= 180000);
    const script = args.includes('-EncodedCommand') ? Buffer.from(args.at(-1), 'base64').toString('utf16le') : args.at(-1);
    assert.match(script, /TopMost = \$true/);
    assert.match(script, /ShowInTaskbar = \$true/);
    assert.match(script, /\$owner\.Activate\(\)/);
    assert.match(script, /\$owner\.Handle/);
    assert.match(script, /\$owner\.Dispose\(\)/);
  }
});

test('取消返回 null，超时明确报错，其他失败不透露路径', windows, async t => {
  simulate(t);
  assert.equal(await chooseFolder('open'), null);
  t.mock.restoreAll();
  simulate(t, folder, Object.assign(new Error(folder), { killed: true }));
  await assert.rejects(chooseFolder('create'), /超时/);
  await assert.rejects(revealFolder(folder), e => !e.message.includes(folder));
  t.mock.restoreAll();
  simulate(t, '', new Error(folder));
  await assert.rejects(chooseFolder('open'), e => !e.message.includes(folder));
});

test('预先取消不启动选择器，等待中取消终止进程并忽略晚到结果', windows, async t => {
  const calls = simulate(t, folder);
  assert.equal(await chooseFolder('create', AbortSignal.abort()), null);
  assert.equal(calls.length, 0);
  const controller = new AbortController();
  const pending = chooseFolder('open', controller.signal);
  controller.abort();
  assert.equal(await pending, null);
  assert.equal(calls[0].options.signal, controller.signal);
});

test('盘根只能作新库父目录，核验仅经管道传值且不启动资源管理器', windows, async t => {
  const calls = simulate(t, 'D:\\');
  assert.equal(await chooseFolder('create'), 'D:\\');
  for (const action of ['open', 'relocate']) await assert.rejects(chooseFolder(action));
  await folders.verifyParent('D:\\');
  await folders.verifyParent(folder);
  await assert.rejects(folders.verifyParent('\\\\host\\share'));
  assert.equal(calls.length, 5);
  assert.deepEqual(calls[3].args, calls[4].args);
  assert.equal(Buffer.from(calls[4].input, 'base64').toString(), 'verify:' + folder);
});

test('无窗口原生复核通过普通目录，拒绝连接点', windows, async t => {
  const root = mkdtempSync(join(tmpdir(), 'swc-verify-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const alias = join(root, '连接');
  const target = join(root, '普通');
  mkdirSync(target);
  symlinkSync(target, alias, 'junction');
  await folders.verifyParent(root);
  await assert.rejects(folders.verifyParent(alias), /无法访问目录/);
});

test('拒绝异常选择结果，已核验目录只通过管道传输，不进入命令行', windows, async t => {
  simulate(t, '\\\\host\\share');
  await assert.rejects(chooseFolder('open'));
  t.mock.restoreAll();
  const calls = simulate(t);
  await revealFolder(folder);
  await revealFolder('D:\\另一个目录');
  assert.deepEqual(calls[0].args, calls[1].args);
  assert.equal(Buffer.from(calls[0].input, 'base64').toString('utf8'), folder);
  assert.equal(calls[0].options.shell, false);
});
