[CmdletBinding()]
param(
    [string]$AvdName = 'Mealie_Mobile',
    [ValidateRange(1024, 65535)][int]$MetroPort = 8087
)

$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$sdkCandidates = @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, (Join-Path $env:LOCALAPPDATA 'Android\Sdk'))
$sdkRoot = $sdkCandidates | Where-Object { $_ -and (Test-Path -LiteralPath (Join-Path $_ 'platform-tools\adb.exe')) } | Select-Object -First 1
if ($sdkRoot) {
    $adb = Join-Path $sdkRoot 'platform-tools\adb.exe'
    foreach ($line in @(& $adb devices)) {
        if ($line -match '^(emulator-\d+)\s+(device|offline)$') {
            $serial = $Matches[1]
            if (@(& $adb -s $serial emu avd name 2>$null) -contains $AvdName) {
                & $adb -s $serial emu kill
            }
        }
    }
}
foreach ($listener in @(Get-NetTCPConnection -LocalPort $MetroPort -State Listen -ErrorAction SilentlyContinue)) {
    $serverProcess = Get-CimInstance Win32_Process -Filter "ProcessId = $($listener.OwningProcess)" -ErrorAction SilentlyContinue
    if ($serverProcess -and $serverProcess.CommandLine -and ($serverProcess.CommandLine.IndexOf($projectRoot, [StringComparison]::OrdinalIgnoreCase) -ge 0)) {
        Stop-Process -Id $listener.OwningProcess
        Write-Host "Serveur Expo du projet arrete (port $MetroPort)."
    } else {
        Write-Warning "Le port $MetroPort appartient a un autre service : il est conserve."
    }
}
