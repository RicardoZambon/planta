import { defineConfig } from 'vite'

/** Puts the server and its one library into one file. The image needs no node_modules. */
export default defineConfig({
  publicDir: false,
  build: { ssr: 'server/main.ts', outDir: 'dist-server', target: 'node24', rollupOptions: { output: { entryFileNames: 'server.mjs' } } },
  ssr: { noExternal: true, external: ['pg-native', 'pg-cloudflare'] },
})
