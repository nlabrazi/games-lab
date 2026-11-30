<a id="readme-top"></a>

<!-- PROJECT SHIELDS -->
[![Contributors][contributors-shield]][contributors-url]
[![Forks][forks-shield]][forks-url]
[![Stargazers][stars-shield]][stars-url]
[![Issues][issues-shield]][issues-url]
[![MIT License][license-shield]][license-url]
[![LinkedIn][linkedin-shield]][linkedin-url]

<!-- TABLE OF CONTENTS -->
<details>
  <summary>Table of Contents</summary>
  <ol>
    <li>
      <a href="#about-the-project">About The Project</a>
      <ul>
        <li><a href="#description">Description</a></li>
        <li><a href="#playable-games">Playable Games</a></li>
        <li><a href="#planned-features">Planned Features</a></li>
        <li><a href="#built-with">Built With</a></li>
      </ul>
    </li>
    <li>
      <a href="#getting-started">Getting Started</a>
      <ul>
        <li><a href="#prerequisites">Prerequisites</a></li>
        <li><a href="#installation">Installation</a></li>
        <li><a href="#configuration">Configuration</a></li>
        <li><a href="#usage">Usage</a></li>
        <li><a href="#tests">Tests</a></li>
      </ul>
    </li>
    <li>
      <a href="#contributing">Contributing</a>
      <ul>
        <li><a href="#license">License</a></li>
        <li><a href="#contact">Contact</a></li>
      </ul>
    </li>
  </ol>
</details>

<!-- ABOUT THE PROJECT -->
<a id="about-the-project"></a>
# 🕹️ About The Project — Games Lab

<p align="center">
  <a href="https://github.com/nlabrazi/games-lab">
    <img src="public/screenshot.png" alt="Games Lab Screenshot" width="100%" />
  </a>
</p>

<a id="description"></a>
### ℹ️ Description

**Games Lab** is a retro arcade web portal built with **Nuxt 4**, **Vue 3**, **TypeScript**, and **Tailwind CSS**. Wrapped in a CRT-inspired starfield interface, it brings together classic browser mini-games and a generic **MS-DOS** browser emulator (`js-dos`) with server-side save persistence.

- 🎮 **Browser-native arcade hub**: Play directly in the browser with no install required, wrapped in a unified `GameShell` supporting native fullscreen mode (`useFullscreen`) and mobile-friendly touch controls (`DosTouchControls`).
- 💾 **MS-DOS emulation via `js-dos` + server save sync**: Serves local `.jsdos` bundles through Nitro (`GET/HEAD /api/dos-games/[...path]`) and persists DOS save data server-side (`GET/PUT /api/dos-saves/[gameSlug]`).
- 📺 **Retro visual aesthetic**: Custom CRT scanlines, glitch accents, animated starfield background, pixel typography (*Press Start 2P* & *VT323*), and PWA manifest support.
- 🧱 **Shared platform layer & CI/CD**: Extends `@nlabrazi/nuxt-layer` (Umami analytics for `games-lab.nabster.dev` and `GET /api/health`), `@nlabrazi/config-biome`, `@nlabrazi/config-vitest` (70% line coverage threshold with `@nuxt/test-utils`), `@nlabrazi/config-playwright`, multi-stage Docker image published to GHCR via Jenkins (`nabster-ci`), and Renovate.

---

<a id="playable-games"></a>
### 🎮 Playable Games

| Game | Route | Overview |
| :--- | :--- | :--- |
| **Pixel Invaders** | `/games/pixel-invaders` | 1980s-inspired HTML5 Canvas arcade space shooter |
| **Dungeon Quest** | `/games/dungeon-quest` | Procedural roguelike dungeon crawler with combat and loot |
| **Puzzle Blocks** | `/games/puzzle-blocks` | Minimalist falling-block puzzle game with progressive levels |
| **Street Fighter** | `/games/street-fighter` | Classic arcade fighting duel with fast rounds |
| **MS-DOS Launcher (`js-dos`)** | `/games/ms-dos` | Generic browser DOS player featuring **Lands of Lore: The Throne of Chaos** (1993) with persistent saves, plus catalog slots prepared for additional `.jsdos` bundles |

---

<a id="planned-features"></a>
## 🚀 Planned Features

- 💾 Expand the MS-DOS library by wiring additional self-hosted `.jsdos` bundles into the existing catalog
- 🏆 Persistent high-score leaderboards for the arcade mini-games
- 📱 Further touch-control refinements for mobile play

---

<a id="built-with"></a>
### 🏗️ Built With

* [![Nuxt][Nuxt.js]][Nuxt-url]
* [![Vue.js][Vue.js]][Vue-url]
* [![TypeScript][TypeScript.io]][TypeScript-url]
* [![Tailwind CSS][TailwindCSS.io]][TailwindCSS-url]
* [![Vitest][Vitest.io]][Vitest-url]
* [![Playwright][Playwright.io]][Playwright-url]
* [![Biome][Biome.io]][Biome-url]
* [![Docker][Docker.io]][Docker-url]

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- GETTING STARTED -->
<a id="getting-started"></a>
# ✅ Getting Started

<a id="prerequisites"></a>
### 📋 Prerequisites

- **Node.js 22+** and **npm**
- Optional: **Docker & Docker Compose** (with BuildKit secret access to `~/.npmrc` for `@nlabrazi/*` GitHub Packages)
- Optional: Self-hosted `.jsdos` bundles placed in `local/dos-games/` (dev) or `public/dos-games/` (prod) for MS-DOS titles

<a id="installation"></a>
### 💻 Installation

```bash
# Clone the repository
git clone https://github.com/nlabrazi/games-lab.git
cd games-lab

# Install dependencies
npm ci
```

<a id="configuration"></a>
### 🧩 Configuration

