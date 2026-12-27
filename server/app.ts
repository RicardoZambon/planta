import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { FileError, readHome } from '../src/core/file'
import { migrate, usedPhotos } from '../src/core/file'
import { VERSION } from '../src/core/types'
import { Files, ID } from './files'
import { DAYS, newToken, type Store } from './store'

const SESSION_DAYS = 180
const HOME_BYTES = 20e6, FILE_BYTES = 25e6, ALL_FILES = 250e6, DISK = 5e9
const COOKIE = 'planta_session'

export interface Options {
  store: Store
  files: Files
  /** The password that the first person needs, and everybody who forgot theirs. */
  code: string
  /** The files of the app. The page is changed so that it knows its server. */
  site: Map<string, { type: string; body: Buffer }>
  now?: () => Date
}

class Refused extends Error {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}

const N = 1 << 15
let hashing = 0
const waiting: (() => void)[] = []
/** Hashes are slow on purpose. Only two run at once, so that strangers cannot stop the server for the family. */
async function derive(password: string, salt: Buffer, n: number): Promise<Buffer> {
  if (hashing >= 2) {
    if (waiting.length >= 10) throw new Refused(429, 'wait 5')
    await new Promise<void>(ok => waiting.push(ok))
  } else hashing++
  try { return await slow(password, salt, n) } finally { const next = waiting.shift(); if (next) next(); else hashing-- }
}
const slow = (password: string, salt: Buffer, n: number) => new Promise<Buffer>((ok, no) => scrypt(password.normalize('NFKC'), salt, 32, { N: n, r: 8, p: 1, maxmem: 256 * n * 8 }, (e, k) => (e ? no(e) : ok(k))))
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16)
  return `scrypt$${N}$${salt.toString('base64')}$${(await derive(password, salt, N)).toString('base64')}`
}
async function isPassword(password: string, stored: string | null): Promise<boolean> {
  // An unknown name takes as long as a wrong password.
  const [, n, salt, key] = (stored ?? `scrypt$${N}$AAAAAAAAAAAAAAAAAAAAAA==$${'A'.repeat(43)}=`).split('$')
  const want = Buffer.from(key, 'base64')
  return timingSafeEqual(await derive(password, Buffer.from(salt, 'base64'), Number(n)), want) && stored !== null
}
const sha = (s: string) => createHash('sha256').update(s).digest()
const sameText = (a: string, b: string) => timingSafeEqual(sha(a), sha(b))

/**
 * Slows down guesses: after some wrong ones, a wait that doubles up to 15 minutes.
 * A try counts before the password is checked. So many guesses at the same moment do not help.
 */
class Brake {
  private tries = new Map<string, { n: number; until: number }>()
  take(keys: [string, number][], now: number) {
    const wait = Math.max(0, ...keys.map(([k]) => (this.tries.get(k)?.until ?? 0) - now))
    if (wait > 0) throw new Refused(429, `wait ${Math.ceil(wait / 1000)}`)
    if (this.tries.size > 5000) for (const [k, t] of this.tries) if (t.until < now) this.tries.delete(k)
    for (const [k, free] of keys) {
      const n = (this.tries.get(k)?.n ?? 0) + 1
      this.tries.set(k, { n, until: n < free ? 0 : now + Math.min(9e5, 1e4 * 2 ** (n - free)) })
    }
  }
  worked(keys: [string, number][]) { for (const [k] of keys) this.tries.delete(k) }
}

const read = (q: IncomingMessage, limit: number) => new Promise<Buffer>((ok, no) => {
  if (Number(q.headers['content-length'] ?? 0) > limit) { no(new Refused(413, 'too large')); return }
  const parts: Buffer[] = []
  let size = 0
  q.on('data', (b: Buffer) => { size += b.length; if (size > limit) { no(new Refused(413, 'too large')); q.destroy() } else parts.push(b) })
  q.on('end', () => ok(Buffer.concat(parts)))
  q.on('error', no)
})
async function json(q: IncomingMessage, limit = 1e5): Promise<Record<string, unknown>> {
  try {
    const v: unknown = JSON.parse((await read(q, limit)).toString('utf8'))
    if (typeof v === 'object' && v !== null && !Array.isArray(v)) return v as Record<string, unknown>
  } catch (e) { if (e instanceof Refused) throw e }
  throw new Refused(400, 'not json')
}
const text = (v: unknown, what: string, min: number, max: number): string => {
  if (typeof v !== 'string' || v.length < min || v.length > max) throw new Refused(400, what)
  return v
}
/** Names are compared as people read them. "Ana " and "Ana" are one person. */
const personName = (v: unknown) => {
  const n = text(typeof v === 'string' ? v.toWellFormed().normalize('NFKC').replace(/[\s\p{Cc}]+/gu, ' ').trim() : v, 'name', 1, 40)
  // A browser takes these for a folder in an address. Nobody could remove such a person.
  if (n === '.' || n === '..') throw new Refused(400, 'name')
  return n
}

