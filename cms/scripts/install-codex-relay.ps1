param(
  [string]$Origin,
  [string]$SecretsFile,
  [switch]$Reconfigure,
  [switch]$NoStartup,
  [switch]$NoShortcuts,
  [switch]$NoStart
)
$ErrorActionPreference = 'Stop'
$nodePath = (Get-Command node.exe -ErrorAction Stop).Source
if ([int](& $nodePath -p "process.versions.node.split('.')[0]") -lt 22) { throw 'Installez Node.js 22 ou plus récent.' }
$cliPath = Join-Path $env:APPDATA 'npm\node_modules\@openai\codex\bin\codex.js'
if (!(Test-Path -LiteralPath $cliPath)) { throw 'Installez Codex avec npm install -g @openai/codex puis lancez codex login.' }

$relayRoot = Join-Path $env:LOCALAPPDATA 'MealieCatalogue\relay'
$configPath = Join-Path $relayRoot 'config.json'
$previous = if (Test-Path -LiteralPath $configPath) { Get-Content -LiteralPath $configPath -Encoding UTF8 -Raw | ConvertFrom-Json }
$addressFile = Join-Path $PSScriptRoot 'cms-origin.txt'
if (!$Origin -and (Test-Path -LiteralPath $addressFile)) { $Origin = (Get-Content -LiteralPath $addressFile -Raw).Trim() }
if (!$Origin) { $Origin = Read-Host 'Adresse HTTPS du CMS' }
$url = [uri]$Origin
if (!$url.IsAbsoluteUri -or $url.UserInfo -or $url.AbsolutePath -ne '/' -or $url.Query -or $url.Fragment -or
    ($url.Scheme -ne 'https' -and !($url.Scheme -eq 'http' -and $url.Host -in 'localhost','127.0.0.1'))) { throw 'Adresse du CMS incorrecte.' }
$Origin = $url.GetLeftPart([UriPartial]::Authority)
Write-Host "CMS : $Origin"
$sourceInstall = Test-Path -LiteralPath (Join-Path $PSScriptRoot 'package-relay.mjs')
if ($sourceInstall -and !$SecretsFile -and !$Reconfigure) {
  $defaultFile = Join-Path $PSScriptRoot '..\.dev.vars.production'
  if (Test-Path -LiteralPath $defaultFile) { $SecretsFile = $defaultFile }
}
function Read-RelaySecret([string]$Name) {
  $value = Read-Host $Name -AsSecureString
  return ([System.Net.NetworkCredential]::new('', $value)).Password.Trim()
}
if ($SecretsFile) {
  $secrets = Get-Content -LiteralPath $SecretsFile -Raw -Encoding UTF8 | ConvertFrom-Json
} elseif ($previous -and !$Reconfigure) {
  if (([uri]$previous.origin).GetLeftPart([UriPartial]::Authority) -ne $Origin) {
    throw 'Le CMS a changé. Utilisez Reconfigurer.cmd avec les nouveaux identifiants.'
  }
  $secrets = @{AUTOMATION_TOKEN=$previous.automationToken; CF_ACCESS_CLIENT_ID=$previous.accessClientId; CF_ACCESS_CLIENT_SECRET=$previous.accessClientSecret}
} else {
  $secrets = @{ AUTOMATION_TOKEN=(Read-RelaySecret 'Jeton AUTOMATION_TOKEN du CMS') }
  $clientId = Read-RelaySecret 'Cloudflare Access Client ID (Entrée si absent)'
  if ($clientId) {
    $secrets.CF_ACCESS_CLIENT_ID = $clientId
    $secrets.CF_ACCESS_CLIENT_SECRET = Read-RelaySecret 'Cloudflare Access Client Secret'
  }
}
if (!$secrets.AUTOMATION_TOKEN -or $secrets.AUTOMATION_TOKEN.Length -lt 32) { throw 'Jeton automatisation manquant.' }
if ((!$secrets.CF_ACCESS_CLIENT_ID) -ne (!$secrets.CF_ACCESS_CLIENT_SECRET)) { throw 'Paire Cloudflare Access incomplète.' }
$codexHomePath = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $env:USERPROFILE '.codex' }
$config = @{origin=$Origin;automationToken=$secrets.AUTOMATION_TOKEN;cliPath=$cliPath;codexHome=$codexHomePath}
if ($previous.role -eq 'server' -and !$Reconfigure -and $previous.origin.TrimEnd('/') -eq $Origin) { $config.role = 'server' }
$claudeCommand = Get-Command claude.exe -ErrorAction SilentlyContinue
if ($claudeCommand) { $config.claudePath = $claudeCommand.Source }
$grokCommand = Get-Command grok.exe -ErrorAction SilentlyContinue
$grokPath = Join-Path $HOME '.grok\bin\grok.exe'
if ($grokCommand) { $config.grokPath = $grokCommand.Source }
elseif (Test-Path -LiteralPath $grokPath) { $config.grokPath = $grokPath }
if ($secrets.CF_ACCESS_CLIENT_ID) { $config.accessClientId = $secrets.CF_ACCESS_CLIENT_ID; $config.accessClientSecret = $secrets.CF_ACCESS_CLIENT_SECRET }

