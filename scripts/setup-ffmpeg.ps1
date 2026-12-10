<#
  Provision the native FFmpeg development libraries used by ffmpeg-sys-next.

  Runtime ffmpeg.exe/ffprobe.exe sidecars are intentionally handled by
  setup-sidecars.ps1 and are not part of this development dependency.

  The vcpkg revision is pinned in vcpkg-configuration.json so a fresh clone
  gets the same FFmpeg port and patches. Set VCPKG_ROOT to use a shared vcpkg
  checkout; otherwise a local checkout is kept in .tools/vcpkg (gitignored).
#>

[CmdletBinding()]
param(
    [string]$VcpkgRoot = "",
    [string]$Triplet = "x64-windows-static-md",
    [switch]$Force
)

$ErrorActionPreference = "Stop"

if ($env:OS -ne "Windows_NT") {
    throw "scripts/setup-ffmpeg.ps1 is only for Windows MSVC builds. Use scripts/setup-ffmpeg.sh on Unix hosts."
}

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$projectRoot = Split-Path -Parent $scriptDir
$configPath = Join-Path $projectRoot "vcpkg-configuration.json"
$manifestPath = Join-Path $projectRoot "vcpkg.json"
$installRoot = Join-Path $projectRoot "vcpkg_installed"
$llvmVersion = "19.1.7"
$llvmRoot = Join-Path $projectRoot ".tools\llvm-$llvmVersion"
$llvmInstaller = Join-Path $env:TEMP "videx-LLVM-$llvmVersion-win64.exe"
$llvmUrl = "https://github.com/llvm/llvm-project/releases/download/llvmorg-$llvmVersion/LLVM-$llvmVersion-win64.exe"
$llvmSha256 = "F19AE5BC4823AC69EC01DC2DED503EC80A04AD2208DDA1595D1F0413C148EF90"

if (-not (Test-Path $configPath) -or -not (Test-Path $manifestPath)) {
    throw "The pinned vcpkg manifest/configuration is missing from $projectRoot."
}

if (-not $VcpkgRoot) {
    $VcpkgRoot = $env:VCPKG_ROOT
}
if (-not $VcpkgRoot) {
    $VcpkgRoot = Join-Path $projectRoot ".tools\vcpkg"
}
$VcpkgRoot = [System.IO.Path]::GetFullPath($VcpkgRoot)

$baseline = (Get-Content -Raw $configPath | ConvertFrom-Json).'default-registry'.baseline
if (-not $baseline) {
    throw "No pinned vcpkg baseline was found in $configPath."
}

function Invoke-Native([string]$File, [string[]]$Arguments) {
    & $File @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "Command failed with exit code ${LASTEXITCODE}: $File $($Arguments -join ' ')"
    }
}

if (-not (Test-Path (Join-Path $VcpkgRoot ".git"))) {
    $parent = Split-Path -Parent $VcpkgRoot
    New-Item -ItemType Directory -Force -Path $parent | Out-Null
    Write-Host "[FFmpeg] Cloning pinned vcpkg source into $VcpkgRoot"
    Invoke-Native "git" @("clone", "--filter=blob:none", "https://github.com/microsoft/vcpkg.git", $VcpkgRoot)
}

$head = (& git -C $VcpkgRoot rev-parse HEAD 2>$null).Trim()
if ($head -ne $baseline) {
    Write-Host "[FFmpeg] Checking out pinned vcpkg baseline $baseline"
    Invoke-Native "git" @("-C", $VcpkgRoot, "fetch", "--depth", "1", "origin", $baseline)
    Invoke-Native "git" @("-C", $VcpkgRoot, "checkout", "--detach", $baseline)
}

$bootstrap = Join-Path $VcpkgRoot "bootstrap-vcpkg.bat"
$vcpkgExe = Join-Path $VcpkgRoot "vcpkg.exe"
if (-not (Test-Path $vcpkgExe)) {
    Write-Host "[FFmpeg] Bootstrapping vcpkg"
    Invoke-Native $bootstrap @("-disableMetrics")
}

$header = Join-Path $installRoot "$Triplet\include\libavutil\avutil.h"
$requiredLibraries = @("avcodec.lib", "avdevice.lib", "avfilter.lib", "avformat.lib", "avutil.lib", "swresample.lib", "swscale.lib")
$missingLibrary = $requiredLibraries | Where-Object { -not (Test-Path (Join-Path $installRoot "$Triplet\lib\$_")) } | Select-Object -First 1

if ($Force -or -not (Test-Path $header) -or $missingLibrary) {
    Write-Host "[FFmpeg] Installing static FFmpeg development libraries for $Triplet"
    $previousBuildType = $env:VCPKG_BUILD_TYPE
    try {
        # Cargo links the release libraries for both dev and release builds.
        # Avoid spending another full compile on unused debug FFmpeg archives.
        $env:VCPKG_BUILD_TYPE = "release"
        Invoke-Native $vcpkgExe @(
            "install",
            "--triplet=$Triplet",
            "--x-manifest-root=$projectRoot",
            "--x-install-root=$installRoot",
            "--clean-after-build"
        )
    } finally {
        $env:VCPKG_BUILD_TYPE = $previousBuildType
    }
}

if (-not (Test-Path $header)) {
    throw "FFmpeg headers were not installed. Expected $header"
}
foreach ($library in $requiredLibraries) {
    $libraryPath = Join-Path $installRoot "$Triplet\lib\$library"
    if (-not (Test-Path $libraryPath)) {
        throw "FFmpeg static library was not installed. Expected $libraryPath"
    }
}

$libclangPath = Join-Path $llvmRoot "bin\libclang.dll"
if ($Force -or -not (Test-Path $libclangPath)) {
    if (-not (Test-Path $llvmInstaller)) {
        Write-Host "[FFmpeg] Downloading pinned LLVM $llvmVersion for bindgen/libclang"
        curl.exe -fsSL --retry 3 "$llvmUrl" -o "$llvmInstaller"
    }

    $actualLlvmSha256 = (Get-FileHash -Algorithm SHA256 -Path $llvmInstaller).Hash.ToUpperInvariant()
    if ($actualLlvmSha256 -ne $llvmSha256) {
        Remove-Item -Force $llvmInstaller -ErrorAction SilentlyContinue
        throw "LLVM installer SHA-256 mismatch. Expected $llvmSha256, got $actualLlvmSha256"
    }

    Write-Host "[FFmpeg] Installing LLVM $llvmVersion into $llvmRoot"
    New-Item -ItemType Directory -Force -Path $llvmRoot | Out-Null
    $installerProcess = Start-Process -FilePath $llvmInstaller -ArgumentList "/S", ("/D=" + $llvmRoot) -Wait -PassThru
    if ($installerProcess.ExitCode -ne 0) {
        throw "LLVM installer failed with exit code $($installerProcess.ExitCode)."
    }
}
if (-not (Test-Path $libclangPath)) {
    throw "LLVM installation completed without libclang.dll at $libclangPath"
}

Write-Host "[FFmpeg] Ready: $installRoot\$Triplet"
Write-Host "[FFmpeg] libclang ready: $libclangPath"
Write-Host "[FFmpeg] FFMPEG_DIR is configured by Cargo for this checkout."
