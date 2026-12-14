param(
  [Parameter(Mandatory)][string]$Origin,
  [string]$SecretsFile = (Join-Path $PSScriptRoot '..\.dev.vars.production'),
  [switch]$NoStartup,
  [switch]$NoStart
)
$ErrorActionPreference = 'Stop'
$nodePath = (Get-Command node -ErrorAction Stop).Source
$cliPath = Join-Path $env:APPDATA 'npm\node_modules\@openai\codex\bin\codex.js'
if (!(Test-Path -LiteralPath $cliPath)) { throw 'Codex CLI doit être installé pour ce compte Windows.' }
$relayRoot = Join-Path $env:LOCALAPPDATA 'MealieCatalogue\relay'
New-Item -ItemType Directory -Path $relayRoot -Force | Out-Null
$accountSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $relayRoot /inheritance:r /grant:r "*$($accountSid):(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Impossible de protéger la configuration locale.' }
$secrets = Get-Content -LiteralPath $SecretsFile -Raw | ConvertFrom-Json
$codexHomePath = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $env:USERPROFILE '.codex' }
$config = @{origin=$Origin;automationToken=$secrets.AUTOMATION_TOKEN;cliPath=$cliPath;codexHome=$codexHomePath}
if (!$config.automationToken -or $config.automationToken.Length -lt 32) { throw 'Jeton automatisation manquant.' }
# Claude Code, s'il est installé, propose ses modèles pour l'analyse (pas pour les images).
$claudeCommand = Get-Command claude.exe -ErrorAction SilentlyContinue
if ($claudeCommand) { $config.claudePath = $claudeCommand.Source }
$grokCommand = Get-Command grok.exe -ErrorAction SilentlyContinue
$grokPath = Join-Path $HOME '.grok\bin\grok.exe'
if (-not $grokCommand -and (Test-Path -LiteralPath $grokPath)) { $grokCommand = Get-Item -LiteralPath $grokPath }
if ($grokCommand) { $config.grokPath = if ($grokCommand.Source) { $grokCommand.Source } else { $grokCommand.FullName } }
# Jeton de service Cloudflare Access, requis quand le CMS auto-hébergé est derrière Access.
if ($secrets.CF_ACCESS_CLIENT_ID -and $secrets.CF_ACCESS_CLIENT_SECRET) { $config.accessClientId = $secrets.CF_ACCESS_CLIENT_ID; $config.accessClientSecret = $secrets.CF_ACCESS_CLIENT_SECRET }
$configPath = Join-Path $relayRoot 'config.json'
[IO.File]::WriteAllText($configPath, ($config | ConvertTo-Json), [Text.UTF8Encoding]::new($false))
$relayScript = Join-Path $PSScriptRoot 'codex-relay.mjs'
$launcher = Join-Path $relayRoot 'start.ps1'
$launchBody = @"
Start-Process -FilePath '$($nodePath.Replace("'", "''"))' -ArgumentList @('"$($relayScript.Replace("'", "''"))"', '"$($configPath.Replace("'", "''"))"') -WindowStyle Hidden -RedirectStandardOutput '$relayRoot\relay.log' -RedirectStandardError '$relayRoot\relay-error.log'
"@
[IO.File]::WriteAllText($launcher,$launchBody,[Text.UTF8Encoding]::new($false))
$shell = New-Object -ComObject WScript.Shell
$folders = @([Environment]::GetFolderPath('Desktop'))
if (!$NoStartup) { $folders += [Environment]::GetFolderPath('Startup') }
foreach ($folder in $folders) {
  $shortcut = $shell.CreateShortcut((Join-Path $folder 'Relais Codex Mealie.lnk'))
  $shortcut.TargetPath = (Get-Command powershell.exe).Source
  $shortcut.Arguments = "-NoProfile -WindowStyle Hidden -File `"$launcher`""
  $shortcut.WindowStyle = 7
  $shortcut.Description = 'Génération des illustrations Mealie avec votre session Codex locale'
  $shortcut.Save()
}
if (!$NoStart) { & $launcher }
Write-Output 'Relais installé. Configuration privée locale, raccourci Relais Codex Mealie disponible.'
