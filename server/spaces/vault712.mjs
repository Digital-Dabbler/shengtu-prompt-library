// 只接收独立服务传入的 runtime。整个 JSON 对象由运行服务的 Windows 用户加密。
import fs from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { debuglog } from 'node:util';
import { checkLocation } from './storage.mjs';

function dpapi(encrypt, input) {
  // Node 的子进程调试日志会打印 spawnSync 的 input，不能带着它运行。
  if (process.platform !== 'win32' || debuglog('child_process').enabled) throw Error();
  const shell = join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
  // 命令行只放固定脚本。原始字节走匿名管道，不用 PowerShell 文本输出或临时脚本。
  const script = `
    $ErrorActionPreference = 'Stop'
    try {
      Add-Type -AssemblyName System.Security
      $stream = [IO.MemoryStream]::new()
      [Console]::OpenStandardInput().CopyTo($stream)
      $result = [Security.Cryptography.ProtectedData]::${encrypt ? 'Protect' : 'Unprotect'}(
        $stream.ToArray(), $null, [Security.Cryptography.DataProtectionScope]::CurrentUser)
      [Console]::OpenStandardOutput().Write($result, 0, $result.Length)
    } catch { exit 1 }`;
  const result = spawnSync(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
    input, windowsHide:true, timeout:15000, maxBuffer:16*1024**2, stdio:['pipe','pipe','ignore']
  });
  if (result.error || result.status !== 0 || !result.stdout?.length) throw Error();
  return result.stdout;
}

function regular(file) {
  const stat = fs.lstatSync(file, {throwIfNoEntry:false});
  if (stat && (!stat.isFile() || stat.nlink !== 1)) throw Error();
  return stat;
}

function replace(runtime, file, bytes) {
  checkLocation(runtime, {parent:true});
  const temp = join(runtime, `.${randomUUID()}.dpapi.tmp`);
  const fd = fs.openSync(temp, 'wx', 0o600);
  try {
    try {
      fs.writeFileSync(fd, bytes);
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    checkLocation(runtime, {parent:true});
    if (!regular(temp)) throw Error();
    regular(file);
    fs.renameSync(temp, file);
  } catch (error) {
    try { checkLocation(runtime, {parent:true}); fs.unlinkSync(temp); } catch { /* 仅可能残留密文 */ }
    throw error;
  }
}

export function vault712(runtime) {
  const file = join(runtime, 'vault712.dpapi');
  return {
    read() {
      try {
        checkLocation(runtime, {parent:true});
        if (!regular(file)) return null;
        const plain = dpapi(false, fs.readFileSync(file));
        try { return JSON.parse(plain.toString('utf8')); }
        finally { plain.fill(0); }
      } catch { throw Error('无法读取本机加密设置，请检查文件和运行服务的 Windows 账号'); }
    },
    write(value) {
      try {
        checkLocation(runtime, {parent:true});
        regular(file);
        const plain = Buffer.from(JSON.stringify(value));
        try { replace(runtime, file, dpapi(true, plain)); }
        finally { plain.fill(0); }
      } catch { throw Error('无法写入本机加密设置，原设置未更改'); }
    }
  };
}
