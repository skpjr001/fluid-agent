#!/bin/sh
# Installs Fluid Agent from this folder (the .tar.gz build): the app, a
# FluidAgent command, the launcher entry, its icons and AppStream data.
#
#   ./install.sh                  for you: ~/.local (no root needed)
#   sudo ./install.sh --system    for everyone: /opt and /usr/local
#   ./install.sh --uninstall      removes it again (add --system for that one)
#
# On Debian or Ubuntu, the .deb does the same through the package manager.
set -eu

ID=io.github.skpjr001.fluidagent
HERE=$(cd "$(dirname "$0")" && pwd)
mode=user
action=install

for arg in "$@"; do
  case $arg in
    --system) mode=system ;;
    --uninstall) action=uninstall ;;
    -h | --help)
      sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'
      exit 0
      ;;
    *)
      echo "install.sh: unknown option $arg (see --help)" >&2
      exit 2
      ;;
  esac
done

if [ "$mode" = system ]; then
  APPDIR=/opt/$ID
  BINDIR=/usr/local/bin
  SHARE=/usr/local/share
  if [ "$(id -u)" != 0 ]; then
    echo "install.sh: --system needs root: run it with sudo" >&2
    exit 1
  fi
else
  APPDIR=$HOME/.local/lib/$ID
  BINDIR=$HOME/.local/bin
  SHARE=${XDG_DATA_HOME:-$HOME/.local/share}
fi

ICON_SIZES="16x16 24x24 32x32 48x48 64x64 128x128 256x256 512x512"

refresh() {
  command -v update-desktop-database >/dev/null 2>&1 && update-desktop-database -q "$SHARE/applications" 2>/dev/null || true
  command -v gtk-update-icon-cache >/dev/null 2>&1 && gtk-update-icon-cache -q -t -f "$SHARE/icons/hicolor" 2>/dev/null || true
}

if [ "$action" = uninstall ]; then
  rm -f "$BINDIR/FluidAgent" "$SHARE/applications/$ID.desktop" "$SHARE/metainfo/$ID.metainfo.xml"
  for s in $ICON_SIZES; do rm -f "$SHARE/icons/hicolor/$s/apps/$ID.png"; done
  rm -f "$SHARE/icons/hicolor/scalable/apps/$ID.svg"
  if [ -d "$APPDIR" ] && [ -f "$APPDIR/FluidAgent" ]; then rm -r "$APPDIR"; fi
  refresh
  echo "Fluid Agent removed ($mode). Your agents and settings are kept in its data directory."
  exit 0
fi

# The app: replaced whole, so no file of an older version stays behind.
if [ -d "$APPDIR" ] && [ -f "$APPDIR/FluidAgent" ]; then rm -r "$APPDIR"; fi
mkdir -p "$APPDIR" "$BINDIR" "$SHARE/applications" "$SHARE/metainfo"
cp -R "$HERE/FluidAgent" "$HERE/nsh" "$APPDIR/"
ln -sf "$APPDIR/FluidAgent" "$BINDIR/FluidAgent"

# The launcher entry runs the app by its full path: ~/.local/bin is not on
# every desktop session's PATH.
sed "s|^Exec=FluidAgent|Exec=\"$APPDIR/FluidAgent\"|" "$HERE/$ID.desktop" >"$SHARE/applications/$ID.desktop"
cp "$HERE/$ID.metainfo.xml" "$SHARE/metainfo/"
for s in $ICON_SIZES; do
  mkdir -p "$SHARE/icons/hicolor/$s/apps"
  cp "$HERE/icons/hicolor/$s/apps/$ID.png" "$SHARE/icons/hicolor/$s/apps/"
done
mkdir -p "$SHARE/icons/hicolor/scalable/apps"
cp "$HERE/icons/hicolor/scalable/apps/$ID.svg" "$SHARE/icons/hicolor/scalable/apps/"
refresh

echo "Fluid Agent installed ($mode): open it from your applications menu, or run FluidAgent."
if command -v ldd >/dev/null 2>&1 && ldd "$APPDIR/FluidAgent" 2>/dev/null | grep -q "not found"; then
  echo
  echo "It needs GTK 4 and WebKitGTK 6, which are missing here:"
  ldd "$APPDIR/FluidAgent" | grep "not found" | sed 's/^/  /'
  echo "Debian/Ubuntu: sudo apt install libgtk-4-1 libwebkitgtk-6.0-4"
  echo "Fedora:        sudo dnf install gtk4 webkitgtk6.0"
  echo "Arch:          sudo pacman -S gtk4 webkitgtk-6.0"
fi
case ":$PATH:" in
  *":$BINDIR:"*) ;;
  *) echo "Note: $BINDIR is not on your PATH, so the FluidAgent command needs its full path (the launcher works anyway)." ;;
esac
