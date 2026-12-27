import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import vue from '@vitejs/plugin-vue'
import { viteSingleFile } from 'vite-plugin-singlefile'
import { defineConfig, type Plugin } from 'vitest/config'

/** Writes the version into the page and into the offline worker, so that both always belong together. */
const offline = (): Plugin => ({
  name: 'planta-offline', apply: 'build', enforce: 'post',
  closeBundle() {
    const page = readFileSync('dist/index.html', 'utf8'), mark = 'name="planta-version" content="dev"'
    const worker = readFileSync('scripts/sw.js', 'utf8'), manifest = readFileSync('public/manifest.webmanifest', 'utf8')
    if (!page.includes(mark)) throw new Error('the page has no place for the version')
    const version = createHash('sha256').update(page + worker + manifest).digest('hex').slice(0, 12)
    writeFileSync('dist/index.html', page.replace(mark, `name="planta-version" content="${version}"`))
    writeFileSync('dist/sw.js', worker.replace('__VERSION__', version))
  },
})

export default defineConfig({
  plugins: [vue(), viteSingleFile(), offline()],
  define: { __APP_VERSION__: JSON.stringify(JSON.parse(readFileSync('package.json', 'utf8')).version) },
  build: { target: 'es2022', chunkSizeWarningLimit: 2000 },
  test: { include: ['tests/**/*.test.ts'], environment: 'node', testTimeout: 60000 },
})
