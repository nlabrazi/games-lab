# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [v1.7.0] - 2027-01-02

### Added

- **Persistent Local Cover Storage (`server/utils/cover-storage.ts`, `server/api/covers/[fileName].get.ts`)**:
  - Automatically downloads and stores allowlisted IGDB, Libretro, and Wikimedia covers—as well as uploaded custom images up to `512 KiB` (replacing the legacy `60 KiB` inline base64 sync limit)—as content-addressed files in `dos-saves/covers/<sha256>.<ext>` with magic-byte validation, SSRF host/redirect checks, and atomic writes
  - Serves cached covers via `GET /api/covers/[fileName]` with `Cache-Control: public, max-age=31536000, immutable`, `X-Content-Type-Options: nosniff`, and `Cross-Origin-Resource-Policy: same-origin` so validated boxart loads instantaneously without external CDN dependencies and is automatically included in nightly BorgBackup snapshots
- **Permanent Validated Game Catalog (`server/utils/game-catalog.ts`, `server/api/catalog/[gameHash].get.ts`)**:
  - Persists validated game metadata (title, local `/api/covers/...` URL, description, release year, genres, `linkedHashes`, and MS-DOS presets) permanently in `dos-saves/game-catalog.json` (no expiration), surviving active library removals and restoring validated metadata automatically whenever a known ROM or alias is re-imported on any device

### Fixed

- **Exact-Hash ROM Re-Import Overwrite & JSON Write Concurrency (`app/composables/useLibrary.ts`, `server/utils/library-storage.ts`, `server/utils/game-info.ts`)**:
  - Fixed `importFiles()` skipping cloud metadata restoration when re-importing a ROM with the exact same `gameHash`, which previously pushed a fresh unvalidated filename with a newer `updatedAt` and triggered redundant IGDB lookups
  - Stripped Vue reactive `Proxy` wrappers from nested arrays (`genres`, `dosExecutables`, `dosShortcuts`) in `updateLibraryGame()` before IndexedDB `structuredClone`, preventing `DataCloneError` when restoring IGDB-enriched cloud entries on re-import or relink
  - Guarded server-side `mergeEntry()` and client `syncCloudLibrary()` with `metadataValidated` so unvalidated raw imports can never overwrite already-validated titles/covers, upgraded local IndexedDB entries to localized `/api/covers/...` URLs seamlessly, added serialized in-memory write locks to `library-history.json`, `game-catalog.json`, and `.cache/game-info-v2.json`, and extended positive metadata cache TTL from `7` to `180` days

## [v1.6.0] - 2027-01-02

### Added

- **Poster Gallery Hub Redesign (`index.vue`, `LibraryGameCard.vue`, `ConsoleShelf.vue`, `HubSettingsDialog.vue`)**:
  - Replaced the cluttered CRT TV cabinet (`RetroTvStage.vue`, `crt.css`, global scanline overlay) and 18-card console shelf with a focused dark-neon poster gallery (`3:4` boxart grid, 2 columns on mobile → 5 on desktop, 1-click launch, in-card `⋯` action menu for favorite/edit/delete, compact "Reprendre" bar, active-only console filter pills, global drag-and-drop overlay, and an inline system picker for ambiguous `.zip` archives such as Arcade FBNeo)
  - Consolidated Cloud Sync, all-system BIOS management (local OPFS + private server BIOS), Local Storage metrics, and Help/FAQ into a single accessible `<dialog>` settings panel (`⚙`)
- **IGDB v4 HD Covers, Persistent Disk Cache & 5-Result Metadata Picker (`server/utils/game-info.ts`, `server/api/game-info.get.ts`, `EditGameDialog.vue`, `useLibrary.ts`)**:
  - Added optional Twitch OAuth + IGDB v4 integration (`NUXT_IGDB_CLIENT_ID`, `NUXT_IGDB_CLIENT_SECRET`) with verified platform IDs across all 17 systems, HD `t_cover_big` covers, release year, and genres, backed by an atomic persistent disk cache (`.cache/game-info-v2.json`) and automatic keyless fallback to Libretro `Named_Boxarts` + Wikipedia FR/EN
  - Added `mode=search&limit=5` support and a visual **`🔍 Identifier`** candidate picker in `EditGameDialog.vue` so misidentified games can be fixed with one click
