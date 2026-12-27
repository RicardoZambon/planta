import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { createApp } from '../server/app.ts'
import { Files } from '../server/files.ts'
import { MemoryStore } from '../server/store.ts'
import type { Base, Bases } from '../src/ui/shared.ts'
import { MemoryStorage } from '../src/core/storage.ts'

// Two devices and one real server in this process. Only the browser storage is replaced.
const h = vi.hoisted(() => ({ store: null as any, kept: new Map<string, string>() }))
vi.mock('../src/core/storage', async original => ({ ...(await original<typeof import('../src/core/storage.ts')>()), BrowserStorage: { open: async () => h.store } }))
const doc = { hidden: true, activeElement: null, createElement: () => ({}), documentElement: { lang: '' }, addEventListener: () => {} }
vi.stubGlobal('document', doc)
vi.stubGlobal('window', { addEventListener: () => {}, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) })
vi.stubGlobal('localStorage', { getItem: (k: string) => h.kept.get(k) ?? null, setItem: (k: string, v: string) => h.kept.set(k, v), removeItem: (k: string) => h.kept.delete(k) })
vi.stubGlobal('confirm', () => true)

class Rows implements Bases {
  rows = new Map<string, string>()
  async load(id: string) { const r = this.rows.get(id); return r ? (JSON.parse(r) as Base) : null }
  async save(b: Base) { this.rows.set(b.id, JSON.stringify(b)) }
  async remove(id: string) { this.rows.delete(id) }
  async ids() { return [...this.rows.keys()] }
}
type App = typeof import('../src/ui/app.ts'); type Shared = typeof import('../src/ui/shared.ts')
interface Device { app: App; s: Shared; store: MemoryStorage; bases: Rows; kept: Map<string, string>; jar: { cookie: string }; round: () => Promise<void> }
let server: Server, dir: string, url = '', online = true, down: ((path: string, method: string) => boolean) | null = null, active: Device['jar'] = { cookie: '' }
const real = globalThis.fetch
vi.stubGlobal('fetch', async (to: string, o: RequestInit & { method: string }) => {
  if (!online) throw new TypeError('offline')
  const jar = active, r = await real(to, { ...o, headers: { ...(o.headers as Record<string, string>), cookie: jar.cookie } })
  const c = r.headers.get('set-cookie'); if (c) jar.cookie = c.split(';')[0]
  // The server did its work, but the answer never arrives.
  if (down?.(to, o.method)) { down = null; throw new TypeError('broken') }
  return r
})
beforeAll(async () => { dir = await mkdtemp(join(tmpdir(), 'planta-')) })
afterAll(async () => { server.close(); await rm(dir, { recursive: true, force: true }) })

/** Opens the page on a device. The same store and bases mean the same device, opened again. */
async function open(d?: Device): Promise<Device> {
  const store = d?.store ?? new MemoryStorage(), bases = d?.bases ?? new Rows(), kept = d?.kept ?? new Map<string, string>(), jar = d?.jar ?? { cookie: '' }
  h.store = store; h.kept = kept; active = jar
  vi.resetModules()
  const app = await import('../src/ui/app.ts'), s = await import('../src/ui/shared.ts')
  await app.start(); await s.startShared({ root: `${url}/`, bases })
  await vi.waitFor(() => expect(s.shared.user !== null || s.shared.state !== 'ok' || s.shared.first).toBe(true))
  const me: Device = { app, s, store, bases, kept, jar, round: async () => { h.kept = kept; active = jar; await s.syncNow() } }
  return me
}
const on = (d: Device) => { h.kept = d.kept; active = d.jar; return d }
let pc: Device, phone: Device
beforeEach(async () => {
  online = true; down = null
  server?.close()
  const app = createApp({ store: new MemoryStore(), files: new Files(await mkdtemp(join(dir, 'f'))), code: 'the-setup-code', site: new Map() })
  server = createServer((q, r) => void app(q, r)); await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  pc = await open()
  expect(await pc.s.enroll('Ana', 'password-one', 'the-setup-code')).toBe(true); await pc.s.addPerson('Bia', 'password-two')
  await pc.app.createHome('demo'); pc.app.ui.ready = true
  expect(await pc.s.shareHome()).toBe(true)
  phone = await open()
  await phone.s.login('Bia', 'password-two'); expect(await phone.s.openShared(pc.app.home.value.id)).toBe(true)
})
const thing = (d: Device, i = 0) => d.app.home.value.things[i]

