import { resolve } from 'node:path'
import { defineConfig } from 'vite'

export default defineConfig({
  base: './',
  build: {
    rolldownOptions: {
      input: {
        cities: resolve(import.meta.dirname, 'index.html'),
        melbourne: resolve(import.meta.dirname, 'cities/melbourne/index.html'),
        sydney: resolve(import.meta.dirname, 'cities/sydney/index.html'),
      },
    },
  },
})
