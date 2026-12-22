$ErrorActionPreference = "Stop"

$pluginFolderName = "com.ulanzi.pilotsdeck.ulanziPlugin"
$sourcePlugin = Join-Path $PSScriptRoot $pluginFolderName
$manifestPath = Join-Path $sourcePlugin "manifest.json"
$executablePath = Join-Path $sourcePlugin "runtime/PilotsDeck.exe"
$runtimeConfigPath = Join-Path $sourcePlugin "runtime/PilotsDeck.runtimeconfig.json"
$webSocketPackagePath = Join-Path $sourcePlugin "node_modules/ws/package.json"

if (-not (Test-Path $manifestPath)) {
    throw "The Ulanzi plugin package is missing. Extract the complete installer ZIP before running this script."
}
if (-not (Test-Path $executablePath)) {
    throw "PilotsDeck.exe is missing from the package. Rebuild the installer ZIP on Windows."
}
if (-not (Test-Path $runtimeConfigPath)) {
    throw "PilotsDeck.runtimeconfig.json is missing from the package. Rebuild the installer ZIP on Windows."
}
if (-not (Test-Path $webSocketPackagePath)) {
    throw "The bridge dependency 'ws' is missing from the package. Rebuild the installer ZIP on Windows."
}

$manifest = Get-Content $manifestPath -Raw | ConvertFrom-Json
if ($manifest.UUID -ne "com.ulanzi.ulanzistudio.pilotsdeck") {
    throw "Unexpected Ulanzi plugin UUID in manifest: $($manifest.UUID)"
}

$runtimeConfig = Get-Content $runtimeConfigPath -Raw | ConvertFrom-Json
$frameworks = @()
if ($runtimeConfig.runtimeOptions.framework) {
    $frameworks += $runtimeConfig.runtimeOptions.framework
}
if ($runtimeConfig.runtimeOptions.frameworks) {
    $frameworks += $runtimeConfig.runtimeOptions.frameworks
}
$desktopFramework = $frameworks |
    Where-Object { $_.name -eq "Microsoft.WindowsDesktop.App" } |
    Select-Object -First 1
if (-not $desktopFramework) {
    throw "Could not determine the required Microsoft.WindowsDesktop.App runtime from PilotsDeck.runtimeconfig.json."
}
if ($desktopFramework.version -notmatch '^\d+\.\d+\.\d+(\.\d+)?$') {
    throw "Invalid Microsoft.WindowsDesktop.App version in PilotsDeck.runtimeconfig.json: $($desktopFramework.version)"
}

$requiredRuntimeVersion = [version]$desktopFramework.version
$desktopRuntimePath = Join-Path $env:ProgramFiles "dotnet/shared/Microsoft.WindowsDesktop.App"
$hasCompatibleRuntime = $false
if (Test-Path -LiteralPath $desktopRuntimePath) {
    foreach ($runtimeDirectory in Get-ChildItem -LiteralPath $desktopRuntimePath -Directory) {
        if ($runtimeDirectory.Name -match '^\d+\.\d+\.\d+(\.\d+)?$') {
            $runtimeVersion = [version]$runtimeDirectory.Name
            if ($runtimeVersion -ge $requiredRuntimeVersion) {
                $hasCompatibleRuntime = $true
                break
            }
        }
    }
}
if (-not $hasCompatibleRuntime) {
    throw "Microsoft Windows Desktop Runtime $requiredRuntimeVersion (x64) or a later compatible version is required. Install it from https://dotnet.microsoft.com/download/dotnet/10.0, then run this installer again. Stream Deck is not required."
}

$pluginsDirectory = Join-Path $env:APPDATA "Ulanzi/UlanziDeck/Plugins"
$destinationPlugin = Join-Path $pluginsDirectory $pluginFolderName
New-Item -ItemType Directory -Force -Path $destinationPlugin | Out-Null
Get-ChildItem -LiteralPath $sourcePlugin -Force |
    Copy-Item -Destination $destinationPlugin -Recurse -Force

Write-Host "PilotsDeck for Ulanzi $($manifest.Version) was installed to:"
Write-Host "  $destinationPlugin"
Write-Host "No Stream Deck software or installer was used."
Write-Host "Restart Ulanzi Studio to load the plugin."