it('brings the home to the phone, and changes go both ways', async () => {
  expect(phone.app.home.value.name).toBe(pc.app.home.value.name); expect(phone.s.isShared.value).toBe(true)
  on(phone); phone.app.edit(x => { x.things[0].name = 'Do celular' }); expect(phone.s.shared.unsent).toBe(true); await phone.round(); expect(phone.s.shared.unsent).toBe(false)
  on(pc); pc.app.edit(x => { x.things[1].name = 'Do computador' }); await pc.round(); expect(thing(pc).name).toBe('Do celular')
  await phone.round(); expect(thing(phone, 1).name).toBe('Do computador'); expect(phone.app.home.value.clashes).toEqual([])
  // Nothing changed since. So nothing new is saved on the server.
  const rev = (await phone.bases.load(phone.app.home.value.id))!.rev
  await pc.round(); await phone.round(); await pc.round(); expect((await pc.bases.load(pc.app.home.value.id))!.rev).toBe(rev)
})
it('works without a connection, says how old the copy is, and joins later', async () => {
  online = false
  on(phone); phone.app.edit(x => { x.floors[0].routes.push({ ...JSON.parse(JSON.stringify(x.floors[0].routes[0])), id: 'novo', name: 'Cano novo' }) }); await phone.round()
  expect(phone.s.shared.state).toBe('offline'); expect(phone.s.shared.unsent).toBe(true); phone.s.shared.now = Date.now() + 864e5; expect(phone.s.isOld.value).toBe(true)
  // The page closes and opens again, still without a connection.
  await phone.app.saveNow(); phone = await open(phone); phone.app.ui.ready = true
  expect(phone.app.floor.value.routes.some(r => r.id === 'novo')).toBe(true); expect(phone.s.shared.checked).toBeGreaterThan(0); await vi.waitFor(() => expect(phone.s.shared.unsent).toBe(true))
  on(pc); pc.app.edit(x => { x.name = 'Outro nome' })
  online = true; await pc.round(); await phone.round(); await pc.round()
  expect(pc.app.floor.value.routes.some(r => r.id === 'novo')).toBe(true); expect(phone.app.home.value.name).toBe('Outro nome')
})
it('shows both versions when two people changed the same thing, and the choice reaches both', async () => {
  on(pc); pc.app.edit(x => { x.things[0].name = 'A' }); on(phone); phone.app.edit(x => { x.things[0].name = 'B' })
  await pc.round(); await phone.round(); await pc.round()
  for (const d of [pc, phone]) { expect(thing(d).name).toBe('A'); expect(d.app.home.value.clashes).toHaveLength(1); expect(d.app.home.value.clashes[0]).toMatchObject({ by: 'Bia', fields: ['name'] }) }
  const { settle } = await import('../src/core/join.ts')
  on(pc); pc.app.edit(x => settle(x, x.clashes[0].id, 'other')); await pc.round(); await phone.round()
  for (const d of [pc, phone]) { expect(thing(d).name).toBe('B'); expect(d.app.home.value.clashes).toEqual([]) }
})
it('does not lose or double anything when the answer of the server gets lost', async () => {
  on(pc); pc.app.edit(x => { x.things[0].name = 'A' }); await pc.round()
  on(phone); phone.app.edit(x => { x.things[0].name = 'B'; x.things.push({ ...x.things[1], id: 'extra', loans: [] }) })
  down = (_p, m) => m === 'PUT'; await phone.round(); expect(phone.s.shared.state).toBe('offline')
  await phone.round(); await pc.round()
  for (const d of [pc, phone]) { expect(d.app.home.value.clashes).toHaveLength(1); expect(d.app.home.value.things.filter(t => t.id === 'extra')).toHaveLength(1) }
})
it('keeps an edit that a person makes while a round runs', async () => {
  on(phone); phone.app.edit(x => { x.things[0].name = 'Do celular' }); await phone.round()
  on(pc); const run = pc.round(); pc.app.edit(x => { x.things[1].name = 'Durante' }); await run; await pc.round(); await phone.round()
  for (const d of [pc, phone]) { expect(thing(d).name).toBe('Do celular'); expect(thing(d, 1).name).toBe('Durante') }
})
it('joins two tabs of one device, and an old tab never takes back newer work', async () => {
  await pc.app.saveNow()
  const tab = await open(pc); tab.app.ui.ready = true
  on(pc); pc.app.edit(x => { x.things[0].name = 'Aba 1' }); await pc.round()
  // The second tab still shows the old copy, but the base of the device is already the new one.
  await tab.round(); expect(thing(tab).name).toBe('Aba 1')
  pc.app.edit(x => { x.things[1].name = 'Aba 1 de novo' }); tab.app.edit(x => { x.things[2].name = 'Aba 2' }); await pc.app.saveNow(); await tab.app.saveNow(); expect(tab.app.ui.save).toBe('conflict')
  await tab.round(); await pc.round(); await phone.round()
  for (const d of [pc, tab, phone]) { expect([0, 1, 2].map(i => thing(d, i).name)).toEqual(['Aba 1', 'Aba 1 de novo', 'Aba 2']); expect(d.app.ui.save).toBe('saved') }
})
it('does not count a copy as sent when the device could not store it', async () => {
  on(pc); pc.app.edit(x => { x.things[0].name = 'Do computador' }); await pc.round()
  const save = phone.store.save.bind(phone.store); on(phone)
  phone.store.save = async () => { throw new Error('full') }
  await phone.round(); expect(phone.app.ui.save).toBe('error')
  // The page closes. The next one starts from the old copy, and must not take it for a change.
  phone.store.save = save; phone = await open(phone); phone.app.ui.ready = true; await phone.round(); await pc.round()
  for (const d of [pc, phone]) expect(thing(d).name).toBe('Do computador')
})
it('carries photos, and stops at a home that is gone from the server', async () => {
  const id = pc.app.home.value.id
  on(pc); await pc.app.storeFile(id, 'foto', new Blob(['data'], { type: 'image/png' }))
  pc.app.edit(x => { x.photos.push({ id: 'foto', name: '', mime: 'image/png', w: 1, h: 1, added: '' }); x.things[0].photos.push('foto') })
  await pc.round(); await phone.round()
  const b = await phone.store.getPhoto(id, 'foto'); expect(await b!.text()).toBe('data'); expect(b!.type).toBe('image/png')
  on(pc); await pc.s.removeShared(id); expect(pc.s.isShared.value).toBe(false)
  await phone.round(); expect(phone.s.shared.state).toBe('gone'); expect(thing(phone).photos).toContain('foto')
})
it('asks for the login again, and deletes from the device only what the server has', async () => {
  phone.jar.cookie = ''; on(phone); phone.app.edit(x => { x.name = 'Espera' }); await phone.round(); expect(phone.s.shared.state).toBe('login')
  await phone.s.logout(true); expect(phone.app.home.value.name).toBe('Espera'); expect(await phone.store.list()).toHaveLength(1)
  await phone.s.login('Bia', 'password-two'); await phone.round(); await phone.s.logout(true); expect(await phone.store.list()).toHaveLength(0); expect(phone.app.ui.ready).toBe(false)
  await pc.round(); expect(pc.app.home.value.name).toBe('Espera')
})
