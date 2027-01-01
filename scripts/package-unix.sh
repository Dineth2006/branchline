#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
version=$(awk -F'"' '/^version = / {print $2;exit}' Cargo.toml)
arch=$(uname -m)
os=$(uname -s)
mkdir -p dist
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
case "$os" in
 Darwin)
    cargo build --locked --release --no-default-features --features cli --bin branchline-cli
    artifact="branchline-cli-$version-macos-$arch.tar.gz"
    tar -czf "dist/$artifact" -C target/release branchline-cli
    (cd dist && shasum -a 256 "$artifact" > "$artifact.sha256")
    exit ;;
 Linux) ;;
 *) echo "Run on Linux or macOS" >&2; exit 1 ;;
esac

case "$arch" in
 x86_64) debarch=amd64 ;;
 aarch64) debarch=arm64 ;;
 *) echo "Unsupported CPU: $arch" >&2; exit 1 ;;
esac
cargo build --locked --release --features cli --bins
for name in branchline-cli branchline; do
    root="$work/$name"
    install -Dm755 "target/release/$name" "$root/usr/bin/$name"
    deps="git, libc6 (>= 2.36), libgcc-s1, libssl3, libdbus-1-3"
    files="/usr/bin/$name"
    if [[ $name == branchline ]]; then
        deps+=", libgtk-3-0, libwebkit2gtk-4.1-0, xdg-utils"
        install -Dm644 packaging/dev.branchline.desktop "$root/usr/share/applications/dev.branchline.desktop"
        install -Dm644 icons/icon.png "$root/usr/share/icons/hicolor/32x32/apps/dev.branchline.desktop.png"
        install -d "$root/usr/share/doc/branchline"
        install -m644 ui/xterm.LICENSE ui/assets/*.LICENSE "$root/usr/share/doc/branchline/"
        files+=$'\n/usr/share/applications/dev.branchline.desktop\n/usr/share/icons/hicolor/32x32/apps/dev.branchline.desktop.png\n/usr/share/doc/branchline'
    fi
    base="$name-$version-linux-$arch"
    tar -czf "dist/$base.tar.gz" -C "$root" usr
    mkdir -p "$root/DEBIAN"
    cat > "$root/DEBIAN/control" <<EOF
Package: $name
Version: $version
Architecture: $debarch
Maintainer: Branchline <Dineth2006@users.noreply.github.com>
Depends: $deps
Description: Explore Git history and plan branches with $name
EOF
    dpkg-deb --root-owner-group --build "$root" "dist/$base.deb"
    cat > "$work/$name.spec" <<EOF
Name: $name
Version: $version
Release: 1
Summary: Explore Git history and plan branches
License: LicenseRef-Branchline
Requires: git
%description
Git history, comparisons and branch planning.
%install
mkdir -p %{buildroot}
cp -a "$root/usr" %{buildroot}/
%files
$files
EOF
    rpmbuild -bb --define "_topdir $work/rpm" --define "_rpmdir $PWD/dist" \
        --define "_rpmfilename $base.rpm" "$work/$name.spec"
    (cd dist && sha256sum "$base".{tar.gz,deb,rpm} > "$base.sha256")
done
