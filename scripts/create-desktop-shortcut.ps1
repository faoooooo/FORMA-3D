# Creates a 'FORMA 3D' shortcut on your Windows Desktop pointing to Launch FORMA 3D.vbs
$ErrorActionPreference = 'Stop'
$ProjectRoot = Split-Path -Parent $PSScriptRoot
$LauncherPath = Join-Path $ProjectRoot 'Launch FORMA 3D.vbs'
$DesktopPath = [Environment]::GetFolderPath('Desktop')
$ShortcutPath = Join-Path $DesktopPath 'FORMA 3D.lnk'

$WshShell = New-Object -ComObject WScript.Shell
$Shortcut = $WshShell.CreateShortcut($ShortcutPath)
$Shortcut.TargetPath = 'wscript.exe'
$Shortcut.Arguments = "`"$LauncherPath`""
$Shortcut.WorkingDirectory = $ProjectRoot
$Shortcut.Description = 'FORMA 3D — AI Interior & Room Studio'
$Shortcut.IconLocation = 'shell32.dll,23'
$Shortcut.Save()

Write-Host "Desktop shortcut created: $ShortcutPath"
