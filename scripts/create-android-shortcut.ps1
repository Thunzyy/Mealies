[CmdletBinding()]
param()

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$launcherPath = Join-Path $PSScriptRoot 'start-android.ps1'
$desktopPath = [Environment]::GetFolderPath('Desktop')
$shortcutPath = Join-Path $desktopPath 'Mealie mobile - Android.lnk'
$powerShell = (Get-Process -Id $PID).Path
$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($shortcutPath)
$shortcut.TargetPath = $powerShell
$shortcut.Arguments = '-NoLogo -NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File "{0}" -ShowError' -f $launcherPath
$shortcut.WorkingDirectory = $projectRoot
$shortcut.Description = 'Ouvrir Mealie mobile dans Android et demarrer Expo automatiquement.'
$sdkRoot = if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { Join-Path $env:LOCALAPPDATA 'Android\Sdk' }
$emulatorIcon = Join-Path $sdkRoot 'emulator\emulator.exe'
if (Test-Path -LiteralPath $emulatorIcon) { $shortcut.IconLocation = "$emulatorIcon,0" }
$shortcut.Save()
Write-Host "Raccourci cree : $shortcutPath"