- **Cross-Device Save Identity (`app/utils/game-identity.ts`, `useLibrary.ts`, `server/utils/library-storage.ts`, `useDosEmulator.ts`, `play/[id].vue`)**:
  - Decoupled local binary ROM hashes (`gameHash`) from logical save keys (`saveKey` + cloud `linkedHashes`), allowing different archive revisions (e.g., PC `.jsdos` vs mobile `.zip`) to share the exact same cloud saves with zero server folder migration
  - Supported seamless linking on cloud-tile relink, automatic alias matching on re-import, 1-click title suggestion banners on import, and manual linking/unlinking inside `EditGameDialog.vue`
- **Unified Consoles / Amiga / MS-DOS Autosave Continuity (`app/utils/save-store.ts`, `play/[id].vue`, `SaveSlotsDrawer.vue`)**:
  - Added SHA-256-deduplicated automatic capture of the console/Amiga `autosave` slot (every 2 minutes, on `visibilitychange` / `pagehide`, and on exit) alongside deduplicated SRAM persistence
  - Auto-pulls newer cloud `autosave` slots on launch and restores them safely with an automatic fallback to SRAM if a core upgrade invalidates an older state (while protecting strictly newer SRAM saves from being masked by older states)

## [v1.5.1] - 2027-01-01

### Fixed

- **Desktop MS-DOS Cursor & Native `js-dos` Options (`useDosEmulator.ts`, `play/[id].vue`, `HelpFaqDialog.vue`)**:
  - Enabled `noCursor: true` and native `renderAspect: 'AsIs'` on desktop (`!isTouchDevice`), eliminating both Windows/DOS double-cursor overlap and the horizontal pointer offset caused by `js-dos` v8's unlocked mouse mapper ignoring `renderAspect: 'Fit'` on wide/ultrawide monitors
  - Enabled `js-dos`'s discreet `thinSidebar` on desktop (`kiosk: false`, `thinSidebar: true`) and added a **`⚙ js-dos`** toggle button in the player top bar (desktop & mobile) to open/collapse all native `js-dos` options (System cursor, Capture mouse / Pointer Lock, Mouse sensitivity, Aspect, Image rendering, Volume, Pause, Turbo/CPU cycles, Stats) while safely closing any open frame panel before collapsing
- **Mobile MS-DOS Landscape Direct Mode (`DosVirtualControls.vue`, `play/[id].vue`)**:
  - Completely removed the collapsed bottom pill (`▲ Direct` / `▲ Trackpad` / `▲ Pad` / `▲ Perso`) that overlapped in-game bottom HUD/inventory areas in landscape
  - Landscape MS-DOS now launches unobstructed with zero bottom bar in `Direct` mode (keeping full-screen `Direct` tap-to-click active); selecting `Direct` or tapping `▾` dismisses the bottom bar cleanly, and reopening controls is handled via the top-left `☰ → 🎮` header menu

## [v1.5.0] - 2026-12-31

### Added

- **Human-Readable Cloud Save Folders & Automatic Migration (`server/utils/save-storage.ts`, `server/utils/library-storage.ts`)**:
  - Replaced raw 64-character SHA-256 directory names on disk with normalized `<systemId>-<slug>-<hash8>` folders (e.g., `ps1-disney-s-hercules-b85fa035/`, `dos-lands-of-lore-9f1a2c44/`) with automatic 16-character / full-hash collision disambiguation, per-game locking, and full `gameHash` preservation inside `*.meta.json` (zero API or client changes)
  - Automatically resolves and atomically migrates existing legacy `<hash64>` directories (including backfilling missing `*.meta.json` files on raw `.bin`-only legacy saves) during save writes, save listing, or library sync, keeps folder names in sync when a game is renamed via `/api/library`, preserves existing `gameTitle`/`systemId` when optional upload headers are omitted, and cleans up empty directories on slot deletion

## [v1.4.0] - 2026-12-28

### Added

