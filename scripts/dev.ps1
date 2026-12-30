param([ValidateSet("build","run","check","test","all","scale","smoke","release-smoke")][string]$Action="build")
$ErrorActionPreference="Stop"
Push-Location (Join-Path $PSScriptRoot "..")
try {
    if (Test-Path -LiteralPath ".tools/cargo/bin/cargo.exe") {
        $env:RUSTUP_HOME = Join-Path $PWD ".tools/rustup"
        $env:CARGO_HOME = Join-Path $PWD ".tools/cargo"
        $env:Path = "$env:CARGO_HOME/bin;$env:Path"
    }
    if (!(Test-Path -LiteralPath "node_modules/@xterm/xterm/lib/xterm.js") -or !(Test-Path -LiteralPath "node_modules/lucide-static/icons/plus.svg")) {
        npm.cmd ci --ignore-scripts
        if ($LASTEXITCODE) {throw "npm ci failed"}
    }
    switch ($Action) {
        "build" { cargo build --locked --release }
        "run" { cargo run --locked }
        "test" { cargo test --locked --tests }
        "all" { cargo test --locked --tests -- --include-ignored --skip update::tests::release_files --nocapture }
        "scale" { cargo run --locked --no-default-features --example scale }
        "check" {
            foreach ($file in Get-ChildItem ui/*.js -Exclude xterm.js) {
                node --check $file.FullName
                if ($LASTEXITCODE) { throw "Invalid JavaScript in $file" }
            }
            cargo fmt --check
            if ($LASTEXITCODE) { throw "Run cargo fmt" }
            cargo clippy --locked --all-targets -- -D warnings
        }
        "release-smoke" { cargo run --locked --release --features smoke-test -- --smoke-test }
        "smoke" { cargo run --locked -- --smoke-test }
    }
    if ($LASTEXITCODE) { throw "Branchline $Action failed" }
} finally {
    Pop-Location
}