/**
 * Runs once a day. Removed homes go away for good after DAYS.
 * A file goes away when no kept version uses it, and it came in more than DAYS ago.
 */
export async function clean({ store, files, now = () => new Date() }: Pick<Options, 'store' | 'files' | 'now'>): Promise<void> {
  const before = new Date(now().getTime() - DAYS * 864e5)
  for (const id of await store.purge(before)) await files.remove(id)
  const known = new Set(await store.ids())
  for (const id of await files.homes()) {
    await files.sweep(id, before)
    // The files of a home come first. When the home never came, they belong to nobody.
    if (!known.has(id)) for (const f of Object.keys(await files.sizes(id))) if ((await files.added(id, f)) < before) await files.remove(id, f)
  }
  for (const { id } of await store.homes()) {
    const old: string[] = []
    for (const f of Object.keys(await files.sizes(id))) if ((await files.added(id, f)) < before) old.push(f)
    if (!old.length) continue
    const used = new Set<string>()
    for (const { rev } of await store.versions(id)) {
      const v = await store.version(id, rev)
      if (v) for (const f of usedPhotos(readHome(migrate(v.body as Record<string, unknown>, v.version), true))) used.add(f)
    }
    for (const f of old) if (!used.has(f)) await files.remove(id, f)
  }
}