- **True MS-DOS Direct Tap-to-Click Mode (`app/utils/dos-mouse.ts`, `DosVirtualControls.vue`, `play/[id].vue`)**:
  - Replaced `js-dos` native pass-through touch handling (which applied an erroneous virtual letterbox offset when `renderAspect: 'Fit'` stretched the WebGL canvas on 20:9 smartphones and fired `motion + down` in the same tick) with a dedicated full-screen `Direct` surface in landscape and capture-phase touch handler in portrait
  - Projects viewport taps linearly onto the rendered `<canvas>` rectangle with 1% edge snapping, enforces DOSBox `motion -> settle (30 ms) -> press -> hold (50 ms) -> release` timing so `INT 33h` games such as *Lands of Lore* always click at the tapped coordinates, supports 2-finger right-click and tap ripple feedback (`prefers-reduced-motion` compliant), and persists per-game `dosMouseMode` (`direct` default / `trackpad`) locally and via `/api/library`

### Fixed

- **MS-DOS & SRAM Cloud Save Continuity (`useDosEmulator.ts`, `dos-zip.ts`, `save-store.ts`, `play/[id].vue`)**:
  - Switched MS-DOS persistence to call `ci.persist(true)` directly and ignore directory-only change ZIPs (`hasMeaningfulDosSaveChanges`) as well as unchanged content signatures (`computeDosSaveContentSignature`), eliminating misleading `js-dos` `"Saved in cloud"` green toasts and redundant 60-second uploads when no in-game save exists on `C:`
  - Auto-pulls newer primary cloud saves (`dos` / `sram`) on launch without clobbering unsynced local progress (`shouldAutoPullCloudSlot`), and reloads the emulator immediately with `persistFirst = false` after manual `☁ Récupérer` or save import so pulled saves are never overwritten on exit

## [v1.3.0] - 2026-12-24

### Added

- **Mobile Ergonomics & MS-DOS Touch Experience**:
  - Switched default DOSBox CPU timing from `cycles=max` to `cycles=auto` with a per-game CPU speed preset selector (`Auto`, `8 000`, `15 000`, `25 000`, `Max`) persisted locally and synced via `/api/library`
  - Added full-screen landscape overlay for MS-DOS (`DosVirtualControls` `mode="landscape"`) featuring a transparent relative trackpad calibrated to 4:3, a **Direct** touch pass-through mode, haptic feedback, and a collapsible floating pill bar
  - Added auto-collapsing player top bar (`☰` / `▲`) in mobile landscape and fullscreen, Screen Wake Lock while playing, automatic console pause/resume on backgrounding (`visibilitychange`), `ResizeObserver` canvas rescaling, and landscape quick shortcuts (`Save` / `Load` / `×2`) on `VirtualGamepad`
  - Exposed compact `+` import button in the mobile hub header and offset landscape left shoulder triggers when the floating menu button is shown
- **CI/CD**:
  - Enabled Playwright E2E test stage against the built production server in `Jenkinsfile` (`e2e: true`)

## [v1.2.0] - 2026-12-22

### Fixed

- **Structured Request Error Logging (`server/plugins/request-logging.ts`)**: log expected `4xx` HTTP client errors (`400`/`401`/`404`/etc.) at `warn` level (`HTTP client error`) instead of `error` (`Unhandled server error`) in the Nitro `error` hook, resolving false-positive `daily_vps_report` alerts while keeping `5xx` and unhandled server exceptions at `error` level.

### Added

