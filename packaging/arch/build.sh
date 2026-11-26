#!/usr/bin/env bash
# Builds the pacman package of ThiefSwitch into dist/ at the repository root.
# Extra arguments go to makepkg, e.g. ./build.sh --install
set -euo pipefail

here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
root=$(cd "$here/../.." && pwd)
dist="$root/dist"

# The package version follows version-name in metadata.json.
pkgver=$(grep -oP '"version-name":\s*"\K[^"]+' "$root/metadata.json")
if ! grep -qx "pkgver=$pkgver" "$here/PKGBUILD"; then
    echo "PKGBUILD pkgver does not match metadata.json version-name ($pkgver)" >&2
    exit 1
fi

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

files=(
    LICENSE metadata.json extension.js prefs.js stylesheet.css
    cardStyle.js colorThief.js colorUtils.js iconExtractor.js switcher.js
    schemas/org.gnome.shell.extensions.thiefswitch.gschema.xml
    po/hu.po
)

# Fixed order, owner and timestamps: the checksum only changes with the content.
tarball="$work/thiefswitch-$pkgver.tar.gz"
tar -C "$root" --sort=name --mtime=@0 --owner=0 --group=0 --numeric-owner \
    --transform "s,^,thiefswitch-$pkgver/," -cf - "${files[@]}" | gzip -n > "$tarball"

sum=$(sha256sum "$tarball" | cut -d' ' -f1)
sed -i "s/^sha256sums=.*/sha256sums=('$sum')/" "$here/PKGBUILD"

mkdir -p "$dist"
cd "$here"
SRCDEST="$work" BUILDDIR="$work" PKGDEST="$dist" makepkg --force --cleanbuild "$@"
