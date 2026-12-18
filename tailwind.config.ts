import type { Config } from 'tailwindcss'

export default (<Config>{
  theme: {
    extend: {
      colors: {
        neon: {
          cyan: '#00fff5',
          magenta: '#ff2a9d',
          green: '#22c55e',
          yellow: '#facc15',
          red: '#f43f5e',
        },
        dark: {
          DEFAULT: '#090d1a',
          surface: '#111831',
          card: '#16213e',
          elevated: '#1d2b53',
          accent: '#0f3460',
        },
      },
      fontFamily: {
        pixel: ['"Press Start 2P"', 'monospace'],
        retro: ['VT323', 'ui-monospace', 'monospace'],
        sans: ['system-ui', '-apple-system', 'BlinkMacSystemFont', '"Segoe UI"', 'sans-serif'],
      },
    },
  },
  plugins: [],
})
