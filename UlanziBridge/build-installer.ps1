#requires -Version 7.4

[CmdletBinding()]
param(
    [switch]$UseInstalledPilotsDeck,
    [string]$CfitRoot = (Join-Path (Split-Path -Parent $PSScriptRoot) "..\CFIT")
)

$ErrorActionPreference = "Stop"

$repoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..")).Path
$CfitRoot = (Resolve-Path -LiteralPath $CfitRoot).Path
$packageRepo = Join-Path $CfitRoot "PackageRepo"
$installedPlugin = Join-Path $env:APPDATA "Elgato/StreamDeck/Plugins/com.extension.pilotsdeck.sdPlugin"
$releasePlugin = Join-Path $repoRoot "Releases/com.extension.pilotsdeck.sdPlugin"
$installerProject = Join-Path $repoRoot "Installer/Installer.csproj"
$packagesConfig = Join-Path $repoRoot "Installer/packages.config"
$nugetExe = Join-Path $repoRoot "nuget.exe"
$sevenZip = "C:\Program Files\7-Zip\7z.exe"
$vswhere = Join-Path ${env:ProgramFiles(x86)} "Microsoft Visual Studio/Installer/vswhere.exe"
$msbuild = $null
$temporaryCfitRoot = Join-Path ([IO.Path]::GetTempPath()) "PilotsDeck-CFIT-Build-$([guid]::NewGuid().ToString('N'))"
$generatedReleasePlugin = $false
$originalCfitRoot = $env:PILOTSDECK_CFIT_ROOT
$buildFiles = @{}

if ($env:OS -ne "Windows_NT") {
    throw "This installer build must be run on Windows."
}
if (-not $UseInstalledPilotsDeck) {
    throw "Pass -UseInstalledPilotsDeck to use the installed PilotsDeck files as the build payload."
}
if ($repoRoot -match '\s') {
    throw "The repository path contains whitespace. Move it to a path without spaces (for example, C:\src\PilotsDeckPort) because the legacy Installer build events pass some paths unquoted."
}
if (-not (Test-Path -LiteralPath (Join-Path $CfitRoot "CFIT.sln"))) {
    throw "CFIT.sln was not found under '$CfitRoot'. Clone JKWTCN's CFIT fork there or pass its path with -CfitRoot."
}
if (-not (Test-Path -LiteralPath (Join-Path $installedPlugin "PilotsDeck.exe"))) {
    throw "PilotsDeck.exe was not found in '$installedPlugin'. Install PilotsDeck on this build PC first."
}
if (-not (Test-Path -LiteralPath $nugetExe)) {
    throw "nuget.exe is missing from the repository root: $nugetExe"
}
if (-not (Test-Path -LiteralPath $sevenZip)) {
    throw "7-Zip is required at '$sevenZip' by the existing Installer packaging step."
}
if (-not (Test-Path -LiteralPath $vswhere)) {
    throw "Visual Studio Installer's vswhere.exe was not found. Install Visual Studio Build Tools with MSBuild."
}

$dotnet = (Get-Command dotnet -ErrorAction Stop).Source
$null = Get-Command pwsh -ErrorAction Stop
$msbuild = & $vswhere -latest -products "*" -requires Microsoft.Component.MSBuild -find "MSBuild\**\Bin\MSBuild.exe" |
    Select-Object -First 1
if (-not $msbuild) {
    throw "Visual Studio MSBuild was not found. Install the .NET Framework 4.8 targeting pack as well."
}

$cfitProjects = @("AppLogger", "AppTools", "Installer")
foreach ($name in $cfitProjects) {
    $path = Join-Path $CfitRoot "$name/$name.csproj"
    if (-not (Test-Path -LiteralPath $path)) {
        throw "Missing CFIT project: $path"
    }

    $source = [IO.File]::ReadAllText($path)
    if ($source -notmatch 'Target Name="PostBuild"[^>]*Condition="[^"]*SkipCfitBuildHooks[^"]*"') {
        throw "The CFIT project '$name' does not include JKWTCN's SkipCfitBuildHooks support. Use https://github.com/JKWTCN/CFIT."
    }
    if ($name -ne "AppLogger" -and $source -notmatch 'Target Name="PreBuild"[^>]*Condition="[^"]*SkipCfitBuildHooks[^"]*"') {
        throw "The CFIT project '$name' does not include JKWTCN's SkipCfitBuildHooks support. Use https://github.com/JKWTCN/CFIT."
    }
}

