import { readFileSync, readdirSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join } from 'node:path'
import { clean, createApp } from './app'
import { Files } from './files'
import { PostgresStore } from './postgres'
import { MemoryStore, type Store } from './store'

const env = process.env, port = Number(env.PORT ?? 8080)
if (process.argv.includes('--health')) {
  const r = await fetch(`http://127.0.0.1:${port}/health`).catch(() => null)
  process.exit(r?.ok ? 0 : 1)
}
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }
const dir = env.PLANTA_SITE ?? 'dist'
const site = new Map(readdirSync(dir).filter(f => TYPES[extname(f)]).map(f => [`/${f}`, { type: TYPES[extname(f)], body: readFileSync(join(dir, f)) }]))
const code = env.PLANTA_CODE ?? ''
if (code.length < 8) { console.error('Set PLANTA_CODE. The first person needs it to make an account. It must have 8 letters or more.'); process.exit(1) }

let store: Store
if (env.PLANTA_MEMORY === '1') { store = new MemoryStore(); console.log('No database. Everything is lost when the server stops.') }
else store = new PostgresStore({ host: env.DB_HOST ?? 'postgresql', port: Number(env.DB_PORT ?? 5432), database: env.DB_NAME ?? 'planta', user: env.DB_USER ?? 'planta', password: env.DB_PASSWORD })

// The database can start later than this server.
for (let wait = 1; ; wait = Math.min(30, wait * 2)) {
  try { await store.prepare(); break } catch (e) {
    console.error(`The database does not answer: ${(e as Error).message}. Next try in ${wait} s. The README shows how to make the database.`)
    await new Promise(r => setTimeout(r, wait * 1000))
  }
}
const files = new Files(env.PLANTA_FILES ?? '/data/files')
const app = createApp({ store, files, code, site })
const tidy = () => void clean({ store, files }).catch(e => console.error(`Cleaning failed: ${(e as Error).message}`))
setInterval(tidy, 864e5).unref(); setTimeout(tidy, 6e4).unref()
const server = createServer((q, s) => void app(q, s)).listen(port, () => console.log(`Planta listens on port ${port}`))
for (const sign of ['SIGTERM', 'SIGINT'] as const) process.on(sign, () => { server.close(() => process.exit(0)); server.closeIdleConnections(); setTimeout(() => process.exit(0), 5000).unref() })
