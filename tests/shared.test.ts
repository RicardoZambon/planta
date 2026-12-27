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
const doc = { hidden: true, activeElement: null as unknown, createElement: () => ({}), documentElement: { lang: '' }, addEventListener: (t: string, f: () => void) => { if (t === 'input') inputs.push(f) } }
const inputs: (() => void)[] = []
vi.stubGlobal('document', doc)
const pointers: [string, (e: unknown) => void][] = []
const press = (type: string) => { for (const [t, f] of pointers) if (t === type) f({ pointerId: 1, pointerType: 'mouse', buttons: 1 }) }
vi.stubGlobal('window', { addEventListener: (t: string, f: (e: unknown) => void) => { pointers.push([t, f]) }, setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) })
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
/** Runs before a request, for things that a person does during a round. */
let hook: ((path: string, method: string) => unknown) | null = null
let ms: MemoryStore, files: Files
let server: Server, dir: string, url = '', online = true, down: ((path: string, method: string) => boolean) | null = null, active: Device['jar'] = { cookie: '' }
const real = globalThis.fetch
vi.stubGlobal('fetch', async (to: string, o: RequestInit & { method: string }) => {
  if (!online) throw new TypeError('offline')
  const jar = active; await hook?.(to, o.method)
  const r = await real(to, { ...o, headers: { ...(o.headers as Record<string, string>), cookie: jar.cookie } })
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
  online = true; down = null; hook = null; doc.activeElement = null
  server?.close()
  ms = new MemoryStore(); files = new Files(await mkdtemp(join(dir, 'f')))
  const app = createApp({ store: ms, files, code: 'the-setup-code', site: new Map() })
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
  const { tag } = (await phone.bases.load(phone.app.home.value.id))!
  await pc.round(); await phone.round(); await pc.round(); expect((await pc.bases.load(pc.app.home.value.id))!.tag).toBe(tag)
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

// --- Cases that a review found. Each of them once lost something. ---

const pipe = (d: Device, id: string) => { on(d); d.app.edit(x => { x.floors[0].routes.push({ ...JSON.parse(JSON.stringify(x.floors[0].routes[0])), id, name: id }) }) }
const has = (d: Device, id: string) => d.app.home.value.floors[0].routes.some(r => r.id === id)
const onServer = async (id: string) => JSON.stringify((await ms.home(id))?.body)
const chair = (d: Device) => d.app.home.value.floors.find(f => f.furniture.length)!.furniture[0]
const during = (f: () => unknown, match = 'have=') => { hook = (u, m) => { if (m !== 'GET' || !u.includes(match)) return null; hook = null; return f() } }
const photo = (d: Device) => { d.app.edit(x => { x.photos.push({ id: 'foto', name: '', mime: 'image/png', w: 1, h: 1, added: '' }); x.things[0].photos.push('foto') }) }
const inner = () => ms as unknown as { rows: Map<string, unknown[]>; tags: Map<string, Set<string>> }

it('brings back newer work when an old copy goes to the server again', async () => {
  const id = pc.app.home.value.id
  pipe(phone, 'PIPE'); await phone.round(); await ms.removeHome(id)
  on(pc); await pc.round(); expect(pc.s.shared.state).toBe('gone'); await pc.s.shareHome()
  await phone.round(); await pc.round(); expect([has(phone, 'PIPE'), has(pc, 'PIPE'), pc.app.home.value.clashes.length]).toEqual([true, true, 0])
})
it('loses nothing when the database goes back to a backup', async () => {
  const id = pc.app.home.value.id, rows = [...inner().rows.get(id)!], tags = new Set(inner().tags.get(id))
  const back = () => { inner().rows.set(id, [...rows]); inner().tags.set(id, new Set(tags)) }
  pipe(phone, 'PIPE'); await phone.round(); await pc.round(); back()
  await phone.round(); expect(has(phone, 'PIPE')).toBe(true); expect(await onServer(id)).toContain('PIPE')
  // The same count, but other content.
  back(); on(phone); phone.app.edit(x => { x.name = 'n' }); await phone.round(); back()
  pipe(pc, 'PIPE2'); await pc.round(); await phone.round(); await pc.round()
  for (const d of [pc, phone]) { expect(has(d, 'PIPE')).toBe(true); expect(has(d, 'PIPE2')).toBe(true) }
})
it('sends all homes before it deletes one from the device', async () => {
  const a = pc.app.home.value.id
  on(pc); await pc.app.createHome('demo'); await pc.s.shareHome(); const b = pc.app.home.value.id
  online = false; pipe(pc, 'PIPE'); await pc.round(); await pc.app.switchHome(a)
  await pc.s.logout(true); expect(await pc.store.list()).toHaveLength(2)
  online = true; await pc.app.switchHome(a); await pc.round(); await pc.s.logout(true)
  expect(await pc.store.list()).toHaveLength(0); expect(await onServer(b)).toContain('PIPE')
})
it('does not send a drag that is not finished, and waits with new things until it ends', async () => {
  on(pc); const x = chair(pc).x; pc.app.edit(h => { h.things[0].name = 'q' })
  during(() => pc.app.preview(() => { chair(pc).x += 500 })); await pc.round(); pc.app.cancelPreview(); expect(chair(pc).x).toBe(x)
  await pc.round(); await phone.round(); expect([chair(pc).x, chair(phone).x]).toEqual([x, x])
  on(pc); pc.app.edit(h => { h.things[0].name = 'r' })
  during(() => pc.app.preview(() => { chair(pc).x = x + 50 })); await pc.round(); pc.app.preview(() => { chair(pc).x = x + 200 }); pc.app.commit()
  await pc.round(); await phone.round(); expect([chair(pc).x, chair(phone).x]).toEqual([x + 200, x + 200]); expect(pc.app.home.value.clashes).toEqual([])
})
it('keeps the home as it is while a person types or presses', async () => {
  pipe(phone, 'PIPE'); await phone.round(); on(pc)
  during(() => { doc.activeElement = { closest: () => ({}) }; for (const f of inputs) f() })
  await pc.round(); expect(has(pc, 'PIPE')).toBe(false); doc.activeElement = null; await pc.round(); expect(has(pc, 'PIPE')).toBe(true)
  pipe(phone, 'PIPE2'); await phone.round(); on(pc)
  during(() => press('pointerdown')); await pc.round(); expect(has(pc, 'PIPE2')).toBe(false); press('pointerup'); await pc.round(); expect(has(pc, 'PIPE2')).toBe(true)
})
it('sends the photos of a home that closed during the round, and the home when the server is full', async () => {
  const a = pc.app.home.value.id; on(pc); await pc.app.createHome('empty', 'other'); const b = pc.app.home.value.id; await pc.app.switchHome(a); await pc.round()
  await pc.app.storeFile(a, 'foto', new Blob(['data'], { type: 'image/png' })); photo(pc)
  during(() => pc.app.switchHome(b), '/files'); await pc.round(); await pc.app.switchHome(a); await pc.round(); await pc.round(); expect(await files.sizes(a)).toEqual({ foto: 4 })
})
it('goes on with the home when the server has no space for files', async () => {
  const id = pc.app.home.value.id, sizes = files.sizes.bind(files)
  pipe(phone, 'PHONE'); await phone.round(); on(pc); await pc.app.storeFile(id, 'foto', new Blob(['data'])); photo(pc); pipe(pc, 'PC')
  files.sizes = async () => ({ big: 250e6 }); await pc.round(); expect(pc.s.shared.state).toBe('full'); expect(has(pc, 'PHONE')).toBe(true); expect(await onServer(id)).toContain('"PC"')
  await pc.s.logout(true); expect(await pc.store.list()).toHaveLength(1); files.sizes = sizes
})
it('does not show the age of one home for another', async () => {
  const a = pc.app.home.value.id; on(pc); await pc.app.createHome('demo'); await pc.s.shareHome(); const b = pc.app.home.value.id
  await pc.app.switchHome(a); await pc.round(); const old = Date.now() - 5 * 864e5; pc.kept.set(`planta.checked.${b}`, String(old))
  pc.app.edit(x => { x.name = 'zz' }); const save = pc.bases.save.bind(pc.bases)
  pc.bases.save = async x => { await save(x); if (x.exact) { pc.bases.save = save; await pc.app.openHome(b); online = false } }
  await pc.round(); expect(pc.app.home.value.id).toBe(b); expect(pc.s.shared.checked).toBe(old)
})
it('goes on when two people put two boxes into each other', async () => {
  on(pc); pc.app.edit(x => { const f = x.floors.flatMap(q => q.furniture)[0]; for (const id of ['P1', 'P2']) x.places.push({ id, kind: 'box', name: id, parent: { t: 'furniture', id: f.id }, col: 0, height: null, order: 0, photos: [] }) }); await pc.round(); await phone.round()
  const into = (d: Device, a: string, b: string) => { on(d); d.app.edit(x => { x.places.find(p => p.id === a)!.parent = { t: 'place', id: b } }) }
  into(pc, 'P1', 'P2'); await pc.round(); into(phone, 'P2', 'P1'); await phone.round(); expect(phone.s.shared.state).toBe('ok'); expect(phone.app.home.value.clashes).toHaveLength(1)
  // Bia's version cannot come in as long as P1 is in P2. It stays in the list.
  const { settle } = await import('../src/core/join.ts'), [c] = phone.app.home.value.clashes
  expect(phone.app.edit(x => settle(x, c.id, 'other')).done).toBe(false); expect(phone.app.home.value.clashes).toHaveLength(1)
  phone.app.edit(x => { const f = x.floors.flatMap(q => q.furniture)[0]; x.places.find(p => p.id === 'P1')!.parent = { t: 'furniture', id: f.id } }); expect(phone.app.edit(x => settle(x, c.id, 'other')).done).toBe(true)
  await phone.round(); await pc.round(); expect(pc.app.home.value.places.find(p => p.id === 'P2')!.parent.id).toBe('P1')
})
it('makes no clash with yourself after a lost answer', async () => {
  on(phone); phone.app.edit(x => { x.things[0].name = 'one' }); down = (_p, m) => m === 'PUT'; await phone.round()
  phone.app.edit(x => { x.things[0].name = 'two' }); await phone.round(); await pc.round()
  for (const d of [pc, phone]) { expect(thing(d).name).toBe('two'); expect(d.app.home.value.clashes).toEqual([]) }
})

for (const second of ['lost', 'refused', 'late'] as const) it(`keeps a pipe that came back with undo after two broken answers (${second})`, async () => {
  const { id } = pc.app.home.value
  pipe(phone, 'PIPE'); await phone.round(); await pc.round()
  const before = { rows: [...inner().rows.get(id)!], tags: new Set(inner().tags.get(id)) }
  on(phone); phone.app.edit(x => { x.floors[0].routes = x.floors[0].routes.filter(r => r.id !== 'PIPE') })
  down = (_p, m) => m === 'PUT'; await phone.round()
  const after = { rows: [...inner().rows.get(id)!], tags: new Set(inner().tags.get(id)) }
  phone.app.undo(); expect(has(phone, 'PIPE')).toBe(true)
  // 'late': the first copy arrives at the server only after the second try.
  if (second === 'late') { inner().rows.set(id, before.rows); inner().tags.set(id, before.tags) }
  if (second === 'refused') hook = async (_u, m) => { if (m !== 'PUT') return; hook = null; const h0 = (await ms.home(id))!; await ms.saveHome(id, h0.tag, 'faster', { name: 'n', version: h0.version, body: { ...(h0.body as object), name: 'faster' }, by: 'Ana' }) }
  else hook = (_u, m) => { if (m === 'PUT') { hook = null; throw new TypeError('broken') } }
  await phone.round()
  if (second === 'late') { inner().rows.set(id, after.rows); inner().tags.set(id, after.tags) }
  await phone.round(); await phone.round(); await pc.round()
  expect([has(phone, 'PIPE'), has(pc, 'PIPE')]).toEqual([true, true]); expect(phone.s.shared.state).toBe('ok')
})
it('keeps a file that somebody opens during a round', async () => {
  on(pc); await pc.app.saveNow(); const f = JSON.parse(JSON.stringify(pc.app.home.value)); f.floors[0].routes.push({ ...JSON.parse(JSON.stringify(f.floors[0].routes[0])), id: 'FILE' })
  pipe(phone, 'PHONE'); await phone.round(); on(pc); pc.app.edit(x => { x.name = 'x' }); await pc.app.saveNow()
  hook = async (_u, m) => { if (m === 'PUT') { hook = null; expect(await pc.app.acceptFile({ home: f, photos: new Map(), from: 4, exported: '' }, false)).toBe(true) } }
  await pc.round(); expect(has(pc, 'FILE')).toBe(true); await pc.round(); await phone.round()
  for (const d of [pc, phone]) expect([has(d, 'FILE'), has(d, 'PHONE')]).toEqual([true, true])
})
it('sends the home when the server cannot store a photo', async () => {
  const { id } = pc.app.home.value; on(pc); await pc.app.storeFile(id, 'foto', new Blob(['data']))
  pc.app.edit(x => { x.photos.push({ id: 'foto', name: '', mime: 'image/png', w: 1, h: 1, added: '' }); x.things[0].photos.push('foto') }); pipe(pc, 'PIPE')
  files.write = async () => { throw Object.assign(new Error('no space left'), { code: 'ENOSPC' }) }
  await pc.round(); expect(pc.s.shared.state).toBe('full'); await phone.round(); expect(has(phone, 'PIPE')).toBe(true)
})
it('tells a view that the home of its press is not the home now', async () => {
  on(pc); const still = pc.app.sameCopy(); pc.app.preview(() => {}); pc.app.commit(); expect(still()).toBe(true)
  pipe(phone, 'PIPE'); await phone.round(); await pc.round(); expect(still()).toBe(false)
})
it('does not take a change of the others for its own, when the page closed before it kept the base', async () => {
  pipe(pc, 'PIPE'); await pc.round(); await phone.round()
  on(pc); pc.app.edit(x => { x.floors[0].routes = x.floors[0].routes.filter(r => r.id !== 'PIPE') }); await pc.round()
  const save = phone.bases.save.bind(phone.bases); phone.bases.save = async b => { if (b.exact) throw new Error('closed'); await save(b) }
  const say = console.error; console.error = () => {}; await phone.round(); console.error = say; phone.bases.save = save
  expect(has(phone, 'PIPE')).toBe(false)
  on(pc); pc.app.undo(); await pc.round(); phone = await open(phone); await phone.round(); await pc.round()
  expect([has(phone, 'PIPE'), has(pc, 'PIPE')]).toEqual([true, true])
})