function Invoke-CheckedCommand {
    param(
        [Parameter(Mandatory = $true)][string]$FilePath,
        [Parameter(Mandatory = $true)][string[]]$Arguments
    )

    & $FilePath @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "'$FilePath' failed with exit code $LASTEXITCODE."
    }
}

function Save-BuildFile {
    param([Parameter(Mandatory = $true)][string]$Path)

    $resolvedPath = [IO.Path]::GetFullPath($Path)
    if (-not $buildFiles.ContainsKey($resolvedPath)) {
        if (Test-Path -LiteralPath $resolvedPath -PathType Leaf) {
            $buildFiles[$resolvedPath] = [pscustomobject]@{
                Existed = $true
                Bytes = [IO.File]::ReadAllBytes($resolvedPath)
            }
        } else {
            $buildFiles[$resolvedPath] = [pscustomobject]@{
                Existed = $false
                Bytes = $null
            }
        }
    }
}

function Restore-BuildFiles {
    foreach ($entry in $buildFiles.GetEnumerator()) {
        if ($entry.Value.Existed) {
            [IO.File]::WriteAllBytes($entry.Key, $entry.Value.Bytes)
        } elseif (Test-Path -LiteralPath $entry.Key -PathType Leaf) {
            Remove-Item -LiteralPath $entry.Key -Force
        }
    }
}

function Read-XmlFile {
    param([Parameter(Mandatory = $true)][string]$Path)

    $document = [Xml.XmlDocument]::new()
    $document.PreserveWhitespace = $true
    $document.Load($Path)
    return $document
}

function Write-XmlFile {
    param(
        [Parameter(Mandatory = $true)][Xml.XmlDocument]$Document,
        [Parameter(Mandatory = $true)][string]$Path
    )

    $settings = [Xml.XmlWriterSettings]::new()
    $settings.Encoding = [Text.UTF8Encoding]::new($false)
    $settings.Indent = $false
    $writer = [Xml.XmlWriter]::Create($Path, $settings)
    try {
        $Document.Save($writer)
    } finally {
        $writer.Dispose()
    }
}

function Set-CfitPackageReferences {
    param(
        [Parameter(Mandatory = $true)][string]$ProjectPath,
        [Parameter(Mandatory = $true)][hashtable]$Packages
    )

    $document = Read-XmlFile $ProjectPath
    foreach ($reference in $document.SelectNodes('//*[local-name()="PackageReference"]')) {
        $id = $reference.GetAttribute("Include")
        if (-not $id.StartsWith("CFIT.", [StringComparison]::Ordinal)) {
            continue
        }
        if (-not $Packages.ContainsKey($id)) {
            throw "Cannot build '$ProjectPath': CFIT package '$id' has not been built yet."
        }
        if (-not $reference.HasAttribute("Version")) {
            throw "Unsupported CFIT PackageReference format for '$id' in '$ProjectPath'."
        }

        $reference.SetAttribute("Version", $Packages[$id].Version.ToString())
    }
    Write-XmlFile $document $ProjectPath
}

