<a id="readme-top"></a>

# 🕹️ Games Lab — BYOR Retro Gaming Hub

**Games Lab** is a mobile-first **BYOR (*Bring Your Own ROM / Archive*)** retro gaming hub built with **Nuxt 4**, **Vue 3**, **TypeScript**, and **Tailwind CSS**. Load your own ROMs or MS-DOS archives on PC or smartphone, play directly in the browser with adaptive touch or Bluetooth controls, and optionally sync lightweight saves across devices.

---

## ✨ Key Features

- 🖼️ **Clean Poster Gallery Hub**: Dark neon UI focused 100% on your games — slim top bar (instant search, `+ Ajouter`, unified `⚙` settings dialog for Cloud Sync / BIOS / Storage / Help & FAQ), compact "Reprendre" strip, active-only console filter pills, `3:4` boxart poster cards (1-click launch + `⋯` contextual menu), global drag-and-drop, and inline system picker for ambiguous `.zip` archives (e.g., Arcade FBNeo).
- 🎨 **HD Covers, Persistent Local Boxart & Permanent Catalog (`IGDB` v4 + `dos-saves/covers/` + `game-catalog.json`)**: Optional Twitch/IGDB API integration (`NUXT_IGDB_CLIENT_ID` / `NUXT_IGDB_CLIENT_SECRET`) with platform-filtered search across all 17 systems, HD `t_cover_big` covers, release year, genres, 180-day metadata disk cache, automatic keyless fallback (Libretro `Named_Boxarts` + Wikipedia FR/EN), visual 5-result identifier picker, content-addressed local cover hosting (`/api/covers/[fileName]`, `immutable` cache, up to `512 KiB` for IGDB/Libretro/Wikimedia & custom uploads), and a permanent validated game catalog (`game-catalog.json` / `/api/catalog/[gameHash]`) so validated titles and covers are restored automatically on every re-import or device.
- 📦 **100% BYOR & On-Device Library (OPFS + IndexedDB)**: Your ROMs and optional local BIOS files never leave your device. Import once from phone or PC — files are cached locally in the browser's Origin Private File System (with IndexedDB fallback) and fingerprinted via SHA-256 (`gameHash`).
- 🎮 **Multi-Engine Browser Emulation (17 Systems)**:
  - **Consoles, Arcade & Home Computers (`Nostalgist.js` / Libretro WASM)**: Game Boy & GBC (`gambatte`), GBA (`mgba`), SNES (`snes9x`), NES (`fceumm`), Mega Drive / Master System / Game Gear (`genesis_plus_gx`), Sega 32X (`picodrive`), **PlayStation 1 (`pcsx_rearmed` + optional local OPFS BIOS + 10-button `✕ ○ □ △ L1/L2/R1/R2` touch pad)**, PC Engine (`mednafen_pce_fast`), Neo Geo Pocket (`mednafen_ngp`), WonderSwan (`mednafen_wswan`), Atari Lynx (`handy`), Arcade / Neo Geo (`fbneo`), and **Commodore Amiga (`puae` via EmulatorJS WASM bundle — `.adf`/`.lha` WHDLoad/`.hdf`/multi-disk `.zip` + built-in AROS & optional local OPFS Kickstart ROMs)** — including auto-extraction of zipped single-file console ROMs.
  - **MS-DOS (`js-dos` v8 + `fflate`)**: Load `.jsdos` bundles **or raw MS-DOS `.zip` archives** directly (automatic executable ranking, in-browser `.jsdos` bundling, live executable switcher, per-game DOSBox CPU speed presets defaulting to `cycles=auto`, optional CD-ROM `D:` mount, DOS prompt mode `C:\>`, custom `[autoexec]` for installer archives, desktop auto-hidden OS cursor (`noCursor`) + native `AsIs` 1:1 mouse mapping + full native `js-dos` sidebar/options access (`⚙ js-dos`), accurate mobile **Direct tap-to-click** mode with zero residual bottom pill over gameplay UI, relative touch trackpad with drag/2-finger right click, per-game mouse mode persistence, and per-game custom touch shortcuts).
- 📱 **Smartphone-First Controls & Bluetooth Gamepad Support**:
  - **Portrait handheld dock** (game viewport on top with zero overlap, draggable multi-touch D-pad with diagonals, adaptive face/shoulder buttons per console, haptic feedback, quick save/load & ×2 fast-forward).
  - **Landscape full-screen overlay**: auto-collapsing player top bar (`☰`), Screen Wake Lock, auto-pause when backgrounded, `ResizeObserver` canvas fitting, landscape quick-save/load/×2 pill, and unobtrusive MS-DOS touch controls (zero bottom pill in Direct mode; reopen toolbar anytime via `☰ → 🎮`).
  - **Gamepad API auto-detection**: Touch controls automatically hide when a Bluetooth/USB controller is connected.
