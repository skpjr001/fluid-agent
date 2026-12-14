# Fluid Client

A desktop app for running many fluid-agents from one window. Add each agent with its console URL and an admin token. The app then shows:

- a fleet view: which agents are up, which are unreachable, dead deliveries, and config errors
- for each agent, the same sections as its built-in console: Overview, Events, Deliveries, Logs (with live tail and captured requests/responses), Webhooks, Ingest rules, Forward profiles, Proxy & clients, Access, and Status

It is built with [NSH](https://nsh.dev/). The UI is TSX running on a native shell (GTK 4 on Linux, AppKit on macOS, WinUI on Windows), with no browser or webview. It talks to each agent through the same console API the built-in UI uses, so it needs nothing new on the agents.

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
```

| Path | What it holds |
|---|---|
| `App.tsx` | the window; the desktop layout (sidebar and content pane) |
| `src/mobile.tsx` | the phone layout: a native navigation stack (Agents → agent → section), pull to refresh |
| `src/api.ts` | the console API client (Bearer token, timeouts, SSE stream parser) |
| `src/store.ts` | saved agents, health polling (every 15 s), the current view |
| `src/ui.tsx` | shared pieces: badges, buttons, fields, cards, modal (a bottom sheet on phones), toasts |
| `src/screens/` | one file per section, plus the add/edit agent form |

## Package

```sh
nsh package . --target linux     # also: macos, windows
```

This writes `.nsh/out/Fluid Client/`, a runnable folder with a `.desktop` file and AppStream metadata, plus `.nsh/out/Fluid Client.tar.gz`.

## Where tokens are kept

Agents and their tokens are saved in the app's storage file (`storage.json` in its data directory; on Linux that is under `~/.local/share`). They are stored in plain text, readable by your user account. NSH has no keychain API yet. If that matters for you:

- use viewer tokens where you only need to watch
- keep the disk encrypted
- rotate a token on the agent (`admin.json`) if the computer is lost

The app's network access is declared in `nsh.json` (`capabilities.network.hosts: ["*"]`), because agents can live on any host. Narrow the list to your agents' hosts if you want the shell to refuse everything else.
