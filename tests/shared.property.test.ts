import { mkdtemp, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { createApp } from '../server/app.ts'
import { Files } from '../server/files.ts'
import { MemoryStore } from '../server/store.ts'
import { moveWall, removeWall, setFloorHeight, splitWall } from '../src/core/edit.ts'
import { readHome } from '../src/core/file.ts'
import { settle } from '../src/core/join.ts'
import { MemoryStorage } from '../src/core/storage.ts'
import type { Home, Point, Route } from '../src/core/types.ts'
import { newFloor } from '../src/core/types.ts'
import type { Base, Bases } from '../src/ui/shared.ts'
import { dice, randomHome, randomPoint, randomRoute, type Dice } from './invented.ts'

// Two or three devices do anything in any order: they record, change, remove, choose, lose the connection, close in the
// middle of a round, and the server goes back to a backup or loses the home. What a person wrote may only disappear when
// a person who saw it removed or replaced it. This uses the real client and the real server.
const h = vi.hoisted(() => ({ store: null as any, kept: new Map<string, string>() }))
vi.mock('../src/core/storage', async original => ({ ...(await original<typeof import('../src/core/storage.ts')>()), BrowserStorage: { open: async () => h.store } }))
vi.stubGlobal('document', { hidden: true, activeElement: null, createElement: () => ({}), documentElement: { lang: '' }, addEventListener: () => {} })
// The test decides when a round runs. The waiting rounds of closed pages would only disturb it.
vi.stubGlobal('window', { addEventListener: () => {}, setTimeout: () => 0 })
vi.stubGlobal('localStorage', { getItem: (k: string) => h.kept.get(k) ?? null, setItem: (k: string, v: string) => h.kept.set(k, v), removeItem: (k: string) => h.kept.delete(k) })
vi.stubGlobal('confirm', () => true)
// New ids decide the order of new things. With the same ids, a story runs in the same way each time.
let ids = 0
vi.mock('../src/core/types', async original => ({ ...(await original<typeof import('../src/core/types.ts')>()), uid: () => `id${++ids * 7919 % 1000003}` }))
// The app writes unknown problems to the console. A closed page is one that this test makes itself.
const say = console.error
console.error = (...a: unknown[]) => { if ((a[0] as Error)?.message !== 'closed') say(...a) }

class Rows implements Bases {
  rows = new Map<string, string>()
  async load(id: string) { const r = this.rows.get(id); return r ? (JSON.parse(r) as Base) : null }
  async save(b: Base) { this.rows.set(b.id, JSON.stringify(b)) }
  async remove(id: string) { this.rows.delete(id) }
  async ids() { return [...this.rows.keys()] }
}
type App = typeof import('../src/ui/app.ts'); type Shared = typeof import('../src/ui/shared.ts')
/** What stays on the device when the page closes. */
interface Disk { store: MemoryStorage; bases: Rows; kept: Map<string, string>; jar: { cookie: string } }
interface Page { app: App; s: Shared; disk: Disk; life: { left: number } }
let server: Server, dir: string, url = '', ms: MemoryStore, active: Disk['jar'] = { cookie: '' }
/** What happens to each request: nothing, no connection, or an answer that gets lost. */
let network: (path: string, method: string) => 'ok' | 'offline' | 'lost' = () => 'ok'
let meanwhile: (() => void) | null = null
const real = globalThis.fetch
vi.stubGlobal('fetch', async (to: string, o: RequestInit & { method: string }) => {
  const jar = active, fate = network(to, o.method)
  if (fate === 'offline') throw new TypeError('offline')
  const r = await real(to, { ...o, headers: { ...(o.headers as Record<string, string>), cookie: jar.cookie } })
  const c = r.headers.get('set-cookie'); if (c) jar.cookie = c.split(';')[0]
  const f = meanwhile; meanwhile = null; f?.()
  if (fate === 'lost') throw new TypeError('lost')
  return r
})
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'planta-')); ms = new MemoryStore()
  const app = createApp({ store: ms, files: new Files(dir), code: 'the-setup-code', site: new Map() })
  server = createServer((q, r) => void app(q, r)); await new Promise<void>(ok => server.listen(0, '127.0.0.1', ok))
  url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
})
afterAll(async () => { server.close(); await rm(dir, { recursive: true, force: true }) })

