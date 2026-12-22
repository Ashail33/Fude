#Requires -Version 5.1
[CmdletBinding()]
param(
    [string] $EngineRoot = "$env:ProgramFiles\Epic Games\UE_5.6",
    [string] $OutputRoot = (Join-Path $PSScriptRoot 'out'),
    [switch] $Smoke
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
if ($env:OS -ne 'Windows_NT') { throw 'Run this script on Windows with Unreal Engine 5.6 installed.' }

$projectDir = (Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..\Fude')).ProviderPath
$project = Join-Path $projectDir 'Fude.uproject'
$engine = (Resolve-Path -LiteralPath $EngineRoot).ProviderPath
$uat = Join-Path $engine 'Engine\Build\BatchFiles\RunUAT.bat'
$version = Join-Path $engine 'Engine\Build\Build.version'
$data = Join-Path $projectDir 'Content\Data'
foreach ($file in @($project, $uat, $version, "$data\Book.tsv", "$data\Noto-LICENSE.txt")) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "Missing required file: $file" }
}
$ue = Get-Content -LiteralPath $version -Raw | ConvertFrom-Json
if ($ue.MajorVersion -ne 5 -or $ue.MinorVersion -ne 6) { throw 'Select an Unreal 5.6 installation with -EngineRoot.' }

# Use a fresh archive. UAT owns its temporary staging area, never an old depot.
$base = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputRoot)
$stamp = (Get-Date -Format 'yyyyMMdd-HHmmss') + '-' + [guid]::NewGuid().ToString('N').Substring(0, 8)
$archive = Join-Path $base $stamp
foreach ($path in @($uat, $project, $archive)) {
    # These pass through cmd.exe when invoking the batch file.
    if ($path -match '[&|<>^%!"\r\n]') { throw "Use a simple path without batch metacharacters: $path" }
}
if ($archive.StartsWith("$projectDir\", [StringComparison]::OrdinalIgnoreCase)) {
    throw 'Keep the archive outside the Unreal project directory.'
}

$arguments = @(
    'BuildCookRun', "-project=$project", '-target=Fude', '-platform=Win64',
    '-clientconfig=Shipping', '-map=/Engine/Maps/Entry', '-build', '-cook',
    '-stage', '-pak', '-iostore', '-package', '-prereqs', '-nodebuginfo',
    '-archive', "-archivedirectory=$archive", '-NoP4', '-unattended', '-utf8output'
)
Write-Host "Packaging Kotoba no Maho to $archive"
& $uat @arguments
if ($LASTEXITCODE -ne 0) { throw "BuildCookRun exited with code $LASTEXITCODE." }

$windows = Join-Path $archive 'Windows'
$exe = Join-Path $windows 'Fude.exe'
$shipping = Join-Path $windows 'Fude\Binaries\Win64\Fude-Win64-Shipping.exe'
foreach ($file in @($exe, $shipping)) {
    if ((Get-Item -LiteralPath $file).Length -eq 0) { throw "Empty executable: $file" }
}
# Fude loads this directory directly. Verify every loose file before launching.
$staged = Join-Path $windows 'Fude\Content\Data'
foreach ($source in (Get-ChildItem -LiteralPath $data -File -Recurse)) {
    $copy = Join-Path $staged ($source.FullName.Substring($data.Length + 1))
    if ((Get-FileHash -LiteralPath $source.FullName).Hash -ne (Get-FileHash -LiteralPath $copy).Hash) {
        throw "Staged data differs from source: $copy"
    }
}

Write-Host "Verified Windows archive: $windows"
if ($Smoke) {
    Write-Host 'Starting a local session. Check the first lesson and quit the game normally.'
    Start-Process -FilePath $exe -WorkingDirectory $windows -ArgumentList '-windowed -ResX=1280 -ResY=720'
}