export function createApp({ store, files, code, site, now = () => new Date() }: Options) {
  const brake = new Brake()
  const page = site.get('/index.html')
  if (page) page.body = Buffer.from(page.body.toString('utf8').replace('<meta name="planta-version"', '<meta name="planta-server" content="1" />\n    <meta name="planta-version"'))

  const cookie = (q: IncomingMessage, value: string, days: number) =>
    `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${days * 86400}${q.headers['x-forwarded-proto'] === 'https' ? '; Secure' : ''}`
  const tokenOf = (q: IncomingMessage) => /(?:^|;\s*)planta_session=([\w-]+)/.exec(q.headers.cookie ?? '')?.[1] ?? ''
  const key = (token: string) => sha(token).toString('base64url')
  async function open(q: IncomingMessage, s: ServerResponse, user: string) {
    const token = newToken()
    await store.addSession(key(token), user, new Date(now().getTime() + SESSION_DAYS * 864e5))
    s.setHeader('set-cookie', cookie(q, token, SESSION_DAYS))
  }

  async function api(q: IncomingMessage, s: ServerResponse, path: string[], query: URLSearchParams): Promise<unknown> {
    const method = q.method ?? 'GET', route = `${method} ${path[0]}`
    if (method !== 'GET') {
      // Another page cannot send this header without asking first, and this server never says yes.
      if (q.headers['x-planta'] !== '1') throw new Refused(403, 'header')
      const origin = q.headers.origin
      if (origin && (!URL.canParse(origin) || new URL(origin).host !== q.headers.host)) throw new Refused(403, 'origin')
    }
    const from = q.socket.remoteAddress ?? '', at = now().getTime()
    if (route === 'POST login') {
      const b = await json(q), name = personName(b.name), password = text(b.password, 'password', 1, 200)
      const keys: [string, number][] = [[`from ${from}`, 20], [`name ${from} ${name}`, 5]]
      brake.take(keys, at)
      if (!(await isPassword(password, await store.password(name)))) throw new Refused(401, 'wrong')
      brake.worked(keys)
      await open(q, s, name)
      return { user: name }
    }
    const token = tokenOf(q), user = token ? await store.session(key(token), now()) : null
    if (route === 'GET me') return { user, first: !user && !(await store.users()).length, version: VERSION }
    if (route === 'POST people') {
      const b = await json(q), name = personName(b.name), password = text(b.password, 'password', 8, 200)
      const typed = typeof b.code === 'string' ? b.code.trim() : '', keys: [string, number][] = [[`code ${from}`, 5]]
      if (typed) {
        brake.take(keys, at)
        if (!code || !sameText(typed, code)) throw new Refused(401, 'code')
        brake.worked(keys)
      } else if (!user) throw new Refused(401, 'code')
      // Who is inside can add a person or change their own password. The code can also replace a forgotten one.
      const replace = !!typed || name === user
      if (!(await store.setUser(name, await hashPassword(password), replace))) throw new Refused(409, 'name')
      if (replace) { await store.removeSessions(name); await open(q, s, name) } else if (!user) await open(q, s, name)
      return { user: replace ? name : user }
    }
    if (route === 'POST logout') {
      if (token) await store.removeSession(key(token))
      s.setHeader('set-cookie', cookie(q, '', 0))
      return {}
    }

    if (!user) throw new Refused(401, 'login')
    if (route === 'GET people') return store.users()
    if (route === 'DELETE people') { const name = personName(path[1]); if (name === user) throw new Refused(400, 'self'); await store.removeUser(name); return {} }
    if (path[0] !== 'homes') throw new Refused(404, 'path')
    if (path.length === 1 && method === 'GET') return store.homes()
    const id = path[1], part = path[2], item = path[3]
    if (!ID.test(id) || (part === 'files' && item !== undefined && !ID.test(item))) throw new Refused(400, 'id')

    if (part === undefined) {
      if (method === 'GET') {
        const h = await store.home(id)
        if (!h) throw new Refused(404, 'home')
        const { body, version, ...head } = h
        if (query.get('have') === h.tag) return { ...head, same: true, known: true }
        // The device asks about the last version that it had, and about those that it sent without getting an answer.
        const base = query.get('base') ?? '', sent = (query.get('sent') ?? '').split(' ').filter(Boolean).slice(-5).reverse()
        /** The newest one that arrived. */
        const latest = async () => { for (const t of sent) if (await store.hasTag(id, t)) return t; return null }
        return { ...head, known: base !== '' && (await store.hasTag(id, base)), arrived: await latest(), version, home: body }
      }
      if (method === 'PUT') {
        const b = await json(q, HOME_BYTES)
        // An old page would drop what it does not know.
        if (b.version !== VERSION) throw new Refused(426, 'version')
        let home: ReturnType<typeof readHome>
        try { home = readHome(b.home) } catch (e) { if (e instanceof FileError) throw new Refused(400, `home ${e.where}`); throw e }
        if (home.id !== id || typeof b.was !== 'string' || typeof b.tag !== 'string' || !ID.test(b.tag)) throw new Refused(400, 'id')
        const saved = await store.saveHome(id, b.was, b.tag, { name: home.name.toWellFormed().replaceAll('\0', ''), version: VERSION, body: home, by: user })
        if (!saved) throw new Refused(409, 'rev')
        return saved
      }
      if (method === 'DELETE') { await store.removeHome(id); return {} }
    }
    if (part === 'versions' && method === 'GET') {
      if (item === undefined) return store.versions(id)
      const v = await store.version(id, Number(item))
      if (!v) throw new Refused(404, 'version')
      return { version: v.version, home: v.body }
    }
    if (part === 'files') {
      if (item === undefined && method === 'GET') return files.sizes(id)
      if (method === 'GET') {
        const f = await files.read(id, item)
        if (!f) throw new Refused(404, 'file')
        // The browser must never show it as a page. The app knows what kind of file it is.
        s.setHeader('content-disposition', 'attachment')
        return f
      }
      if (method === 'PUT') {
        const all = await files.sizes(id)
        if (item in all) { await read(q, FILE_BYTES); return {} }
        const room = Math.min(ALL_FILES - Object.values(all).reduce((n, x) => n + x, 0), DISK - (await files.total()))
        if (Number(q.headers['content-length'] ?? 0) > room) throw new Refused(413, 'full')
        const data = await read(q, FILE_BYTES)
        if (!data.length) throw new Refused(400, 'empty')
        if (data.length > room) throw new Refused(413, 'full')
        await files.write(id, item, data)
        return {}
      }
    }
    throw new Refused(404, 'path')
  }

  return async function handle(q: IncomingMessage, s: ServerResponse): Promise<void> {
    s.setHeader('x-content-type-options', 'nosniff')
    s.setHeader('referrer-policy', 'no-referrer')
    s.setHeader('x-frame-options', 'DENY')
    s.setHeader('cross-origin-resource-policy', 'same-origin')
    try {
      const url = new URL(q.url ?? '/', 'http://planta')
      if (url.pathname === '/health') { await store.ping(); s.end('ok'); return }
      if (url.pathname.startsWith('/api/')) {
        s.setHeader('cache-control', 'no-store')
        const out = await api(q, s, url.pathname.slice(5).split('/').map(decodeURIComponent), url.searchParams)
        if (Buffer.isBuffer(out)) { s.setHeader('content-type', 'application/octet-stream'); s.end(out); return }
        s.setHeader('content-type', 'application/json; charset=utf-8')
        s.end(JSON.stringify(out))
        return
      }
      const f = site.get(url.pathname === '/' ? '/index.html' : url.pathname)
      if (!f || (q.method !== 'GET' && q.method !== 'HEAD')) throw new Refused(404, 'path')
      s.setHeader('content-type', f.type)
      s.setHeader('cache-control', 'no-cache')
      s.end(q.method === 'HEAD' ? undefined : f.body)
    } catch (e) {
      const status = e instanceof Refused ? e.status : e instanceof URIError || (e as Error).message === 'not an id' ? 400 : 500
      // The log never holds data of the home.
      if (status === 500) console.error(q.method, (e as Error).message)
      if (s.headersSent) { s.end(); return }
      s.statusCode = status
      s.setHeader('content-type', 'application/json; charset=utf-8')
      if (status === 413) s.setHeader('connection', 'close')
      s.end(JSON.stringify({ error: e instanceof Refused ? e.message : 'server' }))
    }
  }
}
