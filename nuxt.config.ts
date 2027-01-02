const defaultSavesDir = import.meta.dev ? 'local/saves' : 'data/saves'
const defaultBiosDir = import.meta.dev ? 'local/bios' : 'data/bios'

export default defineNuxtConfig({
  extends: ['@nlabrazi/nuxt-layer'],
  compatibilityDate: '2026-04-22',
  devtools: { enabled: true },
  modules: ['@nuxtjs/tailwindcss'],
  postcss: {
    plugins: {
      'tailwindcss/nesting': false,
    },
  },
  runtimeConfig: {
    health: {
      service: 'games-lab',
    },
    savesDir: defaultSavesDir,
    biosDir: defaultBiosDir,
    syncPassword: '',
    sessionSecret: '',
    igdbClientId: '',
    igdbClientSecret: '',
    public: {
      umami: {
        websiteId: '1477bf65-b3e0-48dd-9e06-ac9bdc3a8f04',
        domains: 'games-lab.nabster.dev',
      },
      site: {
        name: 'Games Lab',
        url: 'https://games-lab.nabster.dev',
        description:
          'Hub rétro-gaming BYOR dans le navigateur (consoles & MS-DOS) avec saves cloud',
      },
      jsDosScriptUrl: 'https://v8.js-dos.com/latest/js-dos.js',
      jsDosStyleUrl: 'https://v8.js-dos.com/latest/js-dos.css',
      jsDosPathPrefix: 'https://v8.js-dos.com/latest/emulators/',
      libretroCoresBaseUrl: '',
    },
  },
  css: ['~/assets/css/base.css'],
  app: {
    head: {
      htmlAttrs: {
        lang: 'fr',
      },
      title: 'Games Lab — Hub Rétro-Gaming',
      meta: [
        { charset: 'utf-8' },
        {
          name: 'viewport',
          content: 'width=device-width, initial-scale=1.0, viewport-fit=cover',
        },
        { name: 'theme-color', content: '#0a0f1f' },
        { name: 'apple-mobile-web-app-capable', content: 'yes' },
        { name: 'apple-mobile-web-app-status-bar-style', content: 'black-translucent' },
        { name: 'apple-mobile-web-app-title', content: 'Games Lab' },
        { name: 'mobile-web-app-capable', content: 'yes' },
        {
          key: 'description',
          name: 'description',
          content:
            'Hub rétro-gaming BYOR dans le navigateur : 17 systèmes (consoles 8/16/32-bit, PS1, Arcade, Commodore Amiga & MS-DOS).',
        },
      ],
      link: [
        { rel: 'icon', type: 'image/x-icon', href: '/favicon.ico' },
        { rel: 'apple-touch-icon', href: '/favicon.ico' },
        { rel: 'manifest', href: '/manifest.webmanifest' },
        { rel: 'preconnect', href: 'https://fonts.googleapis.com' },
        { rel: 'preconnect', href: 'https://fonts.gstatic.com', crossorigin: '' },
        {
          rel: 'stylesheet',
          href: 'https://fonts.googleapis.com/css2?family=Press+Start+2P&family=VT323&display=swap',
        },
      ],
    },
  },
})