- **Commodore Amiga (`puae`) Support + Client-Side `.ipf` Decoder + Private VPS BIOS Sync (17 Systems Total)**:
  - Added **Commodore Amiga** (`AMI` channel, hardware-colored Amiga 500 + Boing Ball SVG icon, Workbench/Boing Ball CRT ambient theme) supporting `.adf`, `.adz`, `.dms`, `.ipf`, `.hdf`, `.hdz`, `.lha` (WHDLoad), `.uae`, `.fdi`, and preserved multi-disk / WHDLoad `.zip` archives
  - Added pure-TypeScript clean-room SPS/CAPS `.ipf` decoder (`ipf-decoder.ts`, BSD-3-Clause algorithm) converting `.ipf` and multi-disk `.ipf` ZIPs on-the-fly into native `UAE-1ADF` (uniform MFM + weak bits) or `FDI 2.0` low-level pulse streams (variable-density Copylock/Speedlock timing + weak bits) without needing native `capsimg.so` in WebAssembly
  - Added client-side EmulatorJS 7z WASM core adapter (`emulatorjs-core.ts`) bridging `@emulatorjs/core-puae@4.2.3` cleanly into Nostalgist with built-in AROS fallback, 2× floppy speed, auto-crop, and minimal floppy drive status bar
  - Added shared MD5-based BIOS normalizer (`shared/utils/bios-normalizer.ts`) that automatically de-doubles mirrored 512 KB Amiga Kickstart dumps into 256 KB canonical ROMs (`kick34005.A500`, `kick33180.A500`), strips 512-byte PCE copier headers (`syscard3.pce`), and maps PS1/Lynx/GBA/GBC/Game Gear/FBNeo BIOS files to exact Libretro filenames (for both local OPFS imports and private server scanning)
  - Added fail-closed private server BIOS API (`GET /api/bios/:systemId` & `GET /api/bios/:systemId/:fileName`, protected by `NUXT_SYNC_PASSWORD` + `private, no-store` headers, strict allowlist, zero path traversal) reading from `NUXT_BIOS_DIR` (`local/bios` dev / `data/bios` prod volume `:ro`) with automatic priority `Local OPFS > Private Server BIOS > Built-in AROS/HLE fallback`
- **PS1 `.cue` + `.bin` Multi-Track Support & CRT Hub Ambience Fix**:
  - Supported importing `.cue` + companion `.bin` track files together (auto-bundled in memory as a single local game) or zipped `.cue`/`.bin` archives without misclassifying them as MS-DOS, unpacking all tracks cleanly for `pcsx_rearmed`
  - Made the CRT TV lounge backdrop translucent so the animated Starfield blends cleanly with the dynamic per-console ambient lighting

## [v1.1.0] - 2026-12-19

### Added

- **Retro CRT TV Lounge & Console Channels**:
  - Interactive console channel shelf (`AV-0` Multi-Consoles, `CH-01`..`CH-08` consoles, `VGA` MS-DOS) with custom vector console silhouettes, single-row horizontal scroll with edge fade affordances, and full keyboard arrow navigation
  - Vintage CRT television stage (`RetroTvStage`) with dynamic per-console living-room ambient lighting (`in oklab`), channel zapper (`CH ▲/▼`), scanline toggle, brief channel-zap transition (respecting `prefers-reduced-motion`), and direct drag-and-drop onto the TV screen
  - Lightweight Cloud Library History sync (`/api/library`, `GET`/`PUT`/`DELETE`, fail-closed behind `NUXT_SYNC_PASSWORD`, enriched from `/api/saves`) — still zero ROM hosted on the server, while keeping game metadata, favorites, covers, DOS settings, and history across devices with 1-click local ROM relinking when launching a cloud-history game on a new device
- **7 New Libretro WASM Consoles & Local OPFS BIOS Support (16 Systems Total)**:
  - Added **PlayStation 1** (`pcsx_rearmed`, with dedicated 10-button `✕ ○ □ △ L1/L2/R1/R2` virtual gamepad), **Sega 32X** (`picodrive`), **PC Engine / TG-16** (`mednafen_pce_fast`), **Neo Geo Pocket / Color** (`mednafen_ngp`), **WonderSwan / Color** (`mednafen_wswan`), **Atari Lynx** (`handy`), and **Arcade / Neo Geo** (`fbneo`) with custom hardware-colored SVG icons
  - Added 100% local on-device BIOS manager (`bios-storage.ts`, OPFS + IndexedDB fallback, never uploaded) passed automatically to Nostalgist for PlayStation 1, Atari Lynx, and Arcade / Neo Geo

## [v1.0.0] - 2026-12-19

### Added