/** A closed page writes nothing more. `left` counts the writes until it closes. */
const until = <T extends object>(x: T, life: Page['life'], writes: string[]) => new Proxy(x, { get: (o, k) => {
  const v = Reflect.get(o, k) as unknown
  if (typeof v !== 'function') return v
  return (...a: unknown[]) => { if (writes.includes(String(k)) && life.left-- <= 0) return Promise.reject(new Error('closed')); return (v as (...a: unknown[]) => unknown).apply(o, a) }
} })
async function open(disk: Disk): Promise<Page> {
  const life = { left: Infinity }
  h.store = until(disk.store, life, ['save', 'replace', 'putPhoto']); h.kept = disk.kept; active = disk.jar
  vi.resetModules()
  const app = await import('../src/ui/app.ts'), s = await import('../src/ui/shared.ts')
  await app.start(); await s.startShared({ root: `${url}/`, bases: until(disk.bases, life, ['save']) })
  await vi.waitFor(() => expect(s.shared.user !== null || s.shared.state !== 'ok' || s.shared.first, 'signed in').toBe(true), { interval: 2, timeout: 20000 })
  return { app, s, disk, life }
}
const disk = (jar: Disk['jar']): Disk => ({ store: new MemoryStorage(), bases: new Rows(), kept: new Map(), jar })
const round = async (p: Page) => { h.kept = p.disk.kept; active = p.disk.jar; await p.s.syncNow() }

/** Everything that a person wrote about pipes and points, also in the versions that wait for a choice. */
function written(home: Home): Set<string> {
  const out = new Set<string>()
  // What is on the ceiling goes with it, so these numbers change without a person.
  const height = (id: string, z: number) => { if (z < 239) out.add(`${id} z ${z}`) }
  const line = (r: Route) => { out.add(`${r.id} ${r.diameter}`); for (const p of r.points) height(r.id, p.z) }
  const dot = (p: Point) => { out.add(`${p.id} ${p.w}`); height(p.id, p.at.z) }
  const all = (x: { routes?: Route[]; points?: Point[] }) => { x.routes?.forEach(line); x.points?.forEach(dot) }
  home.floors.forEach(all)
  for (const c of home.clashes) {
    all(c.hidden)
    if (!c.other) continue
    if (c.group === 'floors') all(c.other as unknown as Home['floors'][0])
    if (c.group === 'routes') line(c.other as unknown as Route)
    if (c.group === 'points') dot(c.other as unknown as Point)
  }
  return out
}
let count = 0
const place = (x: number, y: number) => ({ x, y })
/** Each number is new, so that it is clear whose value is there. */
const fresh = () => 1 + ++count / 1000
/** One thing that a person can do. */
function act(p: Page, d: Dice, only?: 'undo'): string {
  const { app } = p, what = only ?? d.pick(['add', 'add', 'dot', 'size', 'size', 'height', 'remove', 'wall', 'cut', 'drop', 'ceiling', 'floor', 'less', 'choose', 'choose', 'undo', 'undo', 'undo', 'name'])
  if (what === 'undo') { app.undo(); return what }
  app.edit(home => {
    const f = d.pick(home.floors), r = f.routes.length ? d.pick(f.routes) : null, q = f.points.length ? d.pick(f.points) : null, w = d.pick(f.walls)
    if (what === 'add') f.routes.push({ ...randomRoute(d, f, `pipe${++count}`, 300, 300, place), diameter: fresh() })
    else if (what === 'dot') f.points.push({ ...randomPoint(d, f, `box${++count}`, 300, 300, place), w: fresh() })
    else if (what === 'size') { if (r && d.yes(0.7)) r.diameter = fresh(); else if (q) q.w = fresh() }
    else if (what === 'height') { if (r && d.yes(0.7)) d.pick(r.points).z = fresh(); else if (q) q.at.z = fresh() }
    else if (what === 'remove') { if (d.yes()) f.routes = f.routes.filter(x => x !== r); else f.points = f.points.filter(x => x !== q) }
    else if (what === 'wall') moveWall(f, w, { x: d.num(-30, 30), y: d.num(-30, 30) })
    else if (what === 'cut') splitWall(f, w, d.num(0.3, 0.7) * Math.hypot(w.b.x - w.a.x, w.b.y - w.a.y))
    else if (what === 'drop') { if (f.walls.length > 3) removeWall(f, w.id) }
    else if (what === 'ceiling') setFloorHeight(f, d.whole(240, 300))
    else if (what === 'floor') { if (home.floors.length < 3) home.floors.push({ ...newFloor('n', home.floors.length), walls: JSON.parse(JSON.stringify(f.walls)) }) }
    else if (what === 'less') { if (home.floors.length > 1) home.floors = home.floors.filter(x => x !== f) }
    else if (what === 'choose') { if (home.clashes.length) {
      const c = d.pick(home.clashes), drawing = home.floors.some(x => x.id === c.floor) && (c.group === 'walls' || (c.group === 'floors' && c.other && c.fields.includes('walls')))
      const was = written(home), choice = d.yes() ? 'keep' : 'other', r = settle(home, c.id, choice)
      // The choice of a floor or a wall shows no pipes. So it may not take one away.
      if (drawing) { const now = written(home); expect([...was].filter(x => !now.has(x)), `${choice} ${c.group}`).toEqual([]) }
      if (choice === 'keep') expect(r.done, `keep ${c.group}`).toBe(true)
    } }
    else home.name = `home ${fresh()}`
  })
  return what
}