Key runtime configuration options (overridable via `NUXT_*` environment variables in `nuxt.config.ts`):

| Variable / Runtime Key | Default (Dev / Prod) | Description |
| :--- | :--- | :--- |
| `NUXT_DOS_GAMES_DIR` (`dosGamesDir`) | `local/dos-games` / `public/dos-games` | Directory containing `.jsdos` game bundles served at `/api/dos-games/*` |
| `NUXT_DOS_SAVES_DIR` (`dosSavesDir`) | `local/dos-saves` / `data/dos-saves` | Directory storing persisted MS-DOS saves via `/api/dos-saves/[gameSlug]` |
| `NUXT_PUBLIC_JS_DOS_SCRIPT_URL` | `https://v8.js-dos.com/latest/js-dos.js` | `js-dos` v8 runtime script URL (with matching CSS & emulators prefix) |

Health checks are exposed at `GET /api/health` via `@nlabrazi/nuxt-layer`.

<a id="usage"></a>
### ▶️ Usage

```bash
# Start the Nuxt 4 development server (http://localhost:3000)
npm run dev

# Build and preview the production server
npm run build
npm run preview

# Or run the development container with Docker Compose (requires ~/.npmrc secret)
docker compose up --build
```

<a id="tests"></a>
### 🧪 Tests

```bash
# Lint & format check (Biome) and TypeScript typecheck
npm run check
npm run typecheck

# Unit & component tests (Vitest + @nuxt/test-utils)
npm test

# Unit tests with coverage (70% line coverage threshold)
npm run test:coverage

# End-to-end tests (Playwright)
npm run test:e2e
```

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- CONTRIBUTING -->
<a id="contributing"></a>
# 🙌 Contributing

Contributions are welcome! Whether it is adding an original browser mini-game, improving touch/fullscreen ergonomics, or expanding test coverage, every contribution helps.

To contribute:
1. 🍴 Fork the repository
2. 🔧 Create a feature branch (`git checkout -b feat/my-feature`)
3. 💬 Commit your changes (`git commit -m "feat: add my feature"`)
4. 🚀 Push your branch (`git push origin feat/my-feature`)
5. 📨 Open a Pull Request

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- LICENSE -->
<a id="license"></a>
### 📄 License

Original project source code is distributed under the **MIT License**. See [LICENSE](LICENSE) for full details.

#### Third-Party Assets & Trademarks

The MIT License covers **original Games Lab source code only**. Third-party game assets, sprites, audio, characters, and trademarks — including **Street Fighter** sprites/assets and referenced commercial MS-DOS titles (such as *Lands of Lore*, *Doom*, *Duke Nukem 3D*, *Warcraft II*, *X-COM*, *Civilization*, *Prince of Persia*, *Commander Keen*, *SimCity 2000*, and *Rayman*) — belong exclusively to their respective copyright and trademark holders. External MS-DOS bundles and the **js-dos** emulator remain governed by their own licenses and are not covered by this repository's MIT License.

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- CONTACT -->
<a id="contact"></a>
### 📬 Contact

- 💼 [LinkedIn][linkedin-url]
- 🌐 [Portfolio](https://www.nabster.dev/)

<p align="right">(<a href="#readme-top">back to top</a>)</p>

<!-- MARKDOWN LINKS & IMAGES -->
[contributors-shield]: https://img.shields.io/github/contributors/nlabrazi/games-lab.svg?style=for-the-badge
[contributors-url]: https://github.com/nlabrazi/games-lab/graphs/contributors
[forks-shield]: https://img.shields.io/github/forks/nlabrazi/games-lab.svg?style=for-the-badge
[forks-url]: https://github.com/nlabrazi/games-lab/network/members
[stars-shield]: https://img.shields.io/github/stars/nlabrazi/games-lab.svg?style=for-the-badge
[stars-url]: https://github.com/nlabrazi/games-lab/stargazers
[issues-shield]: https://img.shields.io/github/issues/nlabrazi/games-lab.svg?style=for-the-badge
[issues-url]: https://github.com/nlabrazi/games-lab/issues
[license-shield]: https://img.shields.io/badge/license-MIT-green?style=for-the-badge
[license-url]: LICENSE
[linkedin-shield]: https://img.shields.io/badge/-LinkedIn-black.svg?style=for-the-badge&logo=linkedin&colorB=555
[linkedin-url]: https://www.linkedin.com/in/nabil-labrazi/
[Nuxt.js]: https://img.shields.io/badge/Nuxt_4-00DC82?style=for-the-badge&logo=nuxtdotjs&logoColor=white
[Nuxt-url]: https://nuxt.com/
[Vue.js]: https://img.shields.io/badge/Vue_3-4FC08D?style=for-the-badge&logo=vuedotjs&logoColor=white
[Vue-url]: https://vuejs.org/
[TypeScript.io]: https://img.shields.io/badge/TypeScript-3178C6?style=for-the-badge&logo=typescript&logoColor=white
[TypeScript-url]: https://www.typescriptlang.org/
[TailwindCSS.io]: https://img.shields.io/badge/Tailwind_CSS-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white
[TailwindCSS-url]: https://tailwindcss.com/
[Vitest.io]: https://img.shields.io/badge/Vitest-6E9F18?style=for-the-badge&logo=vitest&logoColor=white
[Vitest-url]: https://vitest.dev/
[Playwright.io]: https://img.shields.io/badge/Playwright-2EAD33?style=for-the-badge&logo=playwright&logoColor=white
[Playwright-url]: https://playwright.dev/
[Biome.io]: https://img.shields.io/badge/Biome-60A5FA?style=for-the-badge&logo=biome&logoColor=white
[Biome-url]: https://biomejs.dev/
[Docker.io]: https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white
[Docker-url]: https://www.docker.com/
