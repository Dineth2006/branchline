# Linux packages and macOS CLI preview

The Linux desktop and CLI install independently. Both need Git. Only the desktop needs GTK 3 and WebKitGTK 4.1. Linux credentials use Secret Service over the session bus. On a headless machine you can use local Git without signing in. The GitHub integration accepts a process-level `GH_TOKEN` when no credential service is available.

## Linux installation

Use the package matching your architecture. The examples use the x86-64 preview. Run the commands in your downloads folder. Install either package or both.

```sh
# Debian or Ubuntu
sudo apt install ./branchline-0.1.4-linux-x86_64.deb
sudo apt install ./branchline-cli-0.1.4-linux-x86_64.deb

# Fedora
sudo dnf install ./branchline-0.1.4-linux-x86_64.rpm
sudo dnf install ./branchline-cli-0.1.4-linux-x86_64.rpm
```

Launch **Branchline** from the applications menu, or run `branchline-cli -C /path/to/repository` in a terminal. Press **?** for keyboard controls. Reinstall newer local packages to upgrade. These builds do not configure an update repository or use the Windows installer.

Other glibc distributions can extract the matching tarball and run `./usr/bin/branchline-cli` or `./usr/bin/branchline` from the extraction directory. The archives use system libraries. Check dependencies with `ldd`. The Debian 12 builds use glibc 2.36, OpenSSL 3 and D-Bus. The desktop also needs GTK 3, WebKitGTK 4.1 and xdg-utils. Alpine/musl is untested.

Each Linux checksum file covers all three formats of one product. With all three adjacent, run `sha256sum -c branchline-cli-0.1.4-linux-x86_64.sha256` for the CLI. Checksums detect corruption. These preview packages are unsigned.

## Building

Use stable Rust. For Linux packaging on Debian 12 install Git, build-essential, pkg-config, libssl-dev, libdbus-1-dev, libgtk-3-dev, libwebkit2gtk-4.1-dev, rpm, dpkg-dev, Node.js and npm. Run from the project root.

```sh
npm ci --ignore-scripts --omit=dev
bash scripts/package-unix.sh
```

For a terminal-only build without desktop dependencies on Linux or macOS, run `cargo build --release --locked --no-default-features --features cli --bin branchline-cli`. Linux still needs the OpenSSL and D-Bus development libraries.

On macOS install Xcode Command Line Tools and Rust. Run `bash scripts/package-unix.sh` on the target Mac to create a native CLI tarball and SHA-256 file in `dist`. The macOS CLI uses Keychain. Apple Silicon and Intel targets passed cross-target Cargo checks. Native linking and terminal execution require macOS runners.

## Verification

The Unix workflow runs on pull requests to main or by manual dispatch. It builds Debian packages and RPMs, runs the Linux WebKitGTK smoke test, and separately tests and packages the CLI on Intel and Apple Silicon Macs. Artifacts stay attached to the workflow run. No release is published.

Debian 12 checks covered the backend and CLI suite, desktop smoke test under Xvfb, DEB installation, desktop entry validation, launching the installed app, CLI history and archive extraction. Fedora installed both RPMs and ran the CLI version command. Ubuntu 24.04 resolved both packages in an APT install simulation. Linux ARM builds, desktop keyring integration, live GitHub writes and macOS runtime tests remain unverified locally.
