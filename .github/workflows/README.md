<div align="center">

<img src="./logo-nobg.png" alt="Tor-Plus Logo" width="84" />

# Tor-Plus

**Anonymous, zero-cookie desktop browser with built-in Tor, Proxy, and WireGuard VPN routing.**

![Electron](https://img.shields.io/badge/Electron-191970?style=for-the-badge&logo=Electron&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black)
![Node.js](https://img.shields.io/badge/Node.js-5FA04E?style=for-the-badge&logo=nodedotjs&logoColor=white)
![Tor](https://img.shields.io/badge/Tor-7D4698?style=for-the-badge&logo=torproject&logoColor=white)
![WireGuard](https://img.shields.io/badge/WireGuard-88171A?style=for-the-badge&logo=wireguard&logoColor=white)
![GitHub Actions](https://img.shields.io/badge/GitHub%20Actions-2088FF?style=for-the-badge&logo=githubactions&logoColor=white)

</div>

---

## Overview

**Tor-Plus** is a lightweight, privacy-first desktop browser built on **Electron** with a **Brave-inspired dark UI**. Every session runs strictly in RAM with cookies stripped at both the network and JavaScript layers, leaving zero trace on disk.

- **Built-in Tor Engine (`torManager.js`)** — Bundled Tor daemon (`SOCKS5h` on `127.0.0.1:19050`) with a hard DNS kill-switch, native `.onion` resolution, and one-click circuit rotation (`SIGNAL NEWNYM`).
- **Userspace WireGuard VPN (`vpnManager.js`)** — Powered by `wireproxy` without requiring administrator privileges. Supports standard `.conf` files from Mullvad, Proton, IVPN, or self-hosted servers, including **Multi-Hop (VPN → Tor)**.
- **Zero-Cookie & RAM-Only Sessions** — Strips `Cookie` and `Set-Cookie` HTTP headers, neutralizes `document.cookie` / `cookieStore`, and tracks blocked cookies live in the toolbar shield.
- **Anti-Fingerprinting (`privacyPreload.js`)** — Enforces UTC timezone, `en-US` locale, standardized User-Agent, masked hardware concurrency/memory, WebGL vendor spoofing, and session-scoped Canvas noise.
- **One-Click Burn Identity** — Instantly closes all tabs, wipes RAM storage/cache, resets the cookie counter, and builds a fresh Tor circuit.

## Routing Modes

| Mode | Protocol | `.onion` Support | Best For |
| :--- | :--- | :--- | :--- |
| **Tor** | Built-in `SOCKS5h` (3-hop) | Yes | Default anonymous browsing & darknet access |
| **Proxy** | `SOCKS5` / `HTTP` / `HTTPS` | No | Custom local or remote proxies with optional auth |
| **VPN** | WireGuard (userspace) | No | Fast encrypted browsing via any `.conf` provider |
| **VPN → Tor** | WireGuard + Tor Multi-Hop | Yes | Hiding Tor usage from ISP while keeping `.onion` access |

---

## Quick Start

### Option A: Download Prebuilt Binary (Windows x64)

1. Go to the [Releases](https://github.com/fszyszkv/tor-plus/releases) page.
2. Download either:
   - **`Tor-Plus Setup x.x.x.exe`** — standard Windows installer with desktop shortcut.
   - **`Tor-Plus x.x.x.exe`** — standalone portable executable (no installation required).
3. Launch **Tor-Plus** and wait for the 3-node Tor circuit bootstrap to reach `100%`.

### Option B: Run or Build from Source

Requires [Node.js 20+](https://nodejs.org/) and `tor.exe` / `wireproxy.exe` placed inside `bin/`.

```bash
git clone https://github.com/fszyszkv/tor-plus.git
cd tor-plus
npm install
npm start
```

To package Windows installers (`.exe` Setup + Portable) locally into `dist/`:

```bash
npm run dist
```

---

## Keyboard Shortcuts

| Shortcut | Action |
| :--- | :--- |
| `Ctrl + T` | Open new tab |
| `Ctrl + W` | Close active tab |
| `Ctrl + L` | Focus address bar |
| `Ctrl + R` / `F5` | Reload active page |
| `Ctrl + Shift + U` | Burn session & request new Tor identity |
| `F12` | Toggle DevTools |

---

## License

MIT License
