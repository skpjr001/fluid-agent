# Packaging

```sh
packaging/package.sh ~/fluid-agent-releases/fluid-agent-app-0.1.0 linux android
```

`nsh package` builds the app. This script then adds what nsh 0.9.0 leaves out, because nsh has no settings for it: a complete launcher entry, AppStream text, icons in every size, an installer for the tarball and real Debian control fields. Each output folder gets a `SHA256SUMS`.

| File | What it is |
|---|---|
| `linux/io.github.skpjr001.fluidagent.desktop` | the launcher entry: name, description, categories (Network, Monitor), search keywords, the window class that ties the window to its icon |
| `linux/io.github.skpjr001.fluidagent.metainfo.xml` | AppStream data for software centres (GNOME Software, Discover): summary, description, homepage, licence, releases |
| `linux/icons/hicolor/` | the icon at 16–512 px and as SVG, rendered from `assets/icon.png` and `assets/logo.svg` |
| `linux/install.sh` | goes in the tarball: installs the app for you under `~/.local` (or for everyone with `sudo ./install.sh --system`), with the launcher entry and icons; `--uninstall` removes it |
| `linux/deb-description` | the `.deb`'s description |

Both files validate:

```sh
desktop-file-validate linux/io.github.skpjr001.fluidagent.desktop
appstreamcli validate --no-net linux/io.github.skpjr001.fluidagent.metainfo.xml
```

## What each platform gets

- **Debian / Ubuntu:** `fluid-agent_<version>-<build>_amd64.deb` (the build number rises with every `package.sh` run), installed with `sudo apt install ./fluid-agent_…deb`. It pulls in GTK 4 and WebKitGTK 6, and puts the app in the applications menu with its icon. The build number is the Debian revision, so a newer build installs as an upgrade.
- **Other Linux:** `Fluid Agent.tar.gz`. Unpack it and run `./install.sh`.
- **Android:** `Fluid Agent.apk`. Its label, icon, version code, and light and dark launch screen come from `nsh.json`. App-data backup is off (`allowBackup: false`), so the agents' tokens can't be pulled off the phone through a backup. It's signed with the debug key; pass `--keystore` to `nsh package` for a store release.
- **macOS, iOS, Windows:** build these on their own platform with `nsh package --target macos|ios|windows`. `nsh.json` gives macOS and iOS their App Store category and copyright line. Windows MSIX identity (`windows.publisher`) must match the signing certificate, so it's set when one exists.

Change the name, the description or the version in `nsh.json` and in these files together.
