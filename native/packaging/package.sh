#!/bin/sh
# Builds the release packages with complete platform metadata.
#
#   packaging/package.sh OUT_DIR [linux] [android] [--same-build]
#
# Every run first raises nsh.json's "build" by one, so each release gets a
# new build number on every platform (Android's version code, the .deb's
# revision, iOS and macOS's CFBundleVersion, the app's Settings); the
# platforms built in one run share it. --same-build keeps the number, to
# rebuild a release.
#
# nsh 0.9.0 writes a minimal launcher entry, one icon size and placeholder
# AppStream text, and takes no settings for them. This puts the full ones
# from packaging/linux/ into what it builds:
#
# - linux/Fluid Agent/ and Fluid Agent.tar.gz: the launcher entry, the
#   AppStream metainfo, icons in every size and install.sh (the folder
#   installs itself under ~/.local, or system-wide with --system).
# - linux/fluid-agent_<version>-<build>_amd64.deb: the same entry, metainfo
#   and icons, and a control file with a homepage and a real description;
#   the build number is its Debian revision, so a new build upgrades.
# - android/Fluid Agent.apk: as nsh builds it (label, icon, light and dark
#   launch screen and version all come from nsh.json).
#
# Each folder gets a SHA256SUMS. Run it from anywhere; it builds the app in
# the directory above this script.
set -eu

[ $# -ge 1 ] || { sed -n '2,10p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
OUT=$(mkdir -p "$1" && cd "$1" && pwd)
shift
BUMP=yes
TARGETS=
for arg in "$@"; do
  case $arg in
    --same-build) BUMP=no ;;
    *) TARGETS="$TARGETS $arg" ;;
  esac
done
TARGETS=${TARGETS:-linux android}
NSH=${NSH:-nsh}
APP=$(cd "$(dirname "$0")/.." && pwd)
L=$APP/packaging/linux
ID=io.github.skpjr001.fluidagent
NAME="Fluid Agent"
if [ "$BUMP" = yes ]; then
  old=$(sed -n 's/^ *"build": *\([0-9]*\).*/\1/p' "$APP/nsh.json" | head -1)
  sed -i "s/^\( *\"build\": *\)$old,/\1$((old + 1)),/" "$APP/nsh.json"
  echo "build $old → $((old + 1))"
fi
VERSION=$(sed -n 's/^ *"version": *"\([^"]*\)".*/\1/p' "$APP/nsh.json" | head -1)
BUILD=$(sed -n 's/^ *"build": *\([0-9]*\).*/\1/p' "$APP/nsh.json" | head -1)
# nsh names the package by the version alone; the build number goes in as
# the Debian revision, so a newer build installs as an upgrade.
NSH_DEB=fluid-agent_${VERSION}_amd64.deb
DEB=fluid-agent_${VERSION}-${BUILD}_amd64.deb

linux() {
  dir=$OUT/linux
  mkdir -p "$dir"
  rm -rf "$dir/$NAME"
  rm -f "$dir/$NAME.tar.gz" "$dir/$NSH_DEB" "$dir/$DEB" "$dir/SHA256SUMS"
  (cd "$APP" && "$NSH" package --target linux --format deb --build "$BUILD" -o "$dir" .)

  # the folder and the tarball
  f=$dir/$NAME
  cp "$L/$ID.desktop" "$L/$ID.metainfo.xml" "$f/"
  cp "$L/icons/hicolor/256x256/apps/$ID.png" "$f/$ID.png"
  cp -R "$L/icons" "$f/icons"
  cp "$L/install.sh" "$f/install.sh"
  chmod 755 "$f/install.sh"
  (cd "$dir" && tar czf "$NAME.tar.gz" --owner=0 --group=0 "$NAME")

  # the Debian package
  work=$(mktemp -d)
  dpkg-deb -R "$dir/$NSH_DEB" "$work/root"
  rm "$dir/$NSH_DEB"
  cp "$L/$ID.desktop" "$work/root/usr/share/applications/"
  cp "$L/$ID.metainfo.xml" "$work/root/usr/share/metainfo/"
  cp -R "$L/icons/hicolor/." "$work/root/usr/share/icons/hicolor/"
  c=$work/root/DEBIAN/control
  grep -vE '^(Version|Maintainer|Section|Description|Installed-Size|Homepage):' "$c" >"$work/control"
  {
    cat "$work/control"
    echo "Version: $VERSION-$BUILD"
    echo "Maintainer: skpjr001 (https://github.com/skpjr001/fluid-agent)"
    echo "Homepage: https://github.com/skpjr001/fluid-agent"
    echo "Section: net"
    echo "Installed-Size: $(du -sk --exclude=DEBIAN "$work/root" | cut -f1)"
    cat "$L/deb-description"
  } >"$c"
  chmod -R u+rwX,go+rX,go-w "$work/root"
  dpkg-deb --root-owner-group -Zxz -b "$work/root" "$dir/$DEB" >/dev/null
  rm -rf "$work"

  (cd "$dir" && sha256sum "$NAME.tar.gz" "$DEB" >SHA256SUMS)
  echo "✓ linux: $dir"
}

android() {
  dir=$OUT/android
  mkdir -p "$dir"
  rm -f "$dir/$NAME.apk" "$dir/SHA256SUMS"
  (cd "$APP" && "$NSH" package --target android --build "$BUILD" -o "$dir" .)
  (cd "$dir" && sha256sum "$NAME.apk" >SHA256SUMS)
  echo "✓ android: $dir"
}

for t in $TARGETS; do
  case $t in
    linux) linux ;;
    android) android ;;
    *)
      echo "package.sh: $t: build it with nsh package --target $t on that platform (see packaging/README.md)" >&2
      exit 2
      ;;
  esac
done