- **Games Lab V2 (BYOR Retro Hub)** :
  - Multi-system BYOR (Bring Your Own ROM / Archive) library persisted locally on-device via OPFS (with IndexedDB fallback) and deterministic ROM fingerprinting (`gameHash`) — zero ROM hosted on the server
  - Libretro WASM console emulation via `nostalgist` supporting GB, GBC, GBA, SNES, NES, Mega Drive, Master System, and Game Gear
  - BYOR MS-DOS player adapter (`js-dos` v8) loading local `.jsdos` bundles directly from OPFS with fixed save persistence hooks
  - Mobile-first retro-neon UI overhaul: portrait handheld touch gamepad (non-overlapping screen, draggable multi-touch D-pad, adaptive console layouts, haptics), landscape semi-transparent overlay, automatic Bluetooth controller detection (Gamepad API), and DOS virtual controls
  - Local SRAM + 3 quick Save State slots (with thumbnails) + 1-click export/import
  - Password-protected Cloud Save Sync (`/api/auth/*`, `/api/saves/[gameHash]/[slot]`) with `timingSafeEqual` verification, in-memory login rate limiting, HMAC-SHA256 `HttpOnly` session cookies, gzip compression, and optimistic `409` conflict detection
  - Boxart game tiles with Libretro `Named_Boxarts` resolution, automatic Wikipedia FR/EN game description lookup (`/api/game-info`), custom cover/description editor dialog, Help/FAQ dialog (AZERTY/QWERTY guide), and compact icon footer
  - Zero-friction MS-DOS `.zip` support (`fflate`): client-side ZIP inspection, automatic console ROM extraction, smart DOS executable ranking & live switcher, dynamic `.jsdos` bundling, optional CD-ROM (`D:`) mount, DOS prompt mode (`C:\>`), custom `[autoexec]` for installer archives, relative touch trackpad (drag & 2-finger right-click), and per-game custom touch shortcuts

### Removed

- Legacy portfolio mini-games (*Pixel Invaders*, *Dungeon Quest*, *Puzzle Blocks*, *Street Fighter*), hardcoded static MS-DOS catalog (`dosGames.ts`), and unauthenticated `/api/dos-games` & `/api/dos-saves` endpoints

## [v0.15.0] - 2026-11-26

### Added

- Adopt @nlabrazi/nuxt-layer for Umami analytics and /api/health

## [v0.14.12] - 2026-11-24

### Changed

- Remove unnecessary line breaks in extends configuration

## [v0.14.11] - 2026-11-24

### Changed

- Update dependencies and renovate config

## [v0.14.10] - 2026-11-22

### Changed

- Build and publish games-lab image to GHCR via nabster-ci

## [v0.14.9] - 2026-11-22

### Security

- Mount npmrc BuildKit secret for @nlabrazi GitHub Packages

## [v0.14.8] - 2026-11-20

### Changed

- Cleanup renovate config extends formatting

## [v0.14.7] - 2026-11-20

### Changed

- Update renovate configuration

## [v0.14.6] - 2026-11-19

### Changed

- Update tests to use mountSuspended and proper cleanup
- Add tests for Starfield and home-catalog components
- Update vitest config and dependencies

### Fixed

- Update coverage thresholds to 70%
- Disable tailwindcss/nesting plugin in postcss

## [v0.14.5] - 2026-11-18

### Changed

- Add test coverage configuration

## [v0.14.4] - 2026-11-15

### Changed

- Simplify async function to sync
- Remove renovate PR notification stage
- Setup project configuration and update dependencies

## [v0.14.3] - 2026-11-13

### Changed

- Add renovate configuration file

## [v0.14.2] - 2026-09-20

### Changed

- Format touch controls configuration for better readability

## [v0.14.1] - 2026-09-19

### Changed

- Add Jenkinsfile for CI pipeline

## [v0.14.0] - 2026-09-12

### Added

- Add touch controls for DOS games with haptic feedback

## [v0.13.0] - 2026-09-11

### Added

- Add cloud save functionality for ms-dos games
- Refine mobile HUD and controls layout for Dungeon Quest and Street Fighter
- Optimize touch controls layout, board scaling and haptics for Pixel Invaders and Puzzle Blocks
- Add PWA manifest, fullscreen support and unified GameShell component

### Changed