async function story(seed: number, steps: number, jars: Disk['jar'][]) {
  ids = seed * 10000; count = 0
  const d = dice(seed), log: string[] = [], id = `home-${seed}`
  network = () => 'ok'; meanwhile = null
  const first = { ...randomHome(d), id }
  const pages: Page[] = []
  const disks = [disk(jars[0]), disk(jars[1])]
  const a = await open(disks[0]); await a.app.storeHome(first); await a.app.openHome(id); a.app.ui.ready = true; expect(await a.s.shareHome()).toBe(true)
  const b = await open(disks[1]); expect(await b.s.openShared(id)).toBe(true); pages.push(a, b)
  // Sometimes the computer has two tabs.
  if (d.yes(0.4)) pages.push(await open(disks[0]))
  /**
   * What a person who saw it took away, with the pages where that happened. One person can remove a pipe from the home,
   * while another one chooses against the version that still has it. Together they took it away too.
   */
  type Taken = Map<string, Set<Page>>
  const all: Taken = new Map(), drawn: Taken = new Map(), aside: Taken = new Map()
  const by = (t: Taken, x: string) => !!t.get(x)?.size, gone = { has: (x: string) => by(all, x) || (by(drawn, x) && by(aside, x)) }
  /** What came back with undo. Another device can learn first that it went away, and only later that it is back. */
  const back: Taken = new Map()
  const show = (p: Page) => written(p.app.home.value)
  const person = (p: Page, only?: 'undo') => {
    const views = () => { const h = p.app.home.value; return [[all, written(h)], [drawn, written({ ...h, clashes: [] })]] as const }
    const before = views(), open = [...p.app.home.value.clashes], what = act(p, d, only), after = views()
    const left = new Set(p.app.home.value.clashes.map(c => c.id))
    for (const c of open) if (!left.has(c.id)) for (const x of written({ ...p.app.home.value, floors: [], clashes: [c] })) aside.set(x, (aside.get(x) ?? new Set()).add(p))
    before.forEach(([t, was], i) => {
      const now = after[i][1]
      for (const x of was) if (!now.has(x)) t.set(x, (t.get(x) ?? new Set()).add(p))
      for (const x of now) if (!was.has(x) && t.get(x)?.delete(p)) back.set(x, (back.get(x) ?? new Set()).add(p))
    })
    return what
  }
  const why = () => `seed ${seed}: ${log.join(', ')}`
  const keeps = (p: Page, was: Set<string>, end = false) => { const now = show(p); expect([...was].filter(x => !now.has(x) && !gone.has(x) && (end || ![...(back.get(x) ?? [])].some(q => q !== p))), why()).toEqual([]) }
  let backup: { rows: unknown[]; tags: Set<string> } | null = null
  const inner = ms as unknown as { rows: Map<string, unknown[]>; tags: Map<string, Set<string>> }
  for (let n = 0; n < steps; n++) {
    const i = d.whole(0, pages.length - 1), p = pages[i], x = d.num(0, 1)
    if (x < 0.06) {
      // Somebody changes a thing while the connection is bad, and takes it back. This is rare in a story without help.
      for (const only of [undefined, 'undo'] as const) {
        log.push(`${i} ${person(p, only)}, then a broken round`); await p.app.saveNow()
        const was = show(p), fate = only ? d.pick(['lost', 'offline'] as const) : 'lost'
        network = (_path, method) => (method === 'PUT' ? fate : 'ok'); await round(p); network = () => 'ok'; keeps(p, was)
      }
    } else if (x < 0.5) { log.push(`${i} ${person(p)}`); await p.app.saveNow() }
    else if (x < 0.95) {
      const was = show(p), kind = d.pick(['ok', 'ok', 'ok', 'offline', 'lost', 'lost', 'close', 'close', 'act', 'act'])
      let at = d.whole(0, 2)
      network = (_path, method) => ((kind === 'lost' || kind === 'offline') && (at-- === 0 || method === 'PUT') ? kind : 'ok')
      if (kind === 'act') meanwhile = () => { log.push(`(${person(p)})`) }
      // A tab that could not save warns before it closes.
      if (kind === 'close' && p.app.ui.save === 'saved') p.life.left = d.whole(0, 3)
      log.push(`${i} round ${kind}`); await round(p); network = () => 'ok'; meanwhile = null
      if (p.life.left < Infinity) { p.life.left = 0; const again = await open(p.disk); pages[i] = again; again.app.ui.ready = true }
      keeps(pages[i], was)
    } else if (x < 0.97) { log.push('backup'); backup = { rows: [...inner.rows.get(id)!], tags: new Set(inner.tags.get(id)) } }
    else if (x < 0.985) { if (backup) { log.push('restore'); inner.rows.set(id, [...backup.rows]); inner.tags.set(id, new Set(backup.tags)) } }
    else { log.push(`${i} takes the home away and shares it again`); await ms.removeHome(id); const was = show(p); await round(p); active = p.disk.jar; await p.s.shareHome(); keeps(p, was) }
  }
  // Everybody is online again. All see the same home, and all of what was written.
  const wanted = pages.map(show)
  for (let n = 0; n < 4; n++) for (const p of pages) await round(p)
  const same = (p: Page) => { const { seen: _s, changed: _c, ...rest } = p.app.home.value; return JSON.stringify(rest) }
  for (const p of pages) {
    expect(p.s.shared.state, why()).toBe('ok'); expect(p.s.shared.unsent, why()).toBe(false); expect(p.app.ui.save, why()).toBe('saved')
    for (const was of wanted) keeps(p, was, true)
    expect(JSON.parse(same(p)), why()).toEqual(JSON.parse(same(pages[0]))); readHome(JSON.parse(JSON.stringify(p.app.home.value)))
  }
  return pages[0].app.home.value.clashes.length
}

it('never loses what somebody recorded, in any order of changes, lost connections and closed pages', async () => {
  const jars = [{ cookie: '' }, { cookie: '' }], a = await open(disk(jars[0]))
  await a.s.enroll('Ana', 'password-one', 'the-setup-code'); await a.s.addPerson('Bia', 'password-two')
  const b = await open(disk(jars[1])); await b.s.login('Bia', 'password-two')
  const from = Number(process.env.SEED ?? 1), many = Number(process.env.STORIES ?? 60)
  let clashes = 0
  const wrong: string[] = []
  for (let seed = from; seed < from + many; seed++) try { clashes += await story(seed, 40, jars) } catch (e) { wrong.push(`${seed}: ${(e as Error).message}`) }
  expect(wrong).toEqual([])
  // The stories must really disagree. Or this test would prove nothing.
  if (many >= 60) expect(clashes).toBeGreaterThan(20)
}, 600000)
