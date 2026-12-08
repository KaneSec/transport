import { resolve } from 'node:path'
import { defineConfig } from 'vite'

const root = resolve(import.meta.dirname, 'src')

export default defineConfig({
  root,
  base: './',
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    rolldownOptions: {
      input: {
        cities: resolve(root, 'index.html'),
        melbourne: resolve(root, 'cities/melbourne/index.html'),
        sydney: resolve(root, 'cities/sydney/index.html'),
      },
    },
  },
})
