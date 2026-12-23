param(
    [switch]$UseInstalledPilotsDeck
)

$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$packageRoot = Join-Path $PSScriptRoot "com.ulanzi.pilotsdeck.ulanziPlugin"
$installerScript = Join-Path $PSScriptRoot "Install-PilotsDeck-Ulanzi.ps1"
$installerLauncher = Join-Path $PSScriptRoot "Install-PilotsDeck-Ulanzi.cmd"
$resources = Join-Path $packageRoot "resources"
$runtime = Join-Path $packageRoot "runtime"
$sourceImages = Join-Path $repoRoot "Plugin/Plugin/Images"

if ($env:OS -ne "Windows_NT") {
    throw "This packaging script must be run on Windows."
}

New-Item -ItemType Directory -Force -Path $resources, $runtime | Out-Null
Copy-Item (Join-Path $repoRoot "LICENSE") (Join-Path $packageRoot "LICENSE") -Force
Copy-Item (Join-Path $sourceImages "PluginIcon.png") (Join-Path $resources "PluginIcon.png") -Force
Copy-Item (Join-Path $sourceImages "category.png") (Join-Path $resources "category.png") -Force
Copy-Item (Join-Path $sourceImages "Wait.png") (Join-Path $resources "Wait.png") -Force

$actionImages = @(
    "ActionDisplay.png",
    "ActionSwitch.png",
    "ActionSwitchDisplay.png",
    "ActionSwitchKorry.png",
    "ActionRadio.png",
    "ActionGaugeBar.png",
    "ActionGaugeBarDual.png",
    "ActionMeta.png",
    "ActionProfileSwitcher.png"
)
foreach ($image in $actionImages) {
    Copy-Item (Join-Path $sourceImages $image) (Join-Path $resources $image) -Force
}

Push-Location $packageRoot
try {
    npm.cmd ci --omit=dev
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to install the Ulanzi plugin's production dependencies."
    }
} finally {
    Pop-Location
}

if ($UseInstalledPilotsDeck) {
    $installedPlugin = Join-Path $env:APPDATA "Elgato/StreamDeck/Plugins/com.extension.pilotsdeck.sdPlugin"
    $installedExecutable = Join-Path $installedPlugin "PilotsDeck.exe"
    if (-not (Test-Path $installedExecutable)) {
        throw "PilotsDeck.exe was not found in the installed Stream Deck plugin folder: $installedPlugin. Install PilotsDeck-Installer-latest.exe first."
    }

    Copy-Item (Join-Path $installedPlugin "*") $runtime -Recurse -Force
} else {
    dotnet publish (Join-Path $repoRoot "Plugin/Plugin.csproj") `
        --configuration Release `
        --runtime win-x64 `
        --self-contained false `
        --output $runtime
    if ($LASTEXITCODE -ne 0) {
        throw "PilotsDeck publish failed. Resolve the build errors before installing the Ulanzi plugin."
    }
}

$manifest = Get-Content (Join-Path $packageRoot "manifest.json") -Raw | ConvertFrom-Json
$archivePath = Join-Path $PSScriptRoot "PilotsDeck-Ulanzi-$($manifest.Version).zip"
Compress-Archive -Path $packageRoot, $installerScript, $installerLauncher `
    -DestinationPath $archivePath `
    -Force

$installerPayload = Join-Path $repoRoot "Installer/Payload"
New-Item -ItemType Directory -Force -Path $installerPayload | Out-Null
$embeddedPackage = Join-Path $installerPayload "UlanziPackage.zip"
Compress-Archive -Path $packageRoot -DestinationPath $embeddedPackage -Force

Write-Host "Ulanzi plugin package prepared at: $packageRoot"
Write-Host "Standalone Ulanzi installer package prepared at: $archivePath"
Write-Host "Ulanzi installer payload prepared at: $embeddedPackage"
Write-Host "Run .\UlanziBridge\build-installer.ps1 -UseInstalledPilotsDeck to bootstrap CFIT packages and build the integrated installer."
