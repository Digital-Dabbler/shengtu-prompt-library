import childProcess from 'node:child_process';
import { win32 } from 'node:path';
import { debuglog } from 'node:util';

const descriptions = new Map([
  ['create', '新建资源库：请选择本机目录'],
  ['open', '打开资源库：请选择已有资源库目录'],
  ['relocate', '重新定位：请选择资源库现在所在的目录']
]);

function checkPath(path, parent = false) {
  if (parent && typeof path === 'string' && /^[A-Za-z]:\\$/.test(path)) return;
  if (typeof path !== 'string' || !/^[A-Za-z]:\\/.test(path) || !path.isWellFormed() ||
      path.slice(3).split('\\').some(part => !part || /[\x00-\x1f<>:"/|?*]|[. ]$/.test(part) ||
        /^(?:con|conin\$|conout\$|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *(?:\.|$)/i.test(part))) {
    throw Error('请选择本机磁盘上的目录');
  }
}

// 固定脚本，不把路径拼进命令。盘符也可能映射到共享目录，逐级检查后才能使用。
const script = String.raw`
$ErrorActionPreference = 'Stop'
try {
  $inputText = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String([Console]::In.ReadToEnd()))
  $choose = $inputText.StartsWith('choose:')
  $verify = $inputText.StartsWith('verify:')
  if ($choose) {
    Add-Type -AssemblyName System.Windows.Forms
    # Windows PowerShell 5 的 FolderBrowserDialog 只有旧树形界面，使用系统 IFileDialog。
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class FolderPicker {
  [ComImport, Guid("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")]
  class FileOpenDialog {}
  [ComImport, Guid("42F85136-DB7E-439C-85F1-E4075D135FC8"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IFileDialog {
    [PreserveSig] int Show(IntPtr owner);
    // Unused slots retain the order of the Windows COM interface.
    void SetFileTypes(); void SetFileTypeIndex(); void GetFileTypeIndex(); void Advise(); void Unadvise();
    void SetOptions(uint flags); void GetOptions(out uint flags);
    void SetDefaultFolder(); void SetFolder(); void GetFolder(); void GetCurrentSelection();
    void SetFileName(); void GetFileName();
    void SetTitle([MarshalAs(UnmanagedType.LPWStr)] string title);
    void SetOkButtonLabel(); void SetFileNameLabel();
    void GetResult(out IShellItem item);
  }
  [ComImport, Guid("43826D1E-E718-42EE-BC55-A1E261C37BFE"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IShellItem {
    void BindToHandler(); void GetParent();
    void GetDisplayName(uint format, [MarshalAs(UnmanagedType.LPWStr)] out string name);
  }
  [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr window);
  public static string Pick(IntPtr owner, string title) {
    var dialog = (IFileDialog)new FileOpenDialog();
    IShellItem item = null;
    try {
      uint flags;
      dialog.GetOptions(out flags);
      // PICKFOLDERS | FORCEFILESYSTEM | PATHMUSTEXIST | DONTADDTORECENT
      dialog.SetOptions(flags | 0x20 | 0x40 | 0x800 | 0x2000000);
      dialog.SetTitle(title);
      SetForegroundWindow(owner);
      int hr = dialog.Show(owner);
      if (hr == unchecked((int)0x800704C7)) return null;
      Marshal.ThrowExceptionForHR(hr);
      dialog.GetResult(out item);
      string path;
      item.GetDisplayName(0x80058000, out path); // SIGDN_FILESYSPATH
      return path;
    } finally {
      if (item != null) Marshal.FinalReleaseComObject(item);
      Marshal.FinalReleaseComObject(dialog);
    }
  }
}
'@
    $owner = [Windows.Forms.Form]::new()
    try {
      $owner.Text = $inputText.Substring(7)
      $owner.TopMost = $true
      $owner.ShowInTaskbar = $true
      $owner.StartPosition = 'CenterScreen'
      $owner.FormBorderStyle = 'None'
      $owner.Width = $owner.Height = 1
      $owner.Show()
      $owner.Activate()
      $folder = [FolderPicker]::Pick($owner.Handle, $owner.Text)
    } finally { $owner.Close(); $owner.Dispose() }
    if (!$folder) { exit 0 }
  } elseif ($verify) { $folder = $inputText.Substring(7) }
  else { $folder = $inputText }
  if ($folder -notmatch '^[a-z]:\\' -or $folder.Substring(3) -match '[:/]') { exit 1 }
  $current = $folder.Substring(0, 3)
  $drive = [IO.DriveInfo]::new($current)
  if ($drive.DriveType -notin 'Fixed','Removable') { exit 1 }
  if ([IO.File]::GetAttributes($current) -band [IO.FileAttributes]::ReparsePoint) { exit 1 }
  foreach ($part in $folder.Substring(3).Split('\')) {
    if ($folder.Length -eq 3) { break }
    if (!$part -or $part -match '[. ]$') { exit 1 }
    $current = [IO.Path]::Combine($current, $part)
    $attributes = [IO.File]::GetAttributes($current)
    if (($attributes -band [IO.FileAttributes]::ReparsePoint) -or !($attributes -band [IO.FileAttributes]::Directory)) { exit 1 }
  }
  if ($choose) {
    $bytes = [Text.Encoding]::UTF8.GetBytes($folder)
    [Console]::OpenStandardOutput().Write($bytes, 0, $bytes.Length)
  } elseif (!$verify) {
    (New-Object -ComObject Shell.Application).Explore($folder)
  }
} catch { exit 1 }`;

async function nativeFolder(input, choose, signal) {
  if (signal?.aborted) return null;
  try {
    if (process.platform !== 'win32' || debuglog('child_process').enabled) throw Error();
    const exe = win32.join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe');
    return await new Promise((resolve, reject) => {
      const child = childProcess.execFile(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-STA', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
        windowsHide: true, shell: false, signal, timeout: choose ? 120000 : 10000, maxBuffer: 128 * 1024, encoding: 'utf8'
      }, (error, output) => {
        if (error) reject(error);
        else resolve(signal?.aborted ? null : output);
      });
      child.stdin.on('error', reject);
      child.stdin.end(Buffer.from(input).toString('base64'));
    });
  } catch (error) {
    if (signal?.aborted) return null;
    if (error.killed) throw Error(choose ? '选择目录超时，请重新选择' : '访问目录超时，请重试');
    throw Error('无法访问目录，请在服务所在电脑上选择本机磁盘中的普通文件夹');
  }
}

export async function chooseFolder(action, signal) {
  if (!descriptions.has(action)) throw Error('无效的目录操作');
  const path = await nativeFolder('choose:' + descriptions.get(action), true, signal);
  if (path === null || path === '') return null;
  checkPath(path, action === 'create');
  return path;
}

export async function verifyParent(path) {
  checkPath(path, true);
  await nativeFolder('verify:' + path, false);
}

// 仅供服务端鉴权并核验资源库身份后调用，不接受请求中的路径。
export async function revealFolder(absolutePath) {
  checkPath(absolutePath);
  await nativeFolder(absolutePath, false);
}
