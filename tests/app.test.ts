import { beforeEach, expect, it, vi } from 'vitest'
import type { Home } from '../src/core/types.ts'

// The state of the app, with a storage that the test controls and without a browser.
const h = vi.hoisted(() => ({ store: null as any, kept: new Map<string, string>(), answer: false, asked: 0 }))
vi.mock('../src/core/storage', async original => {
  const m = await original<typeof import('../src/core/storage.ts')>()
  return { ...m, BrowserStorage: { open: async () => h.store } }
})
const { MemoryStorage } = await import('../src/core/storage.ts')

class Slow extends MemoryStorage {
  gate: Promise<void> | null = null
  fail = false
  override async save(home: Home, rev: number) {
    await this.gate
    if (this.fail) throw new Error('full')
    return super.save(home, rev)
  }
}
const listeners = new Map<string, () => void>()
const doc = { hidden: false, createElement: () => ({}), documentElement: { lang: '' }, addEventListener: (n: string, f: () => void) => listeners.set(n, f) }
vi.stubGlobal('document', doc)
vi.stubGlobal('window', { addEventListener: (n: string, f: () => void) => listeners.set(n, f), setTimeout: (f: () => void, ms: number) => setTimeout(f, ms) })
vi.stubGlobal('localStorage', { getItem: (k: string) => h.kept.get(k) ?? null, setItem: (k: string, v: string) => h.kept.set(k, v) })
vi.stubGlobal('confirm', () => { h.asked++; return h.answer })

let app: typeof import('../src/ui/app.ts'), store: Slow
const stored = async () => (await store.load(app.home.value.id))!.home
beforeEach(async () => {
  h.kept.clear(); h.answer = false; h.asked = 0
  store = h.store = new Slow()
  vi.resetModules()
  app = await import('../src/ui/app.ts')
  await app.start()
  await app.createHome('demo')
  app.ui.ready = true
})

it('forgets a removed circuit, so that new records cannot use it', async () => {
  const id = app.home.value.circuits[0].id
  app.ui.circuit = id
  app.edit(x => { x.circuits = x.circuits.filter(c => c.id !== id) })
  expect(app.ui.circuit).toBeNull()
  await app.saveNow()
  expect((await stored()).floors.flatMap(f => f.points).some(p => p.circuit === id)).toBe(false)
})
it('never saves a thing in furniture that is gone', async () => {
  const f = app.floor.value.furniture.find(x => x.kind === 'wardrobe') ?? app.floor.value.furniture[0]
  app.ui.open = { t: 'furniture', id: f.id }
  app.select('furniture', f.id); app.removeSelected()
  expect(app.ui.open).toBeNull()
  app.edit(x => x.things.push({ ...x.things[0], id: 'new', loans: [], at: { t: 'furniture', id: f.id } }))
  await app.saveNow()
  expect((await stored()).things.find(t => t.id === 'new')!.at).toBeNull()
})
it('saves a change that arrives while another save runs, also when the page closes', async () => {
  let open = () => {}
  app.edit(x => { x.name = 'one' })
  store.gate = new Promise(r => { open = r })
  const first = app.saveNow()
  app.edit(x => { x.name = 'two' })
  open(); await first
  expect((await stored()).name).toBe('one'); expect(app.ui.save).toBe('saving')
  doc.hidden = true; listeners.get('visibilitychange')!(); doc.hidden = false
  await vi.waitFor(async () => expect((await stored()).name).toBe('two'))
  expect(app.ui.save).toBe('saved')
})
it('asks before it leaves a home that was not saved', async () => {
  const id = app.home.value.id
  store.fail = true
  app.edit(x => { x.name = 'not saved' })
  expect(await app.createHome('empty')).toBe(false)
  expect(h.asked).toBe(1); expect(app.home.value.id).toBe(id); expect(app.home.value.name).toBe('not saved')
})
it('keeps an unused photo for a week after it is first seen without use', async () => {
  const id = app.home.value.id
  await store.putPhoto(id, '00000001old', new Blob(['x']))
  const cleaned = async () => { await app.openHome(id); await new Promise(r => setTimeout(r, 5)); return (await store.listPhotos(id)).length }
  expect(await cleaned()).toBe(1); expect(await cleaned()).toBe(1)
  const key = `planta.unused.${id}`
  h.kept.set(key, JSON.stringify({ '00000001old': Date.now() - 8 * 864e5 }))
  expect(await cleaned()).toBe(0)
})
it('says that a route with one corner is not kept', () => {
  const r = { ...app.floor.value.routes[0], id: 'short', points: [app.floor.value.routes[0].points[0]] }
  app.edit(() => app.floor.value.routes.push(r))
  app.ui.routeId = 'short'; app.finishRoute()
  expect(app.floor.value.routes.some(x => x.id === 'short')).toBe(false); expect(app.ui.toast?.undo).toBe(true)
})
