# Branchline Windows release guide

The app reads the latest stable release from the public Dineth2006/branchline GitHub API. Checks use no GitHub credentials. Only a newer stable semantic version triggers the download of the signed manifest. Installation requires user approval. The app checks again, verifies the release version and Ed25519 signature, checks the installer SHA-256, then starts setup with the current process ID. Setup waits for the old process to exit before replacing files.

## Signing identity

The public verification key is in [update.pub](../installer/update.pub). The private key is stored outside Git in `%LOCALAPPDATA%\BranchlineRelease\update-key.dpapi` and encrypted using Windows DPAPI for the signing user. Protect that user profile and its recovery material. A copy of the encrypted file alone may be unusable on a new computer. Never upload it. Losing this identity means existing installations cannot verify new releases without a manual migration.

The initialization command in [sign-update.cjs](../scripts/sign-update.cjs) is only for creating a new trust root. Keep the existing public key for subsequent versions. The detached signature authenticates the installer through the in-app updater. It does not provide a Windows publisher certificate.

## Publishing

1. Update the package version in [Cargo.toml](../Cargo.toml), refresh Cargo.lock and edit [release notes](../installer/release-notes.txt). Use a stable version such as 0.1.2.
2. Run `./scripts/dev.ps1 check`, `./scripts/dev.ps1 test`, `node tests/screens.cjs` and `./scripts/dev.ps1 release-smoke`. The optional `./scripts/dev.ps1 all` also reads the live public feed, audits Git help and recycles a disposable test repository.
3. On the signing account, run `./scripts/installer.ps1 -Sign`. This rebuilds the production executable, compiles setup with the Windows .NET Framework compiler, exercises install, replacement and removal in an isolated fixture, then signs and verifies the exact package. Rebuilding setup changes its checksum. Never mix files from different builds.
4. Create a draft GitHub release tagged `v<version>` at the tested commit. Upload only the matching files from dist, replacing <version> with the package version.
   - `Branchline-<version>-x64-Setup.exe`
   - `Branchline-<version>-x64-Setup.exe.sha256`
   - `branchline-update.json`
5. Check the uploaded hashes, publish as the latest stable release and test **Check for updates** from the previous installed build. Verify app restart, the displayed version, shortcuts and a saved draft. The original portable v0.1.0 requires a manual install.

The installer fixture uses a separate test directory and registry entry. [Setup.cs](../installer/Setup.cs) handles file replacement, registration and shortcut ownership. [Wizard.cs](../installer/Wizard.cs) renders the screens and tests navigation, folder validation, cancellation, retry, shortcut selection, upgrades and removal. The normal uninstall flow removes application files and managed shortcuts and preserves workspace data.

Run `./scripts/installer.ps1 -TestOnly` after building the Windows executable to exercise the wizard without signing. The fixture captures all five screens under `target/setup/setup-*.png`. The interrupted screen uses a simulated access error. A separate occupied-folder test checks that retry succeeds after the conflict is cleared.
