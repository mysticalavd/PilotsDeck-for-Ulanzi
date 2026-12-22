$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$packageRoot = Join-Path $PSScriptRoot "com.ulanzi.pilotsdeck.ulanziPlugin"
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
    npm ci --omit=dev
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to install the Ulanzi plugin's production dependencies."
    }
} finally {
    Pop-Location
}

dotnet publish (Join-Path $repoRoot "Plugin/Plugin.csproj") `
    --configuration Release `
    --runtime win-x64 `
    --self-contained false `
    --output $runtime
if ($LASTEXITCODE -ne 0) {
    throw "PilotsDeck publish failed. Resolve the build errors before installing the Ulanzi plugin."
}

Write-Host "Ulanzi plugin package prepared at: $packageRoot"