New-Item -ItemType Directory -Path $relayRoot -Force | Out-Null
$accountSid = [Security.Principal.WindowsIdentity]::GetCurrent().User.Value
& icacls.exe $relayRoot /inheritance:r /grant:r "*$($accountSid):(OI)(CI)F" '*S-1-5-18:(OI)(CI)F' | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'Impossible de protéger la configuration locale.' }
$encoding = [Text.UTF8Encoding]::new($false)
$relayScript = Join-Path $relayRoot 'codex-relay.mjs'
$candidate = Join-Path $relayRoot 'installing.mjs'
$pending = Join-Path $relayRoot 'installing.json'
try {
  if ($sourceInstall) {
    & $nodePath (Join-Path $PSScriptRoot 'package-relay.mjs') --bundle $candidate
    if ($LASTEXITCODE -ne 0) { throw 'Exécutez npm ci dans cms puis réessayez.' }
  } else {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'codex-relay.mjs') -Destination $candidate
  }
  [IO.File]::WriteAllText($pending, ($config | ConvertTo-Json), $encoding)
  & $nodePath $candidate $pending --check
  if ($LASTEXITCODE -ne 0) { throw 'Connexion refusée. Vérifiez le CMS, le jeton et Cloudflare Access. Configuration précédente conservée.' }
  $lock = Join-Path $relayRoot 'relay.lock'
  if (Test-Path -LiteralPath $lock) {
    $ownerId = [int](Get-Content -LiteralPath $lock -Raw)
    $owner = Get-CimInstance Win32_Process -Filter "ProcessId=$ownerId"
    if ($owner -and $owner.Name -eq 'node.exe' -and $owner.CommandLine -and $owner.CommandLine.Contains($configPath)) {
      if ($NoStart) { throw 'Relais en cours. Fermez-le avant une installation sans démarrage.' }
      $stopRequest = Join-Path $relayRoot 'stop-after-job'
      [IO.File]::WriteAllText($stopRequest, [string]$ownerId, $encoding)
      try {
        Write-Host 'Attente de la fin du travail en cours…'
        for ($i=0; $i -lt 45 -and (Test-Path -LiteralPath $lock); $i++) { Start-Sleep -Seconds 1 }
        if (Test-Path -LiteralPath $lock) { throw 'Le relais est occupé. Réessayez après le traitement ou au prochain démarrage.' }
      } finally { Remove-Item -LiteralPath $stopRequest -ErrorAction SilentlyContinue }
    } elseif (!$owner -or $owner.Name -ne 'node.exe') {
      Remove-Item -LiteralPath $lock
    } else { throw 'Verrou du relais à vérifier avant de continuer.' }
  }
  Move-Item -LiteralPath $candidate -Destination $relayScript -Force
  Move-Item -LiteralPath $pending -Destination $configPath -Force
} finally {
  Remove-Item -LiteralPath $pending,$candidate -ErrorAction SilentlyContinue
}
$launcher = Join-Path $relayRoot 'start.ps1'
$launchBody = @'
$lock = Join-Path $PSScriptRoot 'relay.lock'
if (Test-Path -LiteralPath $lock) {
  $ownerId = [int](Get-Content -LiteralPath $lock -Raw)
  $owner = Get-CimInstance Win32_Process -Filter "ProcessId=$ownerId"
  if ($owner -and $owner.Name -eq 'node.exe' -and $owner.CommandLine -and $owner.CommandLine.Contains($PSScriptRoot)) { exit }
  if ($owner -and $owner.Name -ne 'node.exe') { Remove-Item -LiteralPath $lock }
}
'@
$launchBody += "`r`n" + @"
Start-Process -FilePath '$($nodePath.Replace("'", "''"))' -ArgumentList @('"$($relayScript.Replace("'", "''"))"', '"$($configPath.Replace("'", "''"))"') -WindowStyle Hidden -RedirectStandardOutput '$($relayRoot.Replace("'", "''"))\relay.log' -RedirectStandardError '$($relayRoot.Replace("'", "''"))\relay-error.log'
"@
[IO.File]::WriteAllText($launcher,$launchBody,[Text.UTF8Encoding]::new($true))
$shell = New-Object -ComObject WScript.Shell
$folders = @([Environment]::GetFolderPath('Desktop'))
if (!$NoStartup) { $folders += [Environment]::GetFolderPath('Startup') }
if ($NoShortcuts) { $folders = @() }
foreach ($folder in $folders) {
  $shortcut = $shell.CreateShortcut((Join-Path $folder 'Relais Codex Mealie.lnk'))
  $shortcut.TargetPath = (Get-Command powershell.exe).Source
  $shortcut.Arguments = '-NoProfile -WindowStyle Hidden -File "' + $launcher + '"'
  $shortcut.WindowStyle = 7
  $shortcut.Description = 'Génération des illustrations Mealie avec votre session Codex locale'
  $shortcut.Save()
}
if (!$NoStart) {
  & $launcher
  for ($i=0; $i -lt 30 -and !(Test-Path -LiteralPath $lock); $i++) { Start-Sleep -Milliseconds 200 }
  if (!(Test-Path -LiteralPath $lock)) { throw "Échec du démarrage. Consultez $relayRoot\relay-error.log" }
}
Write-Output 'Connexion vérifiée. Relais installé.'
