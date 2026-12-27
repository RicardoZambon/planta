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

// Moving a home between two devices. Two copies of the app share nothing but the file.
const file = async (a: typeof app) => (await a.exportFile()).blob
async function otherDevice() {
  h.kept.clear()
  const mine = store, s = h.store = new Slow()
  vi.resetModules()
  const phone = await import('../src/ui/app.ts')
  await phone.start()
  h.store = mine
  return { phone, s }
}
it('carries a home to the phone and back, and updates without a loss', async () => {
  const { phone } = await otherDevice()
  await phone.offerFile(await file(app)); expect(phone.offer.value).toBeNull(); expect(phone.home.value.name).toBe(app.home.value.name)
  phone.edit(x => { x.things[0].name = 'Mudou no celular' })
  await app.offerFile(await file(phone))
  expect(app.offer.value!.relation).toBe('fileNewer'); expect(app.offer.value!.diff).toMatchObject([{ group: 'things', changed: ['Mudou no celular'] }])
  expect(await app.acceptFile(app.offer.value!.data, false, app.offer.value!.rev)).toBe(true); expect((await stored()).things[0].name).toBe('Mudou no celular')
  await phone.offerFile(await file(app)); expect(phone.offer.value).toBeNull()
})
it('never replaces a newer home without a question', async () => {
  const old = await file(app)
  app.edit(x => { x.name = 'Mais nova' })
  await app.offerFile(old)
  expect(app.offer.value!.relation).toBe('hereNewer'); expect(app.ui.dialog).toBe('import'); expect((await stored()).name).toBe('Mais nova')
})
it('sees that both copies changed, also after an undo', async () => {
  const { phone } = await otherDevice()
  await phone.offerFile(await file(app))
  phone.edit(x => { x.name = 'A' }); app.edit(x => { x.name = 'B' }); app.edit(x => { x.name = 'C' }); app.undo()
  await app.offerFile(await file(phone)); expect(app.offer.value!.relation).toBe('both')
})
it('still knows the left-behind changes after an older file took the place', async () => {
  const { phone } = await otherDevice(), old = await file(app)
  app.edit(x => { x.name = 'Só no celular' }); await phone.offerFile(await file(app))
  await app.offerFile(old); await app.acceptFile(app.offer.value!.data, false, app.offer.value!.rev)
  app.edit(x => { x.name = 'Outro caminho' })
  await phone.offerFile(await file(app)); expect(phone.offer.value!.relation).toBe('both')
})
it('stops when the home changed after the comparison', async () => {
  const old = await file(app)
  app.edit(x => { x.name = 'Nova' }); await app.offerFile(old)
  const o = app.offer.value!, now = (await store.load(app.home.value.id))!
  await store.save({ ...now.home, name: 'Outra aba' }, now.rev)
  expect(await app.acceptFile(o.data, false, o.rev)).toBe(false); expect((await stored()).name).toBe('Outra aba')
})
it('asks before it replaces a copy that it cannot read', async () => {
  const data = await file(app)
  store.rows.get(app.home.value.id)!.version = 99
  app.ui.ready = false
  await app.offerFile(data); expect(app.offer.value!.relation).toBe('unreadable')
})
it('refuses a file that is too large for the home, and says it', async () => {
  const id = app.home.value.id, big = new Blob([new Uint8Array(1)])
  Object.defineProperty(big, 'size', { value: app.HOME_LIMIT - 5 })
  await store.putPhoto(id, 'big', big)
  expect(await app.addPhoto(new Blob(['%PDF-1.7 something'], { type: 'application/pdf' }))).toBeNull(); expect(app.ui.toast!.text).toMatch(/200/)
  await store.removePhotos(id, ['big'])
  const ok = await app.addPhoto(new Blob(['%PDF-1.7 something'], { type: 'application/pdf' })); expect(ok).not.toBeNull(); expect(app.isPdf(ok!.id)).toBe(true)
  expect(await app.addPhoto(new Blob(['no'], { type: 'application/pdf' }))).toBeNull()
})
/** The same device opens the page again. */
async function reload() { vi.resetModules(); const a = await import('../src/ui/app.ts'); await a.start(); return a }
it('does not call a file newer when it lacks work that was only exported', async () => {
  const kept = new Map(h.kept), { phone } = await otherDevice()
  h.kept.clear(); for (const [k, v] of kept) h.kept.set(k, v)
  store.fail = true
  app.edit(x => { x.name = 'Salvo só no arquivo' }); await app.saveNow(); expect(app.ui.save).toBe('error')
  await phone.offerFile(await file(app))
  store.fail = false
  const again = await reload()
  again.edit(x => { x.name = 'Sem aquele trabalho' })
  await phone.offerFile(await file(again)); expect(phone.offer.value!.relation).toBe('both')
})
it('does not call a file newer after the home was deleted and an old file came back', async () => {
  const kept = new Map(h.kept), old = await file(app), { phone } = await otherDevice()
  h.kept.clear(); for (const [k, v] of kept) h.kept.set(k, v)
  app.edit(x => { x.name = 'Trabalho novo' }); await phone.offerFile(await file(app))
  await app.deleteHome(app.home.value.id); await app.offerFile(old)
  app.edit(x => { x.name = 'Volta' })
  await phone.offerFile(await file(app)); expect(phone.offer.value!.relation).toBe('both')
})
it('keeps a photo that the file lacks, when the home still uses it', async () => {
  const id = app.home.value.id, was = (await store.load(id))!.rev
  app.edit(x => { x.photos.push({ id: 'foto', name: '', mime: 'image/jpeg', w: 1, h: 1, added: '' }); x.things[0].photos.push('foto') })
  await app.saveNow(); await store.putPhoto(id, 'foto', new Blob(['1'])); await store.putPhoto(id, 'solta', new Blob(['2']))
  const now = (await store.load(id))!; expect(now.rev).toBeGreaterThan(was)
  await store.replace(now.home, new Map(), now.rev)
  expect(await store.listPhotos(id)).toEqual(['foto'])
})
it('asks before a file replaces a tab with changes that are not saved', async () => {
  const data = await file(app), id = app.home.value.id, now = (await store.load(id))!
  await store.save({ ...now.home, name: 'Outra aba' }, now.rev)
  app.edit(x => { x.name = 'Só nesta aba' }); await app.saveNow(); expect(app.ui.save).toBe('conflict')
  await app.offerFile(data)
  expect(await app.acceptFile(app.offer.value!.data, false, app.offer.value!.rev)).toBe(false); expect(h.asked).toBe(1); expect(app.home.value.name).toBe('Só nesta aba')
})
it('exports the rest when one photo cannot be read', async () => {
  app.edit(x => { x.things[0].photos.push('ruim') })
  store.getPhoto = async () => { throw new Error('closed') }
  expect((await app.exportFile()).blob.size).toBeGreaterThan(1000)
})
it('forgets the drill point when another wall opens', () => {
  const w = app.floor.value.walls
  app.goWall(w[0].id, 'R', { s: 50, z: 100 }); app.goSpot({ wall: w[1].id, s: 20, z: 30, side: 'R', depth: null })
  expect(app.ui.drill).toBeNull()
})
