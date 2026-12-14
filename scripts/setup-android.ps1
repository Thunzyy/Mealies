[CmdletBinding()]
param(
    [ValidatePattern('^[A-Za-z0-9_-]+$')][string]$AvdName = 'Mealie_Mobile'
)

$ErrorActionPreference = 'Stop'
$sdkCandidates = @($env:ANDROID_HOME, $env:ANDROID_SDK_ROOT, (Join-Path $env:LOCALAPPDATA 'Android\Sdk'))
$sdkRoot = $sdkCandidates | Where-Object { $_ -and (Test-Path -LiteralPath (Join-Path $_ 'emulator\emulator.exe')) } | Select-Object -First 1
if (-not $sdkRoot) { throw 'Installer Android Studio avec Android SDK et Android Emulator avant de continuer.' }
$env:ANDROID_HOME = $sdkRoot
$env:ANDROID_SDK_ROOT = $sdkRoot
$studioJava = Join-Path $env:ProgramFiles 'Android\Android Studio\jbr'
if (Test-Path -LiteralPath (Join-Path $studioJava 'bin\java.exe')) { $env:JAVA_HOME = $studioJava }
$systemImage = 'system-images;android-36.1;google_apis_playstore;x86_64'
if (-not (Test-Path -LiteralPath (Join-Path $sdkRoot 'system-images\android-36.1\google_apis_playstore\x86_64\system.img'))) {
    throw "Installer l'image Android 36.1 Google Play x86_64 dans Android Studio (SDK Manager). Les licences eventuelles doivent etre acceptees par l'utilisateur."
}
$avdManager = Join-Path $sdkRoot 'cmdline-tools\latest\bin\avdmanager.bat'
if (-not (Test-Path -LiteralPath $avdManager)) { throw 'Installer Android SDK Command-line Tools depuis Android Studio.' }
$avdDirectory = Join-Path $env:USERPROFILE ".android\avd\$AvdName.avd"
$avdMetadata = Join-Path $env:USERPROFILE ".android\avd\$AvdName.ini"
if (-not (Test-Path -LiteralPath $avdMetadata)) {
    'no' | & $avdManager create avd --name $AvdName --package $systemImage --device pixel_5
    if ($LASTEXITCODE -ne 0) { throw 'Creation de l emulateur impossible.' }
}
# Command-line Tools <=19 can write android-0 for minor-version images.
# Correct only this dedicated AVD, preserving all other installed devices.
$metadata = Get-Content -LiteralPath $avdMetadata -Raw
$metadata = [regex]::Replace($metadata, '(?m)^target=.*$', 'target=android-36.1')
[IO.File]::WriteAllText($avdMetadata, $metadata, [Text.UTF8Encoding]::new($false))
$configPath = Join-Path $avdDirectory 'config.ini'
$config = Get-Content -LiteralPath $configPath -Raw
$settings = @{
    'target' = 'android-36.1'
    'PlayStore.enabled' = 'yes'
    'avd.id' = $AvdName
    'avd.name' = 'Mealie Mobile'
    'disk.dataPartition.size' = '8G'
    'hw.gpu.enabled' = 'yes'
    'hw.gpu.mode' = 'host'
    'hw.ramSize' = '3072'
    'hw.keyboard' = 'yes'
    'showDeviceFrame' = 'no'
}
foreach ($key in $settings.Keys) {
    $pattern = '(?m)^' + [regex]::Escape($key) + '=.*$'
    if ($config -match $pattern) { $config = [regex]::Replace($config, $pattern, $key + '=' + $settings[$key]) }
    else { $config += "`n$key=$($settings[$key])`n" }
}
[IO.File]::WriteAllText($configPath, $config, [Text.UTF8Encoding]::new($false))

$downloadDirectory = Join-Path $env:LOCALAPPDATA 'MealieMobile\downloads'
New-Item -ItemType Directory -Force -Path $downloadDirectory | Out-Null
$apkPath = Join-Path $downloadDirectory 'Expo-Go-58.0.6.apk'
$expectedHash = 'd15a4e02fc97ac4d86b8bfa4bde9dad377359fa26a42f40ff84a1f718bd70fb8'
if (-not (Test-Path -LiteralPath $apkPath)) {
    Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/expo/expo-go-releases/releases/download/Expo-Go-58.0.6/Expo-Go-58.0.6.apk' -OutFile $apkPath
}
if ((Get-FileHash -LiteralPath $apkPath -Algorithm SHA256).Hash -ne $expectedHash) { throw 'Empreinte Expo Go incorrecte. Le fichier APK ne sera pas installe.' }
& (Join-Path $PSScriptRoot 'create-android-shortcut.ps1')
Write-Host "Emulateur $AvdName prepare. Expo Go 58.0.6 verifie. Utiliser le raccourci du Bureau pour demarrer."
