param([ValidateSet('enable','disable')][string]$Action)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$entry = Join-Path $root '启动词库服务.bat'
$file = Join-Path ([Environment]::GetFolderPath('Startup')) '生图词库服务.lnk'
if (!$Action -or !(Test-Path -LiteralPath $entry -PathType Leaf)) { throw '请从完整的候选包运行。' }
$shell = New-Object -ComObject WScript.Shell
$link = $shell.CreateShortcut($file)
if (Test-Path -LiteralPath $file) {
  if ($link.TargetPath -ne $entry -or $link.Description -ne '生图词库 7E') { throw '已有其他版本的启动项，未覆盖或移除。请先确认切换。' }
  if ($Action -eq 'disable') {
    if ((Resolve-Path -LiteralPath $file).Path -ne $file) { throw '启动项目标异常。' }
    Remove-Item -LiteralPath $file
    Write-Host '已取消当前用户的新版登录自启。'
    exit 0
  }
} elseif ($Action -eq 'disable') { Write-Host '尚未设置新版登录自启。'; exit 0 }
$link.TargetPath = $entry
$link.WorkingDirectory = $root
$link.WindowStyle = 7
$link.Description = '生图词库 7E'
$link.Save()
Write-Host '已设置当前用户登录后最小化启动。请勿移动程序目录。'
