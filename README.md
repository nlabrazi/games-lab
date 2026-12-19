<a id="readme-top"></a>

# 🕹️ Games Lab V2 — BYOR Retro Gaming Hub

**Games Lab** is a mobile-first **BYOR (*Bring Your Own ROM / Archive*)** retro gaming hub built with **Nuxt 4**, **Vue 3**, **TypeScript**, and **Tailwind CSS**. Load your own ROMs or MS-DOS archives on PC or smartphone, play directly in the browser with adaptive touch or Bluetooth controls, and optionally sync lightweight saves across devices.

---

## ✨ Key Features

- 📺 **Retro CRT TV Lounge & Console Shelf**: Browse by console channel (`AV-0` All, `CH-01`–`CH-08` consoles, `VGA` MS-DOS) with custom vector console icons, dynamic per-console living-room ambient lighting, a vintage CRT TV stage (channel zapper, scanline toggle, direct drag-and-drop onto the screen), and adaptive borderless mobile framing.
- 📦 **100% BYOR & On-Device Library (OPFS + IndexedDB)**: Your ROMs never leave your device. Import once from phone or PC — files are cached locally in the browser's Origin Private File System (with IndexedDB fallback), fingerprinted via SHA-256 (`gameHash`), and displayed as boxart tiles with auto-resolved covers/descriptions and inline card editing.
- ❓ **Built-in Help, Controls & FAQ**: Accessible from the hub header, compact icon footer, and player top bar, including AZERTY/QWERTY keyboard mappings, touch/Bluetooth usage, and BYOR FAQ.
- 🎮 **Multi-Engine Browser Emulation**:
  - **Consoles (`Nostalgist.js` / Libretro WASM)**: Game Boy (`gambatte`), Game Boy Color (`gambatte`), Game Boy Advance (`mgba`), Super Nintendo (`snes9x`), NES (`fceumm`), Mega Drive, Master System, and Game Gear (`genesis_plus_gx`) — including auto-extraction of zipped console ROMs.
  - **MS-DOS (`js-dos` v8 + `fflate`)**: Load `.jsdos` bundles **or raw MS-DOS `.zip` archives** directly (automatic executable ranking, in-browser `.jsdos` bundling, live executable switcher, optional CD-ROM `D:` mount, DOS prompt mode `C:\>`, custom `[autoexec]` for installer archives, relative mobile touch trackpad with drag/2-finger right click, and per-game custom touch shortcuts).
- 📱 **Smartphone-First Controls & Bluetooth Gamepad Support**:
  - **Portrait handheld dock** (game viewport on top with zero overlap, draggable multi-touch D-pad with diagonals, adaptive face/shoulder buttons per console, haptic feedback, quick save/load & ×2 fast-forward).
  - **Landscape overlay** for full-screen play.
  - **Gamepad API auto-detection**: Touch controls automatically hide when a Bluetooth/USB controller is connected.
- 💾 **Lightweight Local & Password-Protected Cloud Saves**:
  - **Local (always active, offline-ready)**: SRAM/battery saves, 3 Save State slots + autosave with screenshot thumbnails, and 1-click export/import.
  - **Cloud Sync (optional, fail-closed)**: Unlock via a single `.env` password (`NUXT_SYNC_PASSWORD`) to sync compressed saves (`/api/saves/*`) and lightweight library history metadata (`/api/library` — titles, covers, favorites, DOS settings, zero ROM bytes) between PC and smartphone by `gameHash`, with `HttpOnly` HMAC-SHA256 session cookies, rate limiting, `409` conflict detection, and 1-click local ROM relinking on new devices.
- 🧱 **Shared Platform Stack**: Extends `@nlabrazi/nuxt-layer` (Umami analytics & `GET /api/health`), `@nlabrazi/config-biome`, `@nlabrazi/config-vitest` (70% line coverage threshold), `@nlabrazi/config-playwright`, multi-stage non-root Docker build published to GHCR via Jenkins (`nabster-ci`), and Renovate.

---

## 🧩 Supported Systems (Milestone 1)

| System | Extensions | Engine / Core |
| :--- | :--- | :--- |
| **Game Boy** | `.gb` | Libretro `gambatte` |
| **Game Boy Color** | `.gbc` | Libretro `gambatte` |
| **Game Boy Advance** | `.gba` | Libretro `mgba` |
| **Super Nintendo** | `.sfc`, `.smc` | Libretro `snes9x` |
| **NES** | `.nes` | Libretro `fceumm` |
| **Mega Drive / Genesis** | `.md`, `.gen`, `.smd` | Libretro `genesis_plus_gx` |
| **Master System** | `.sms` | Libretro `genesis_plus_gx` |
| **Game Gear** | `.gg` | Libretro `genesis_plus_gx` |
| **MS-DOS** | `.jsdos`, `.zip` | `js-dos` v8 (+ dynamic `.zip` bundler) |

---

## 🚀 Roadmap (Next Milestones)

- Stronger game tiles & unified community metadata source (**ScreenScraper** by ROM hash for FR boxarts/synopses or **IGDB** via `.env` API keys — cover, synopsis, genre, release year)
- PlayStation 1 (`pcsx_rearmed`) with local OPFS BIOS import (`.chd` / `.pbp` / `.bin`)
- Experimental lightweight Windows 95 / pre-XP PC support (`.img` / `.vhd` in OPFS + `COOP`/`COEP`) and `ScummVM`

---

## ⚙️ Configuration

Environment variables (see `.env.example`):

| Variable | Default (Dev / Prod) | Description |
| :--- | :--- | :--- |
| `NUXT_SAVES_DIR` | `local/saves` / `data/saves` | Server directory storing synced cloud saves (fallback: `DOS_SAVES_DIR`) |
| `NUXT_SYNC_PASSWORD` | *(empty — disabled)* | Password unlocking `/api/saves/*` cloud sync (fail-closed `503` if unset) |
| `NUXT_SESSION_SECRET` | *(derived if unset)* | Optional dedicated HMAC-SHA256 key for `HttpOnly` sync session cookies |
| `NUXT_PUBLIC_LIBRETRO_CORES_BASE_URL` | *(Nostalgist pinned CDN)* | Optional base URL to self-host Libretro WASM cores |
| `NUXT_PUBLIC_JS_DOS_SCRIPT_URL` | `https://v8.js-dos.com/latest/js-dos.js` | `js-dos` v8 script URL |

---

## 💻 Local Development & Tests

```bash
# Install dependencies
npm ci

# Start Nuxt 4 dev server (http://localhost:3000)
npm run dev

# Lint, format & typecheck
npm run check
npm run typecheck

# Unit, component & server API tests (with ≥ 70% coverage threshold)
npm run test:coverage

# Production build
npm run build

# End-to-end tests (Playwright desktop + mobile)
npm run test:e2e
```

---

## 📄 License

Original project source code is distributed under the **MIT License**. See [LICENSE](LICENSE).
Games Lab does **not** ship or host any copyrighted ROMs, BIOS files, or commercial games. Users supply their own legally owned files locally in their browser.
