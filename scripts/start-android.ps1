[CmdletBinding()]
param(
    [string]$AvdName = 'Mealie_Mobile',
    [ValidateRange(1024, 65535)][int]$MetroPort = 8087,
    [ValidateSet('host', 'swiftshader_indirect', 'auto')][string]$GpuMode = 'host',
    [switch]$EnableAudio,
    [switch]$EmulatorOnly,
    [switch]$MetroWorker,
    [switch]$ShowError
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$stateDirectory = Join-Path $env:LOCALAPPDATA 'MealieMobile'
$logDirectory = Join-Path $stateDirectory 'logs'
New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null
$statePath = Join-Path $stateDirectory ('metro-' + $MetroPort + '.json')
$launcherLog = Join-Path $logDirectory 'launcher.log'
$launcherMutex = $null
$hasLauncherLock = $false

function Write-LaunchLog([string]$Message) {
    $line = '{0} {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
    Add-Content -LiteralPath $launcherLog -Value $line
    Write-Host $Message
}

function Get-MetroStatus {
    try {
        $body = (Invoke-WebRequest -UseBasicParsing -Uri "http://127.0.0.1:$MetroPort/status" -TimeoutSec 2).Content
        # Metro omits Content-Type here, so PowerShell 7 returns bytes.
        if ($body -is [byte[]]) { $body = [Text.Encoding]::UTF8.GetString($body) }
        return $body -match '^packager-status:running$'
    } catch { return $false }
}

try {
    Set-Location -LiteralPath $projectRoot
    if ($MetroWorker) {
        # A dedicated hidden process owns Metro; logs stay outside the repository.
        Remove-Item Env:CI -ErrorAction SilentlyContinue
        $env:EXPO_NO_TELEMETRY = '1'
        # Windows may otherwise bind localhost only to ::1, unreachable by adb reverse.
        $env:NODE_OPTIONS = "$env:NODE_OPTIONS --dns-result-order=ipv4first".Trim()
        $env:EXPO_PACKAGER_PROXY_URL = "http://127.0.0.1:$MetroPort"
        & npm.cmd start -- --localhost --port $MetroPort
        exit $LASTEXITCODE
    }

    $launcherMutex = New-Object System.Threading.Mutex($false, 'Local\MealieMobileAndroidLauncher')
    try { $hasLauncherLock = $launcherMutex.WaitOne(0) }
    catch [System.Threading.AbandonedMutexException] { $hasLauncherLock = $true }
    if (-not $hasLauncherLock) {
        Write-LaunchLog 'Un lancement de Mealie mobile est deja en cours.'
        return
    }

    $sdkCandidates = @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, (Join-Path $env:LOCALAPPDATA 'Android\Sdk'))
    $sdkRoot = $sdkCandidates | Where-Object { $_ -and (Test-Path -LiteralPath (Join-Path $_ 'emulator\emulator.exe')) } | Select-Object -First 1
    if (-not $sdkRoot) { throw 'Android SDK introuvable. Installer Android Studio et son emulateur Android.' }
    $env:ANDROID_HOME = $sdkRoot
    $env:ANDROID_SDK_ROOT = $sdkRoot
    $adb = Join-Path $sdkRoot 'platform-tools\adb.exe'
    $emulator = Join-Path $sdkRoot 'emulator\emulator.exe'
    $availableAvds = @(& $emulator -list-avds)
    if ($availableAvds -notcontains $AvdName) { throw "Emulateur '$AvdName' introuvable. Consulter docs/development/android.md." }
    $avdMetadata = Join-Path $env:USERPROFILE ".android\avd\$AvdName.ini"
    if ((Test-Path -LiteralPath $avdMetadata) -and ((Get-Content -LiteralPath $avdMetadata -Raw) -match '(?m)^target=android-0\s*$')) {
        throw 'Configuration Android incorrecte (android-0). Executer scripts/setup-android.ps1 pour la corriger.'
    }

    & $adb start-server | Out-Null
    $serial = $null
    $deviceLines = @(& $adb devices)
    foreach ($line in $deviceLines) {
        if ($line -match '^(emulator-\d+)\s+(device|offline)$') {
            $candidate = $Matches[1]
            $runningName = @(& $adb -s $candidate emu avd name 2>$null)
            if ($runningName -contains $AvdName) { $serial = $candidate; break }
        }
    }

    if (-not $serial) {
        # Never stop another project's emulator to free a port.
        $emulatorPort = 5554
        $listeners = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty LocalPort)
        while (($listeners -contains $emulatorPort) -or ($listeners -contains ($emulatorPort + 1))) {
            $emulatorPort += 2
            if ($emulatorPort -gt 5682) { throw 'Aucun port libre pour un emulateur Android.' }
        }
        $serial = "emulator-$emulatorPort"
        Write-LaunchLog "Demarrage de $AvdName ($serial)."
        # This window is intentionally visible: it is the requested test device.
        # Cold boots avoid an observed Quick Boot snapshot hang on this SDK image.
        # Installed applications and their data remain in the persistent AVD disk.
        $emulatorArguments = @('-avd', $AvdName, '-port', $emulatorPort, '-gpu', $GpuMode, '-no-boot-anim', '-no-snapshot')
        if (-not $EnableAudio) { $emulatorArguments += '-no-audio' }
        Start-Process -FilePath $emulator -ArgumentList $emulatorArguments -RedirectStandardOutput (Join-Path $logDirectory 'emulator.out.log') -RedirectStandardError (Join-Path $logDirectory 'emulator.err.log') | Out-Null
    } else { Write-LaunchLog "Reutilisation de $AvdName ($serial)." }

    $bootDeadline = (Get-Date).AddMinutes(4)
    do {
        $bootState = (& $adb -s $serial shell getprop sys.boot_completed 2>$null | Out-String).Trim()
        $packageReady = (& $adb -s $serial shell service check package 2>$null | Out-String) -match ':\s+found\s*$'
        if (($bootState -eq '1') -and $packageReady) { break }
        if ((Get-Date) -gt $bootDeadline) { throw "Android n'a pas termine son demarrage. Journaux : $logDirectory" }
        Start-Sleep -Seconds 2
    } while ($true)
    Write-LaunchLog 'Android est pret.'
    if ($EmulatorOnly) { return }

    if (-not (Test-Path -LiteralPath (Join-Path $projectRoot 'package.json'))) {
        throw 'package.json absent : le projet Expo doit etre initialise avant de lancer l application.'
    }
    if (-not (Get-Command npm.cmd -ErrorAction SilentlyContinue)) { throw 'Node.js et npm sont requis pour lancer Expo.' }
    if (-not (Test-Path -LiteralPath (Join-Path $projectRoot 'node_modules\expo\package.json'))) {
        Write-LaunchLog 'Installation des dependances du projet.'
        if (Test-Path -LiteralPath (Join-Path $projectRoot 'package-lock.json')) { & npm.cmd ci }
        else { & npm.cmd install }
        if ($LASTEXITCODE -ne 0) { throw 'Installation des dependances impossible.' }
    }

    $expoVersion = @(& $adb -s $serial shell dumpsys package host.exp.exponent 2>$null) -match 'versionName=' | Select-Object -First 1
    if (-not ($expoVersion -match 'versionName=58\.')) {
        $cachedApk = Join-Path $stateDirectory 'downloads\Expo-Go-58.0.6.apk'
        if (-not (Test-Path -LiteralPath $cachedApk)) { throw 'Expo Go 58 absent. Lancer scripts\setup-android.ps1 ou installer la version SDK 58 depuis https://expo.dev/go.' }
        & $adb -s $serial install -r $cachedApk
        if ($LASTEXITCODE -ne 0) { throw 'Installation de Expo Go impossible.' }
    }

    $listener = Get-NetTCPConnection -LocalPort $MetroPort -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($listener) {
        $serverProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $($listener.OwningProcess)" -ErrorAction SilentlyContinue
        $belongsToProject = $serverProcess -and $serverProcess.CommandLine -and ($serverProcess.CommandLine.IndexOf($projectRoot, [StringComparison]::OrdinalIgnoreCase) -ge 0)
        if (-not ($belongsToProject -and (Get-MetroStatus))) {
            throw "Le port $MetroPort est occupe par un autre service. Relancer avec -MetroPort 8088 ou fermer ce service."
        }
        Write-LaunchLog "Reutilisation du serveur Expo sur le port $MetroPort."
    } else {
        $powerShell = (Get-Process -Id $PID).Path
        $workerArguments = '-NoLogo -NoProfile -ExecutionPolicy Bypass -File "{0}" -MetroWorker -MetroPort {1}' -f $PSCommandPath, $MetroPort
        $worker = Start-Process -FilePath $powerShell -ArgumentList $workerArguments -WorkingDirectory $projectRoot -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $logDirectory "expo-$MetroPort.out.log") -RedirectStandardError (Join-Path $logDirectory "expo-$MetroPort.err.log")
        @{ projectRoot = $projectRoot; processId = $worker.Id; port = $MetroPort; startedAt = (Get-Date).ToString('o') } | ConvertTo-Json | Set-Content -LiteralPath $statePath
        $metroDeadline = (Get-Date).AddMinutes(2)
        while (-not (Get-MetroStatus)) {
            if ($worker.HasExited) { throw "Expo s'est arrete. Consulter $logDirectory\expo-$MetroPort.err.log" }
            if ((Get-Date) -gt $metroDeadline) { throw "Expo ne repond pas. Consulter $logDirectory\expo-$MetroPort.out.log" }
            Start-Sleep -Seconds 2
            $worker.Refresh()
        }
        Write-LaunchLog "Serveur Expo pret sur le port $MetroPort."
    }

    & $adb -s $serial reverse "tcp:$MetroPort" "tcp:$MetroPort"
    if ($LASTEXITCODE -ne 0) { throw 'Connexion entre Android et Expo impossible.' }
    & $adb -s $serial shell am start -a android.intent.action.VIEW -d "exp://127.0.0.1:$MetroPort" -p host.exp.exponent
    if ($LASTEXITCODE -ne 0) { throw 'Ouverture du projet dans Expo Go impossible.' }
    Write-LaunchLog 'Application ouverte dans Expo Go.'
} catch {
    $message = $_.Exception.Message
    Write-LaunchLog "ERREUR : $message"
    if ($ShowError) {
        $popup = New-Object -ComObject WScript.Shell
        $popup.Popup("$message`n`nJournaux : $logDirectory", 0, 'Mealie mobile - Android', 16) | Out-Null
    }
    Write-Error $message
    exit 1
} finally {
    if ($hasLauncherLock -and $launcherMutex) { $launcherMutex.ReleaseMutex() }
    if ($launcherMutex) { $launcherMutex.Dispose() }
}
