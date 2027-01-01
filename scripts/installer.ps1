param([switch]$Sign,[switch]$TestOnly)
$ErrorActionPreference = 'Stop'
Push-Location (Join-Path $PSScriptRoot '..')
try {
    if (!$TestOnly) { & ./scripts/dev.ps1 build }
    $version = [regex]::Match((Get-Content Cargo.toml -Raw),'(?m)^version = "(\d+\.\d+\.\d+)"').Groups[1].Value
    if (!$version) { throw 'Invalid version' }
    $csc = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
    $stage = Join-Path $PWD "target\setup"
    New-Item -ItemType Directory -Force -Path $stage,dist | Out-Null
    $setup = "dist\Branchline-$version-x64-Setup.exe"
    "[assembly:System.Reflection.AssemblyVersion(""$version.0"")]" | Set-Content "$stage\Version.cs" -Encoding ASCII
    $common = @('/nologo','/optimize+','/platform:x64','/codepage:65001','/win32manifest:installer\Setup.manifest','/win32icon:icons\icon.ico','/r:System.Drawing.dll','/r:System.Windows.Forms.dll','/r:Microsoft.CSharp.dll','installer\Setup.cs','installer\Wizard.cs',"$stage\Version.cs")
    & $csc /target:winexe /define:UNINSTALL "/out:$stage\Uninstall.exe" @common
    if ($LASTEXITCODE) { throw 'Uninstaller compilation failed' }
    $payload = @('/resource:target\release\branchline.exe,Branchline.exe',"/resource:$stage\Uninstall.exe,Uninstall.exe",'/resource:ui\xterm.LICENSE,xterm.LICENSE')
    foreach ($font in 'inter','mono','lucide') { $payload += "/resource:ui\assets\$font.LICENSE,$font.LICENSE" }
    & $csc @payload /target:exe /define:SANDBOX "/out:$stage\TestSetup.exe" @common
    if ($LASTEXITCODE) { throw 'Setup test compilation failed' }
    & "$stage\TestSetup.exe" --test
    if ($LASTEXITCODE) { throw "Setup test failed ($LASTEXITCODE)" }
    if ($TestOnly) { return }
    & $csc @payload /target:winexe "/out:$setup" @common
    if ($LASTEXITCODE) { throw 'Setup compilation failed' }
    if ($Sign) {
        node scripts/sign-update.cjs
        if ($LASTEXITCODE) { throw 'Update signing failed' }
        if (Test-Path .tools/cargo/bin/cargo.exe) {
            $env:RUSTUP_HOME="$PWD/.tools/rustup"
            $env:CARGO_HOME="$PWD/.tools/cargo"
            $env:Path="$env:CARGO_HOME/bin;$env:Path"
        }
        cargo test --locked --bin branchline update::tests::release_files -- --ignored
        if ($LASTEXITCODE) { throw 'Signed update verification failed' }
    }
    Get-FileHash $setup
} finally { Pop-Location }
