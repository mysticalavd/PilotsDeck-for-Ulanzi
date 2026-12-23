### PRE
### pwsh -ExecutionPolicy Unrestricted -file "$(ProjectDir)..\NuPreBuild.ps1" $(SolutionDir) $(ProjectDir) "PROJECT" PACKAGES...

$basePath = $args[0]
$projectDir = $args[1]
if ($args[0] -eq "*Undefined*" -or -not $args[0]) {
	cd $projectDir
	cd ..
	$basePath = (pwd).Path
}

if ((Test-Path -Path (Join-Path $basePath "build.lck"))) {
	exit 0
}

$packageName = $args[2]
$pathRepo = if ($env:PILOTSDECK_CFIT_ROOT) {
	Join-Path $env:PILOTSDECK_CFIT_ROOT "PackageRepo"
} else {
	"..\CFIT\PackageRepo"
}
$nugetCli = Join-Path $basePath "nuget.exe"

$packCfg = "packages.config"
Function GetInstalledVersion{
	param ($package)
	if ((Test-Path -Path $packCfg)) {
		return (([xml](Get-Content $packCfg)).packages.ChildNodes | Where-Object id -like $package).version
	} else {
		$regex = (dotnet list package | Select-String -Pattern ($package + '\s+\S+\s+(\S+)'))
		if ($regex.Matches -and $regex.Matches.length -gt 0 -and $regex.Matches[0].Groups.length -gt 1) {
			return $regex.Matches[0].Groups[1].Value
		} else {
			return ""
		}
	}
}

Function UpdatePackage{
	param ($package)
	if ((Test-Path -Path $packCfg)) {
		& $nugetCli update $packCfg -Id $package -Source $pathRepo -NonInteractive -Verbosity quiet
		if ($LASTEXITCODE -ne 0) {
			throw "NuGet failed to update '$package' from '$pathRepo'."
		}
	} else {
		dotnet add package $package | Out-Null
		if ($LASTEXITCODE -ne 0) {
			throw "dotnet failed to add package '$package'."
		}
	}
}

cd $basePath
if (-not (Test-Path -Path $pathRepo)) {
	throw "The CFIT package repository was not found: $pathRepo"
}
cd $pathRepo
$pathRepo = (pwd).Path

Write-Host "Checking NuGet Dependencies for $packageName ..."
cd $projectDir
$count = 0
for ($index = 3; $index -lt $args.length; $index++) {
	$package = $args[$index]
	$packageVersion = GetInstalledVersion($package)
	$latestFile = Get-ChildItem -Path $pathRepo -Filter "$package.*.nupkg" -File |
		Sort-Object LastWriteTime -Descending |
		Select-Object -First 1
	$latestVersion = ""
	if ($latestFile -and $latestFile.Name -match '(\d+\.\d+\.\d+\.\d+)\.nupkg$') {
		$latestVersion = $Matches[1]
	}
	if ($latestVersion -and $packageVersion -and $latestVersion -ne $packageVersion) {
		Write-Host " => Updating '$package': $packageVersion => $latestVersion"
		UpdatePackage($package)
		$count++
	}	
}

if ($count -gt 0) {
	if (-not (Test-Path -Path $packCfg)) {
		dotnet restore --verbosity quiet
	}
}
exit 0