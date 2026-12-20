# Fluid Agent app

<img src="assets/logo.svg" width="72" alt="Fluid Agent logo">

A desktop and mobile app for running many fluid-agents from one place. Add each agent with its console URL and an admin token. The app then shows:

- a fleet view: which agents are up, which are unreachable, dead deliveries, and config errors
- for each agent, the same sections as its built-in console: Overview, Events, Deliveries (list and board), Logs (list and summary, with captured requests/responses), Webhooks, Ingest rules, Forward profiles (each with a Form and a JSON editor), Proxy & clients, Access, Status, and Configuration (JSON): the agent's whole configuration, read-only with secrets masked. Every editor has **Validate**, which asks the agent to check the change without saving it. All live while **Live** is on

It is built with [NSH](https://nsh.dev/). The UI is TSX running on a native shell (GTK 4 on Linux, AppKit on macOS, WinUI on Windows, and the native views of Android and iOS), with no browser or webview. On a phone it is laid out as a mobile app: a bottom bar with **Agents**, **Activity** (what needs attention and the last day's warnings and errors across every agent) and **Settings** (appearance, your agents, about), each tab a page stack with the system header and back gesture, plus bottom sheets and pull to refresh. It talks to each agent through the same console API the built-in UI uses, so it needs nothing new on the agents.

## What each agent needs

- **A reachable console listener.** That is `admin_addr`, plus `admin_base_path` if the console sits behind a reverse proxy. Enter it as the agent's URL, e.g. `http://10.0.4.12:9000` or `https://ops.example.com/fluid-admin`.
- **This computer's address in the console allowlist.** That list is `admin` in `access.json`. By default only loopback and private networks are allowed, and the list is file-only by design.
- **An admin token from that agent's `admin.json`.**
  - An editor token can change configuration.
  - A viewer token can only read. The app hides edit actions for it, and the agent masks credentials in captured payloads.

## Run it

```sh
curl -fsSL https://nsh.dev/install.sh | sh   # installs the nsh CLI
cd native
nsh run .                                    # opens the app; edits reload live
```

## Develop

```sh
nsh check     # TypeScript type check
nsh test      # headless UI tests (desktop and phone), network and storage stubbed
e2e/run.sh    # end to end: the app against a real agent in Podman (below)
```

### End-to-end tests

`e2e/run.sh` builds the agent's image from the repository's Dockerfile with Podman, runs it with its console on a free loopback port and a generated editor token, reads the viewer token the agent wrote, and runs `e2e/agent.test.tsx` against it over the real network: adding the agent, a refused token, an unreachable agent, the menu's shortcuts, creating a proxy client and reading it back, a viewer's read-only console, the phone layout, and an email integration created in the app sending a real test email. For that one it runs [Mailpit](https://mailpit.axllent.org) beside the agent on a private Podman network. After the tests it reads Mailpit's inbox: From, To and Cc are checked, the Bcc copy must arrive, and Bcc must not appear in the agent's headers. It removes the containers and the network afterwards (`KEEP=1` leaves them running). Without an agent (a plain `nsh test`) those tests are skipped.

```sh
e2e/run.sh                     # headless, every platform the app runs on
TARGET=macos e2e/run.sh        # the real native app (AppKit), off screen, with screenshots in e2e/.shots
DNS=1.1.1.1 e2e/run.sh         # when Podman's VM cannot resolve names for the image build
```

## On each platform

| | macOS | Windows | Linux | iOS | Android |
|---|---|---|---|---|---|
| Window | hidden title bar, traffic lights in the sidebar's glass, sidebar vibrancy behind it, reopens where you left it | the same, caption buttons clear of the top bar, Mica | the same, GTK's buttons clear of the top bar | | |
| Menus | menu bar (File, Edit, View, Agents, Window, Help) and the Dock's menu | the same shortcuts | the same shortcuts | | |
| Tray | menu bar item with the count of agents needing attention; closing the window keeps the app there | notification-area icon; closing keeps the app there | StatusNotifierItem; closing quits | | |
| Badge | Dock icon | taskbar | | home screen (once notifications are allowed) | |
| Notifications | agent down, back, new dead deliveries, a newly failing health check; a press opens the agent | ✓ | ✓ | ✓ while the app runs | ✓ while the app runs |
| Login item | Settings › Startup | ✓ | ✓ | | |
| Tab bar | | | | UITabBar (Liquid Glass on iOS 26) | Material 3 navigation bar |

Shortcuts: ⌘, Settings · ⌘N add an agent · ⌘R check all now · ⌘0 all agents · ⌘1–⌘9 the open agent's sections · ⌥⌘1–⌥⌘9 the agents in the sidebar's order · ⌘] / ⌘[ next and previous agent · ⌘E edit the agent · ⌘L live updates · ⌥⌘S the sidebar (Ctrl in place of ⌘ on Windows and Linux).

| Path | What it holds |
|---|---|
| `App.tsx` | the window; the desktop layout (sidebar and content pane) |
| `src/mobile.tsx` | the phone layout: the bottom bar and its tabs (Agents → agent → section, Activity, Settings), headers, pull to refresh |
| `src/api.ts` | the console API client (Bearer token, timeouts, SSE stream parser) |
| `src/constants.ts` | **every text the app shows and every value it is tuned by** (poll interval, limits, timeouts, storage keys, resource templates), in one place: screens never hard-code them |
| `src/store.ts` | saved agents, health polling, the current view |
| `src/platform.ts` | the app in its platform: application and Dock menus, tray, badge, notifications on health changes, launching at login, the window closing to the tray |
| `src/actions.ts` | the menu an agent offers wherever it is listed |
| `assets/` | the logo (`logo.svg`), the app icon (`icon.png`, 1024×1024) and launch image (`splash.png`) rendered from it, and the bottom bar's icons |
| `src/ui.tsx` | shared pieces: badges, buttons, fields, cards, modal (a bottom sheet on phones), toasts, copy / share / open helpers and the action menu |
| `src/screens/` | one file per section, plus the add/edit agent form |
| `packaging/` | release packaging: Linux launcher entry, AppStream data, icons, tarball installer, and the script that builds every package |

## Package

```sh
nsh package . --target linux     # also: macos, windows
```

Android, iOS and macOS builds link [nsh-extra](https://crates.io/crates/nsh-extra)'s share sheet, which is Rust: they need the [Rust toolchain](https://rustup.rs) and its target for the device (`rustup target add aarch64-linux-android armv7-linux-androideabi` for Android, with the Android NDK). Linux and Windows builds don't link it (`"targets"` in `nsh.json`), so they need neither.

For release builds use `packaging/package.sh OUT_DIR linux android`: it adds the full launcher entry, AppStream data, icons in every size and an installer to the Linux packages (see [packaging/README.md](packaging/README.md)).

On its own, `nsh package` writes `.nsh/out/Fluid Agent/`, a runnable folder with a `.desktop` file and AppStream metadata, plus `.nsh/out/Fluid Agent.tar.gz`. Add `--format deb` for a Debian package, `--format appimage` for an AppImage, or use `--target android` for an APK.

## Lists: filters, sort, pages, CSV

Every list uses the agent's list API (see [Tables](../README.md#tables-column-filters-multi-column-sort-paging-csv)), the same one the built-in console uses, so the two show the same rows:

- **Filter & sort** sets a filter for any column (text, numbers like `5xx` or `>=400`, a time range, or one of the column's values) and a sort by one or more columns. Active filters show as chips; tap a chip's ✕ to drop it.
- **Pages** of 10 to 200 rows, with first, previous, next, last and go-to-page.
- **Export CSV** saves every matching row, in this device's time zone: on desktops to `~/Downloads/fluid-<list>-<date>-<time>.csv`, on phones through the share sheet.
- The overview's numbers and a resource's **View activity** open the list they count, already filtered. In the Logs summary, tap a group to list its entries.

## Copy, share, open

- **Copy buttons** sit on everything worth pasting elsewhere: request and response headers and bodies, event bodies, JSON, a new client's token, and URLs, addresses and paths in detail rows.
- **Hold a row** (phones) or **right-click it** (desktops) for its menu: agents, log entries, events, deliveries, webhooks / ingest rules / profiles, proxy clients, routes and config errors. Every detail value has one too.
- **Log entries** copy as JSON, as a **cURL command** that replays the captured request, or by their parts (message, URL, client, trace ID).
- **A new proxy client** copies as its token, as the **proxy URL** (`http://name:token@agent:8080`, for `HTTP_PROXY`) or as the **`X-Agent-Key` header**.
- **Share…** opens the system's share sheet on Android, iOS and macOS: an agent, a log entry, an event, a delivery, a resource's JSON or an agent's status as text. It's hidden where there is no share sheet (Linux, Windows).
- **Open in browser** opens an agent's web console.

`copy.test.tsx` checks the copies, the menus and the cURL command.

## Light and dark

The app follows the system's appearance on every platform (`"appearance": "system"` in `nsh.json`), switching live when the system does. **Settings → Appearance** (the Settings tab on phones, Settings at the foot of the sidebar on desktops) can pin it to Light or Dark instead; the choice is remembered.

- **Colours:** both palettes come from the design system (below), the same one the built-in console uses.
- **System parts:** NSH hands the appearance to the parts the platform draws: window title bars, the status bar, native headers, alerts, inputs and the keyboard.
- **Launch screen (Android and iOS):** white in light mode and the console's dark grey in dark mode, so opening the app at night doesn't flash white. It uses `assets/splash.png`, sized so Android 12+'s round crop keeps the whole mark.

`appearance.test.tsx` checks both palettes on Android, iOS, macOS, Windows, Linux and the web.

## Design system

One design for every platform: **Liquid Glass** surfaces in **Atlassian's colours and meanings**.

- **Liquid Glass:** the sidebar, top bar, tab bar, cards, buttons and segmented controls are glass (nsh's `glassEffect`). iOS 26 and macOS 26 draw Apple's own Liquid Glass and Android 13+ a matching glass; Linux, Windows and older systems draw a backdrop blur over a translucent fill. Controls are capsules, and corners nest: cards inside panels, fields and tiles inside cards.
- **Atlassian:** blue `#0C66E4` for primary actions and selection; lozenges (uppercase status labels) for success, removed, in progress, new, moved and default; bold status colours for the health icons; and ADS's text, subtle and subtlest greys.

**One source of truth:** [`design/tokens.json`](../design/tokens.json) is the only place design values are written: colours (light and dark), radii, each component's shape, each surface's glass material, shadows and fonts. `go test ./design -update` writes them into:

| Output | Used by |
|---|---|
| `nsh.json` `theme` | the app's colour tokens on every platform |
| `src/design.gen.ts` | the app's radii, shapes, materials and shadows (through `src/design.ts`) |
| `ui/app.css` design block | the console's CSS variables |

`go test ./design` (part of CI) fails when any output differs from `tokens.json`, or when a colour is written anywhere else in the app's source or the console's CSS. To change the design, edit `tokens.json` and run `go test ./design -update`. The app's tests read their expected colours from `tokens.json` too.

## Where tokens are kept

Agents and their tokens are saved in the app's storage file (`storage.json` in its data directory; on Linux that is under `~/.local/share`). They are stored in plain text, readable by your user account. NSH has no keychain API yet. If that matters for you:

- use viewer tokens where you only need to watch
- keep the disk encrypted
- rotate a token on the agent (`admin.json`) if the computer is lost

The app's network access is declared in `nsh.json` (`capabilities.network.hosts: ["*"]`), because agents can live on any host. Narrow the list to your agents' hosts if you want the shell to refuse everything else.
