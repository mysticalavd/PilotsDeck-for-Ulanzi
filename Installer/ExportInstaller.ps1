### POST (Installer)
### pwsh -ExecutionPolicy Unrestricted -file "$(ProjectDir)ExportInstaller.ps1" $(SolutionDir) $(TargetDir) $(TargetFileName) "<APP>"

#Exit inner Invocation when invoked with dotnet cli
if ($args[0] -eq "*Undefined*") {
	exit 0
}

$ErrorActionPreference = "Stop"

#Script Parameters
$pathBase = $args[0]						#0 Solution Directory
$binOutDir = $args[1]						#1 Absolute Path to Output Directory
$binOutFile = $args[2]						#2 Installer Binary Filename
$binOutPath = Join-Path $args[1] $args[2]
$appName = $args[3]							#3 Application Name to use in Filename
$suffix = "latest"							#4 (Optional) Suffix to add to the File (default 'latest')
if ([bool]$args[4]) {
	$suffix = $args[4]
}

Write-Host "Exporting $appName Installer ..."
$standardInstaller = Join-Path $pathBase "$appName-Installer-$suffix.exe"
Copy-Item $binOutPath $standardInstaller -Force | Out-Null

$ulanziPayload = Join-Path $pathBase "Installer\Payload\UlanziPackage.zip"
if (Test-Path $ulanziPayload) {
    $ulanziInstaller = Join-Path $pathBase "$appName-Ulanzi-Installer-$suffix.exe"
    Copy-Item $binOutPath $ulanziInstaller -Force | Out-Null

    $configSource = Join-Path $binOutDir ($binOutFile + ".config")
    if (Test-Path $configSource) {
        Copy-Item $configSource ($standardInstaller + ".config") -Force
        Copy-Item $configSource ($ulanziInstaller + ".config") -Force
    }

    Write-Host "Exported Ulanzi-only installer: $ulanziInstaller"
}