function Get-PackageMetadata {
    param(
        [Parameter(Mandatory = $true)][string]$PackagePath,
        [Parameter(Mandatory = $true)][string]$PackageId,
        [Parameter(Mandatory = $true)][hashtable]$Packages,
        [Parameter(Mandatory = $true)][version]$Version
    )

    $archive = [IO.Compression.ZipFile]::OpenRead($PackagePath)
    try {
        $assemblyEntry = @($archive.Entries | Where-Object {
            $_.FullName -match ("^lib/net48(?:-[^/]*)?/" + [regex]::Escape("$PackageId.dll") + "$")
        })
        if ($assemblyEntry.Count -ne 1) {
            throw "Expected one .NET Framework 4.8 assembly for '$PackageId' in '$PackagePath'."
        }

        $nuspecEntry = $archive.Entries |
            Where-Object { $_.FullName.EndsWith(".nuspec", [StringComparison]::OrdinalIgnoreCase) } |
            Select-Object -First 1
        if (-not $nuspecEntry) {
            throw "The CFIT package has no nuspec: $PackagePath"
        }

        $reader = [IO.StreamReader]::new($nuspecEntry.Open())
        try {
            $nuspec = [Xml.XmlDocument]::new()
            $nuspec.LoadXml($reader.ReadToEnd())
        } finally {
            $reader.Dispose()
        }

        foreach ($dependency in $nuspec.SelectNodes('//*[local-name()="dependency"]')) {
            $id = $dependency.GetAttribute("id")
            if (-not $id.StartsWith("CFIT.", [StringComparison]::Ordinal)) {
                continue
            }
            if (-not $Packages.ContainsKey($id)) {
                throw "'$PackageId' depends on unbuilt CFIT package '$id'."
            }
            $expected = $Packages[$id].Version.ToString()
            $actual = $dependency.GetAttribute("version")
            if ($actual -ne $expected -and $actual -ne "[$expected, )") {
                throw "'$PackageId' declares '$id' version '$actual'; expected '$expected'."
            }
        }

        return [pscustomobject]@{
            Id = $PackageId
            Version = $Version
            Path = $PackagePath
            LibPath = $assemblyEntry[0].FullName.Replace("/", "\")
        }
    } finally {
        $archive.Dispose()
    }
}

function Set-InstallerCfitReferences {
    param([Parameter(Mandatory = $true)][hashtable]$Packages)

    $config = Read-XmlFile $packagesConfig
    $seen = @{}
    foreach ($package in $config.SelectNodes('//*[local-name()="package"]')) {
        $id = $package.GetAttribute("id")
        if (-not $id.StartsWith("CFIT.", [StringComparison]::Ordinal)) {
            continue
        }
        if (-not $Packages.ContainsKey($id)) {
            throw "The Installer requires CFIT package '$id', but the build did not produce it."
        }
        $package.SetAttribute("version", $Packages[$id].Version.ToString())
        $seen[$id] = $true
    }
    Write-XmlFile $config $packagesConfig

    $project = Read-XmlFile $installerProject
    foreach ($reference in $project.SelectNodes('//*[local-name()="Reference"]')) {
        $include = $reference.GetAttribute("Include")
        $id = ($include -split ",")[0]
        if (-not $id.StartsWith("CFIT.", [StringComparison]::Ordinal)) {
            continue
        }
        if (-not $Packages.ContainsKey($id)) {
            throw "The Installer project references unbuilt CFIT assembly '$id'."
        }
        if (-not $reference.SelectSingleNode('./*[local-name()="HintPath"]')) {
            throw "Missing HintPath for CFIT assembly '$id' in '$installerProject'."
        }

        $reference.SetAttribute(
            "Include",
            [regex]::Replace($include, '(?<=Version=)[^,]+', $Packages[$id].Version.ToString())
        )
        $hintPath = $reference.SelectSingleNode('./*[local-name()="HintPath"]')
        $hintPath.InnerText = "..\packages\$id.$($Packages[$id].Version)\$($Packages[$id].LibPath)"
        $seen[$id] = $true
    }

    foreach ($id in $Packages.Keys) {
        if (-not $seen.ContainsKey($id)) {
            throw "Expected CFIT package '$id' was not referenced by the Installer project."
        }
    }
    Write-XmlFile $project $installerProject
}

$trackedBuildFiles = @(
    $packagesConfig,
    $installerProject,
    (Join-Path $repoRoot "Installer/Properties/AssemblyInfo.cs"),
    (Join-Path $repoRoot "Installer/Payload/AppPackage.zip"),
    (Join-Path $repoRoot "Installer/Payload/PluginConfig.json")
)
foreach ($path in $trackedBuildFiles) {
    Save-BuildFile $path
}

Push-Location $repoRoot
try {
    if (Test-Path -LiteralPath $releasePlugin) {
        if (-not (Test-Path -LiteralPath (Join-Path $releasePlugin "PilotsDeck.exe"))) {
            throw "The existing release payload is incomplete: $releasePlugin"
        }
    } else {
        New-Item -ItemType Directory -Force -Path (Split-Path -Parent $releasePlugin) | Out-Null
        Copy-Item -LiteralPath $installedPlugin -Destination $releasePlugin -Recurse
        $generatedReleasePlugin = $true
    }

    New-Item -ItemType Directory -Force -Path $packageRepo, $temporaryCfitRoot | Out-Null
    foreach ($name in $cfitProjects) {
        Copy-Item -LiteralPath (Join-Path $CfitRoot $name) -Destination $temporaryCfitRoot -Recurse
    }
    foreach ($sharedFile in @("global.json", "Directory.Build.props", "Directory.Build.targets", "Directory.Packages.props")) {
        $source = Join-Path $CfitRoot $sharedFile
        if (Test-Path -LiteralPath $source -PathType Leaf) {
            Copy-Item -LiteralPath $source -Destination $temporaryCfitRoot
        }
    }

    $versions = foreach ($file in Get-ChildItem -LiteralPath $packageRepo -Filter "CFIT.*.nupkg" -File) {
        if ($file.Name -match '^CFIT\.[^.]+\.(\d+\.\d+\.\d+\.\d+)\.nupkg$') {
            [version]$Matches[1]
        }
    }
    $latestVersion = $versions | Sort-Object -Descending | Select-Object -First 1
    $now = Get-Date
    $revision = ($now.Minute * 60) + $now.Second
    $buildVersion = [version]::Parse("$($now.Year).$($now.DayOfYear).$($now.Hour).$revision")
    if ($latestVersion -and $buildVersion -le $latestVersion) {
        $buildVersion = [version]::new(
            $latestVersion.Major,
            $latestVersion.Minor,
            $latestVersion.Build,
            $latestVersion.Revision + 1
        )
    }

    $packages = @{}
    foreach ($name in $cfitProjects) {
        $projectPath = Join-Path $temporaryCfitRoot "$name/$name.csproj"
        Set-CfitPackageReferences $projectPath $packages

        $packageArguments = @(
            "pack",
            $projectPath,
            "-c", "Release",
            "-o", $packageRepo,
            "-p:TargetFrameworks=net48-windows10.0.17763.0",
            "-p:Version=$buildVersion",
            "-p:PackageVersion=$buildVersion",
            "-p:AssemblyVersion=$buildVersion",
            "-p:FileVersion=$buildVersion",
            "-p:SkipCfitBuildHooks=true",
            "-p:RestoreAdditionalProjectSources=$packageRepo",
            "-p:SolutionDir=$temporaryCfitRoot\",
            "--nologo",
            "-v", "minimal"
        )
        Write-Host "Packing CFIT.$name $buildVersion ..."
        Invoke-CheckedCommand $dotnet $packageArguments

        $packageId = "CFIT.$name"
        $packagePath = Join-Path $packageRepo "$packageId.$buildVersion.nupkg"
        if (-not (Test-Path -LiteralPath $packagePath -PathType Leaf)) {
            throw "The CFIT build did not produce '$packagePath'."
        }
        $packages[$packageId] = Get-PackageMetadata $packagePath $packageId $packages $buildVersion
    }

    Set-InstallerCfitReferences $packages
    $packageSources = "$packageRepo;https://api.nuget.org/v3/index.json"
    Invoke-CheckedCommand $nugetExe @(
        "restore",
        $packagesConfig,
        "-PackagesDirectory", (Join-Path $repoRoot "packages"),
        "-Source", $packageSources,
        "-NonInteractive",
        "-Verbosity", "quiet"
    )

    $env:PILOTSDECK_CFIT_ROOT = $CfitRoot
    Write-Host "Preparing the Ulanzi plugin and installer payloads ..."
    & (Join-Path $PSScriptRoot "build-windows.ps1") -UseInstalledPilotsDeck

    $solutionDir = "$repoRoot\"
    $msbuildArguments = @(
        $installerProject,
        "-t:Rebuild",
        "-p:Configuration=Release",
        "-p:Platform=x64",
        "-p:SolutionDir=$solutionDir",
        "-nologo",
        "-v:minimal"
    )
    Write-Host "Building the integrated Ulanzi installer ..."
    $buildStartedUtc = [DateTime]::UtcNow
    Invoke-CheckedCommand $msbuild $msbuildArguments

    $ulanziInstaller = Join-Path $repoRoot "PilotsDeck-Ulanzi-Installer-latest.exe"
    $ulanziConfig = "$ulanziInstaller.config"
    if (-not (Test-Path -LiteralPath $ulanziInstaller -PathType Leaf) -or
        (Get-Item -LiteralPath $ulanziInstaller).LastWriteTimeUtc -lt $buildStartedUtc) {
        throw "The build completed without exporting '$ulanziInstaller'."
    }
    if (-not (Test-Path -LiteralPath $ulanziConfig -PathType Leaf) -or
        (Get-Item -LiteralPath $ulanziConfig).LastWriteTimeUtc -lt $buildStartedUtc) {
        throw "The installer config sidecar was not exported: $ulanziConfig"
    }

    Write-Host "Integrated Ulanzi installer created:"
    Write-Host "  $ulanziInstaller"
    Write-Host "  $ulanziConfig"
} finally {
    $env:PILOTSDECK_CFIT_ROOT = $originalCfitRoot
    try {
        Restore-BuildFiles
    } finally {
        try {
            if ($generatedReleasePlugin -and (Test-Path -LiteralPath $releasePlugin)) {
                Remove-Item -LiteralPath $releasePlugin -Recurse -Force
            }
            if (Test-Path -LiteralPath $temporaryCfitRoot) {
                Remove-Item -LiteralPath $temporaryCfitRoot -Recurse -Force
            }
        } finally {
            Pop-Location
        }
    }
}