- Fix css formatting and spacing consistency across game assets
- Add test:all script to package.json
- Configure Playwright and add mobile viewport E2E test suite

## [v0.12.1] - 2026-05-26

### Changed

- Refactoring JsDosPlayer and useJsDosPlayer composables

## [v0.12.0] - 2026-05-26

### Added

- Add new Vue components and tests for DosSaveToolbar, JsDosPlayer and ms-dos routing
- Add jsDosLocalPersistence utils for managing local save bundles
- Add DosAuthModal.vue and JsDosPlayer.vue components

### Changed

- Refactoring and cleaning up the codebase
- Refactoring useDosSaveWorkflow composable to improve code readability and maintainability
- Refactor Vue components and tests for better code organization and readability
- Refactoring du composant JsDosPlayer.vue et de useJsDosPlayer.ts pour une meilleure structure et plus d'abstraction
- Refactoring du composant JsDosPlayer pour utiliser le hook useVpsSync
- Refactoring useDosAuth composable and its usage in JsDosPlayer.vue

## [v0.11.0] - 2026-05-24

### Added

- Add support for anonymous browser-local saves in js-dos player

## [v0.10.1] - 2026-05-24

### Changed

- Refactoring JsDosPlayer.vue to use multiple js-dos save database names

## [v0.10.0] - 2026-05-24

### Added

- Add readJsDosSaveBundle function to handle reading from IndexedDB

## [v0.9.1] - 2026-05-24

### Changed

- Update Vue imports and add keyboard focus handling to login dialog

## [v0.9.0] - 2026-05-24

### Added

- Add logout functionality to JsDosPlayer.vue and update tests
- Add fake-indexeddb package for testing IndexedDB functionality
- Add tests for dos-user-saves-api.nuxt.test.ts
- Add auth API tests using Vitest and Node Mock Http
- Add tests for MS-DOS routing in Nuxt.js app
- Add DOS_SAVES_API_TOKEN to runtimeConfig and .env.example
- Add MS-DOS save storage management utilities and tests
- Add findDosGame function to data/dosGames.ts and update getDosGame for route validation
- Add new games to dosGames array

### Changed

- Rename ms-dos.vue to index.vue in games directory
- Refactoring and adding new features for DOS games authentication and save management
- Add DOS_SAVE_SESSION_SECRET to .env.example and nuxt.config.ts
- Refactor MS-DOS page to use Vue composition API and NuxtLink for routing
- Refactoring Dockerfile and docker-compose.yml for hot reload and improved build stages
- Update dependencies and add tests for Dockerfile changes

## [v0.8.0] - 2026-05-18

### Added

- Add DOS games directory and update .dockerignore, .env.example, nuxt.config.ts

### Changed

- Refactoring of dos-games API endpoint to return empty string instead of null

## [v0.7.4] - 2026-05-18

### Changed

- Refactoring docker-compose file

## [v0.7.3] - 2026-05-18

### Changed

- Refactor dos-game-bundles utils to handle DOS game bundles resolution and headers setting

## [v0.7.2] - 2026-05-18

### Changed

- Add .gitignore for DOS games directory

## [v0.7.1] - 2026-05-18

### Changed

- Update jsDosPathPrefix in nuxt.config.ts

## [v0.7.0] - 2026-05-18

### Added

- Ajout de JsDosPlayer.vue et mise à jour des routes API pour gérer les jeux MS-DOS
- Add new game to the list
- Add mobile controls for gameplay experience on touch devices

## [v0.6.0] - 2026-05-02

### Added

- Add request logging and utilities to server plugins

### Changed

- Update nuxt.config.ts to include Umami analytics script

## [v0.5.0] - 2026-04-30

### Added

- Adding street-fighter

## [v0.4.0] - 2026-04-30

### Added

- Add new game Puzzle Blocks and related Vue component

## [v0.3.0] - 2026-04-30

### Added

- Add new game files for Dungeon Quest

## [v0.2.0] - 2026-04-30

### Added

- Add new game Pixel Invaders

## [v0.1.0] - 2026-04-28

### Added

- Add new files and update existing ones for Dockerized Nuxt.js application

### Changed

- First commit