- 💾 **Unified Local & Password-Protected Cloud Saves + Cross-Device Linking + Private Server BIOS**:
  - **Local & Unified Autosave (always active, offline-ready)**: Deduplicated SRAM/battery saves, 3 quick Save State slots, automatic console/Amiga `autosave` capture (periodic every 2 min, on background/`pagehide`, and on exit) with safe auto-restore and silent SRAM fallback, 1-click export/import, and local OPFS BIOS files (auto-normalized by MD5).
  - **Cross-Device Save Identity (`saveKey` + `linkedHashes`)**: Decouples the logical save key from raw archive hashes so different ROM revisions or MS-DOS `.zip`/`.jsdos` archives on PC and mobile seamlessly share the exact same cloud saves (via direct relink, 1-click title suggestion banner, or manual selector in the game editor).
  - **Cloud Sync & Private BIOS (optional, fail-closed)**: Unlock via a single `.env` password (`NUXT_SYNC_PASSWORD`) to sync compressed saves (`/api/saves/*`, stored server-side in human-readable `<systemId>-<slug>-<hash8>` folders with full SHA-256 metadata and automatic legacy `<hash64>` migration), lightweight library history metadata (`/api/library` — zero ROM bytes), and private server-mounted BIOS files (`/api/bios/*` from `NUXT_BIOS_DIR`, `private, no-store`, strict MD5/allowlist matching, with automatic `Local OPFS > Private Server > AROS/HLE` fallback).
- 🧱 **Shared Platform Stack**: Extends `@nlabrazi/nuxt-layer` (Umami analytics & `GET /api/health`), `@nlabrazi/config-biome`, `@nlabrazi/config-vitest` (70% line coverage threshold), `@nlabrazi/config-playwright`, multi-stage non-root Docker build published to GHCR via Jenkins (`nabster-ci`), and Renovate.

---

## 🧩 Supported Systems (17 Systems)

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
| **Sega 32X** | `.32x` | Libretro `picodrive` |
| **PlayStation 1** | `.chd`, `.pbp`, `.cue` (+ `.bin`), `.iso`, `.bin`, `.img` | Libretro `pcsx_rearmed` (+ optional local OPFS BIOS) |
| **PC Engine / TG-16** | `.pce`, `.sgx` | Libretro `mednafen_pce_fast` |
| **Neo Geo Pocket / Color** | `.ngp`, `.ngc` | Libretro `mednafen_ngp` |
| **WonderSwan / Color** | `.ws`, `.wsc` | Libretro `mednafen_wswan` |
| **Atari Lynx** | `.lnx` | Libretro `handy` (+ optional local OPFS BIOS) |
| **Arcade / Neo Geo** | `.zip` | Libretro `fbneo` (+ optional local OPFS BIOS) |
| **Commodore Amiga** | `.adf`, `.adz`, `.dms`, `.ipf`, `.hdf`, `.hdz`, `.lha`, `.uae`, `.fdi`, `.zip` | Libretro `puae` (built-in AROS + client-side IPF→UAE-1ADF/FDI2 decoder + optional local OPFS Kickstart) |
| **MS-DOS** | `.jsdos`, `.zip` | `js-dos` v8 (+ dynamic `.zip` bundler) |

---

## 🚀 Roadmap (Next Milestones)

- In-game disc switching (`swap disc`) for multi-CD PS1 & multi-floppy Amiga games
- Installable PWA icon set (`192×192` / `512×512` maskable PNGs)
- *(On hold / YAGNI)* Experimental `ScummVM` support (point-and-click adventures)

---

## ⚙️ Configuration

Environment variables (see `.env.example`):

| Variable | Default (Dev / Prod) | Description |
| :--- | :--- | :--- |
| `NUXT_SAVES_DIR` | `local/saves` / `data/saves` | Server directory storing synced cloud saves in readable `<systemId>-<slug>-<hash8>` folders + `library-history.json` + `game-catalog.json` + `covers/` + `.cache/game-info-v2.json` (fallback: `DOS_SAVES_DIR`) |
| `NUXT_BIOS_DIR` | `local/bios` / `data/bios` | Private server BIOS directory mounted read-only (`:ro`), never exposed publicly |
| `NUXT_SYNC_PASSWORD` | *(empty — disabled)* | Password unlocking `/api/saves/*`, `/api/library`, and `/api/bios/*` (fail-closed `503` if unset) |
| `NUXT_SESSION_SECRET` | *(derived if unset)* | Optional dedicated HMAC-SHA256 key for `HttpOnly` sync session cookies |
| `NUXT_IGDB_CLIENT_ID` | *(empty — optional)* | Free Twitch Developer Client ID enabling IGDB v4 HD covers & metadata (falls back automatically to Libretro + Wikipedia if unset) |
| `NUXT_IGDB_CLIENT_SECRET` | *(empty — optional)* | Free Twitch Developer Client Secret paired with `NUXT_IGDB_CLIENT_ID` |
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
