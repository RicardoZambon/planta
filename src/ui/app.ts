import { computed, reactive, ref, shallowRef, toRaw } from 'vue'
import type { Care, CareTarget, Floor, Furniture, Home, How, InWall, Opening, Parent, Point, PointKind, Room, Route, RouteKind, Side, Vec, Wall } from '../core/types'
import { inWall, newFloor, newHome, uid } from '../core/types'
import { LAYERS } from '../core/catalog'
import { demoHome } from '../core/demo'
import { calendarFile, lateCount, newCare, targetName, today } from '../core/care'
import { contentOf, differences, relation, type Difference, type Relation } from '../core/compare'
import { removeFurniture, removePlaces, removeRoom, removeWall } from '../core/edit'
import { FileError, clearLostLinks, exportHome, importHome, usedPhotos } from '../core/file'
import { allClashes } from '../core/fit'
import { join } from '../core/join'
import { History } from '../core/history'
import { holderOf, indexPlaces } from '../core/places'
import { namedFaces } from '../core/rooms'
import { BrowserStorage, ConflictError, MemoryStorage, type HomeInfo, type HomeStorage } from '../core/storage'
import { faceSpans, frameOf, sideOf, toWall, wallNear } from '../core/walls'
import { formatArea, formatLength, formatNumber } from '../core/units'

export type View = 'plan' | 'space' | 'wall' | 'things' | 'care'
export type Tool = 'select' | 'room' | 'wall' | 'opening' | 'furniture' | 'point' | 'route' | 'measure' | 'scale' | 'drill'
export type Selection = { type: 'wall' | 'opening' | 'room' | 'furniture' | 'route' | 'point' | 'image'; id: string } | null
export type SaveState = 'saved' | 'saving' | 'error' | 'conflict' | 'memory'

const read = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const write = (k: string, v: string) => { try { localStorage.setItem(k, v) } catch { /* The app works without it. */ } }

export const ui = reactive({
  ready: false,
  lang: (read('planta.lang') ?? (navigator.language.startsWith('pt') ? 'pt' : 'en')) as 'pt' | 'en',
  view: 'plan' as View,
  /** Goes up each time a tool is chosen, so that a half-made drawing is dropped. */
  fresh: 0,
  floorId: '',
  tool: 'select' as Tool,
  sel: null as Selection,
  /** On a phone the panel is a sheet that the user can close. */
  sheet: false,
  layers: Object.fromEntries(LAYERS.map(l => [l.kind, true])) as Record<RouteKind, boolean>,
  showLayers: false,
  furniture: true,
  dims: true,
  circuit: null as string | null,
  // Settings of the drawing tools
  thickness: 15,
  opening: 'door' as Opening['kind'],
  furnitureKind: 'wardrobe',
  pointKind: 'socket' as PointKind,
  routeKind: 'cold' as RouteKind,
  routeId: null as string | null,
  on: 'wall' as 'wall' | 'floor' | 'ceiling',
  z: 30,
  depth: null as number | null,
  how: 'guess' as How,
  // Wall view
  wallId: '',
  side: 'R' as Side,
  drill: null as { s: number; z: number } | null,
  drillDepth: 5,
  bitMm: 8,
  // Things
  open: null as Parent | null,
  query: '',
  thingId: null as string | null,
  moving: null as { type: 'thing' | 'place'; id: string } | null,
  lent: false,
  careId: null as string | null,
  /** Asks the 3D view to go to a place. */
  fly: null as { target: Parent; thing: string | null; at: number } | null,
  save: 'saved' as SaveState,
  toast: null as { text: string; undo: boolean; at: number } | null,
  photo: null as { ids: string[]; at: number } | null,
  dialog: null as 'homes' | 'fit' | 'circuits' | 'help' | 'floors' | 'import' | 'family' | 'clashes' | null,
  phone: false,
})

export const tr = (pt: string, en: string) => (ui.lang === 'pt' ? pt : en)
/** Nobody knows the author of a version that was in the home until now. */
export const versionOf = (by: string) => by ? tr(`Versão de ${by}`, `Version of ${by}`) : tr('Outra versão', 'The other version')
export const name = (x: { pt: string; en: string }) => (ui.lang === 'pt' ? x.pt : x.en)
export const cm = (n: number, unit: 'auto' | 'cm' = 'auto') => formatLength(n, ui.lang, unit)
export const numText = (n: number) => formatNumber(n, ui.lang)
export const areaText = (n: number) => formatArea(n, ui.lang)
export function setLang(l: 'pt' | 'en') { ui.lang = l; write('planta.lang', l); document.documentElement.lang = l === 'pt' ? 'pt-BR' : 'en' }

const doc = reactive({ home: newHome('', '') as Home })
export const home = computed(() => doc.home)
export const floor = computed<Floor>(() => doc.home.floors.find(f => f.id === ui.floorId) ?? doc.home.floors[0])
export const faces = computed(() => namedFaces(floor.value))
export const places = computed(() => indexPlaces(doc.home))
export const clashes = computed(() => allClashes(floor.value))
/** Today. An open page can stay open overnight. */
export const nowDay = ref(today())
export const checkDay = () => { nowDay.value = today() }

export const late = computed(() => lateCount(doc.home, nowDay.value))
export const floorsSorted = computed(() => [...doc.home.floors].sort((a, b) => a.level - b.level))
/** Grows with each change, also during a drag. The 3D view listens to it. */
export const touched = ref(0)

let storage: HomeStorage = new MemoryStorage()
let rev = 0
let log = new History(null)
const steps = ref(0)
export const canUndo = computed(() => (steps.value, log.canUndo))
export const canRedo = computed(() => (steps.value, log.canRedo))
export const homes = shallowRef<HomeInfo[]>([])
const raw = () => toRaw(doc.home)

// --- Changes, undo and saving ---

export function commit(): void {
  dragging = false
  clearLostLinks(doc.home)
  dropLost()
  touched.value++
  if (!log.push(raw())) return
  steps.value++
  saveSoon()
}
export function edit<T>(change: (h: Home) => T): T {
  const r = change(doc.home)
  commit()
  return r
}
/** Shows a change without a step in the undo list. Call commit at the end. */
export function preview(change: (h: Home) => void): void { dragging = true; change(doc.home); touched.value++ }
let dragging = false
// A view copies the floor when a finger goes down, and puts that copy back while it moves. A change from another
// device in between would be undone. So the home does not change from outside while anything is pressed.
const pressed = new Set<number>()
export function watchPointers() {
  const on = (type: string, f: (e: PointerEvent) => void) => window.addEventListener(type, f as EventListener, true)
  on('pointerdown', e => { pressed.add(e.pointerId) })
  for (const t of ['pointerup', 'pointercancel']) on(t, e => {
    pressed.delete(e.pointerId)
    // A view that closed during a drag cannot finish it.
    setTimeout(() => { if (dragging && !pressed.size) cancelPreview() })
  })
  on('pointermove', e => { if (e.pointerType === 'mouse' && !e.buttons) pressed.clear() })
  window.addEventListener('blur', () => pressed.clear())
}
/** True while a person drags or types. Nothing else may change the home then. */
/** For a view that remembers something of the home. The answer turns false when another copy takes its place. */
export function sameCopy(): () => boolean { const h = raw(); return () => raw() === h }
export const isBusy = () => dragging || pressed.size > 0 || hooks.typing()
/** The shared home of a server listens here. Without a server nobody does. */
export const hooks = { changed: () => {}, opened: () => {}, typing: () => false, removing: async (_id: string) => {} }

/** Forgets every choice whose target is gone, so that new records cannot point to it. */
function dropLost() {
  const h = doc.home, has = (l: { id: string }[], id: string) => l.some(x => x.id === id)
  if (ui.circuit && !has(h.circuits, ui.circuit)) ui.circuit = null
  const o = ui.open
  if (o && !(o.t === 'place' ? has(h.places, o.id) : h.floors.some(f => has(o.t === 'room' ? f.rooms : f.furniture, o.id)))) ui.open = null
  if (ui.moving && !has(ui.moving.type === 'thing' ? h.things : h.places, ui.moving.id)) ui.moving = null
  if (ui.thingId && !has(h.things, ui.thingId)) ui.thingId = null
  if (ui.careId && !has(h.care, ui.careId)) ui.careId = null
}

function show(h: Home | null) {
  if (!h) return
  const was = wallShape()
  doc.home = h
  steps.value++; touched.value++
  if (!h.floors.some(f => f.id === ui.floorId)) ui.floorId = h.floors[0].id
  if (ui.sel && ui.sel.type !== 'image' && !selected.value) ui.sel = null
  if (ui.routeId && !floor.value.routes.some(r => r.id === ui.routeId)) ui.routeId = null
  dropLost()
  if (wallShape() !== was) ui.drill = null
}
/** A drill point is a distance along a wall. It means nothing when the wall is another one. */
const wallShape = () => { const w = floor.value.walls.find(x => x.id === ui.wallId); return w ? JSON.stringify([w.a, w.b, w.thickness]) : '' }
export function undo() { const h = log.undo<Home>(); show(h); if (h) saveSoon() }
export function redo() { const h = log.redo<Home>(); show(h); if (h) saveSoon() }
/** Forgets a drag that was not finished. */
export function cancelPreview() { dragging = false; show(log.current<Home>()) }

let timer = 0
let queue: Promise<unknown> = Promise.resolve()
/** Counts the changes. A save that ends after a newer change must not say "saved". */
let changes = 0

// Each device puts its own mark on a home with each change. The marks tell which of two copies is newer.
// They stay out of the undo list, because going back is a change too.
let device = read('planta.device') ?? newDevice(true)
let mark: Pick<Home, 'seen' | 'changed'> = { seen: {}, changed: '' }
let savedSeen: Home['seen'] = {}
/** The copy in the storage that this tab started from. */
let savedCopy: Home | null = null
let apart = false
function newDevice(keep: boolean): string {
  const id = uid()
  if (keep) write('planta.device', id)
  return id
}
function touch() {
  mark = { seen: { ...mark.seen, [device]: Math.max(Date.now(), (mark.seen[device] ?? 0) + 1) }, changed: new Date().toISOString() }
}
/** A full copy of the open home, with its marks. A drag that is not finished does not count. */
const snapshot = (): Home => ({ ...((dragging && log.current<Home>()) || (JSON.parse(JSON.stringify(raw())) as Home)), seen: { ...mark.seen }, changed: mark.changed })

function saveSoon() {
  changes++
  touch()
  hooks.changed()
  if (ui.save === 'conflict') return
  if (ui.save !== 'memory') ui.save = 'saving'
  clearTimeout(timer)
  timer = window.setTimeout(saveNow, 400)
}
export function saveNow(): Promise<unknown> {
  clearTimeout(timer)
  if (ui.save === 'conflict') return queue
  const copy = snapshot()
  const mine = changes
  queue = queue.then(async () => {
    if (copy.id !== doc.home.id) return
    try {
      rev = await storage.save(copy, rev)
      savedSeen = copy.seen; savedCopy = copy
      apart = false
      if (mine === changes && (ui.save === 'saving' || ui.save === 'error')) ui.save = 'saved'
    } catch (e) {
      ui.save = e instanceof ConflictError ? 'conflict' : 'error'
      // The saved copy and this one went apart. This one goes on as another device, so that no copy looks newer by mistake.
      if (!apart) { apart = true; device = newDevice(false); mark = { ...mark, seen: { ...savedSeen } }; touch() }
    }
  })
  return queue
}

// --- Joining with other copies ---

/** Puts a joined copy on the screen. The undo list starts again, because its steps belong to the copy before. */
function apply(h: Home, revision: number) {
  const differs = contentOf(h) !== contentOf(snapshot())
  rev = revision
  mark = { seen: h.seen, changed: h.changed }
  if (!differs) return
  log = new History(h)
  show(h)
}
/**
 * The open home after everything is saved. When another tab saved in between, its changes are joined first.
 * Null when the home is not here any more.
 * 'busy' when the person must finish something first.
 * `stored` is false when the storage does not have exactly this copy.
 */
export async function copyToJoin(me: string): Promise<{ home: Home; at: number; stored: boolean } | 'busy' | null> {
  // A save without a change would look like new work to another tab.
  if (ui.save === 'saved') await queue; else await saveNow()
  const id = doc.home.id, found = await storage.load(id)
  if (!found || doc.home.id !== id) return null
  if (found.rev !== rev && savedCopy) {
    if (isBusy()) return 'busy'
    const joined = join(savedCopy, snapshot(), found.home, { me, they: me }).home
    savedCopy = found.home; savedSeen = found.home.seen
    if (ui.save !== 'memory') ui.save = 'saved'
    apply(joined, found.rev)
    if (contentOf(joined) !== contentOf(found.home)) { changes++; touch(); if (ui.save !== 'memory') ui.save = 'saving'; await saveNow() }
  }
  return { home: snapshot(), at: changes, stored: isStored() }
}
const isStored = () => (ui.save as SaveState) === 'saved' || ui.save === 'memory'
/** Takes the joined copy over. `from` is the copy that went into it. Returns false when it could not be stored, or the person is busy. */
export async function takeJoined(joined: Home, from: { home: Home; at: number }, me: string): Promise<boolean> {
  if (doc.home.id !== joined.id || isBusy()) return false
  // The person can have changed something while the server answered.
  const next = changes === from.at ? joined : join(from.home, snapshot(), joined, { me, they: me }).home
  apply(next, rev)
  if (ui.save !== 'memory') ui.save = 'saving'
  await saveNow()
  return isStored()
}
export const readFileHere = (home: string, id: string) => storage.getPhoto(home, id)
export const filesHere = (home: string) => storage.listPhotos(home)
/** The copy in the storage. */
export const storedHome = async (id: string) => (await storage.load(id))?.home ?? null
export async function storeFile(home: string, id: string, data: Blob) { await storage.putPhoto(home, id, data); forgetPhoto(`${home}/${id}`) }
export const isHere = async (id: string) => (await storage.load(id).catch(() => null)) !== null
export const storeHome = (h: Home) => storage.replace(h, new Map(), 0)
export function saveHomeFile(h: Home, getFile: (id: string) => Promise<Blob | null>, label: string) {
  return exportHome(h, getFile).then(({ parts }) => saveAs(new Blob(parts, { type: 'application/json' }), `${slug(h.name)}-${label}.planta.json`))
}

// --- Homes ---

export const refreshHomes = async () => { homes.value = await storage.list() }

function begin(h: Home, revision: number) {
  // A round that runs must see that this is another copy. It joins the two then.
  changes++
  rev = revision
  log = new History(h)
  mark = { seen: h.seen, changed: h.changed }
  savedSeen = h.seen; savedCopy = JSON.parse(JSON.stringify(h)) as Home; dragging = false
  Object.assign(ui, { sel: null, floorId: ([...h.floors].sort((a, b) => Math.abs(a.level) - Math.abs(b.level))[0]).id, open: null, thingId: null, moving: null, wallId: '', drill: null, routeId: null, query: '', tool: 'select', circuit: null, lent: false, careId: null })
  if (ui.save !== 'memory') ui.save = 'saved'
  show(h)
  write('planta.last', h.id)
  hooks.opened()
}
export async function openHome(id: string): Promise<boolean> {
  await queue
  const found = await storage.load(id)
  if (!found) return false
  begin(found.home, found.rev)
  void cleanPhotos()
  return true
}
export async function createHome(kind: 'empty' | 'demo', title = ''): Promise<boolean> {
  if (!(await canLeave())) return false
  const h = kind === 'demo' ? demoHome(ui.lang) : newHome(title || tr('Minha casa', 'My home'), tr('Térreo', 'Ground floor'))
  begin(h, 0)
  touch()
  await saveNow()
  await refreshHomes()
  return true
}
/** Saves the open home before another one opens. When that fails, the person decides. */
async function canLeave(): Promise<boolean> {
  if (!ui.ready || ui.save === 'memory') return true
  await saveNow()
  if (ui.save !== 'error' && ui.save !== 'conflict') return true
  return confirm(tr('As últimas mudanças desta casa não foram salvas. Sair e perder essas mudanças?', 'The last changes of this home are not saved. Leave and lose them?'))
}
export async function switchHome(id: string) { if (await canLeave()) { await openHome(id); ui.dialog = null } }
export async function deleteHome(id: string) {
  await queue
  await hooks.removing(id)
  await storage.remove(id)
  await refreshHomes()
  if (id === doc.home.id) {
    if (homes.value[0]) await openHome(homes.value[0].id)
    else { ui.ready = false; ui.dialog = null }
  }
}

export async function start(): Promise<void> {
  setLang(ui.lang)
  try { storage = await BrowserStorage.open() } catch { ui.save = 'memory' }
  await refreshHomes().catch(() => { ui.save = 'error' })
  const last = read('planta.last')
  const id = homes.value.find(h => h.id === last)?.id ?? homes.value[0]?.id
  try { if (id && (await openHome(id))) ui.ready = true } catch (e) { say(problemText(e)) }
  void navigator.storage?.persist?.().catch(() => false)
  const flush = () => { if (ui.ready && ui.save === 'saving') void saveNow() }
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); else checkDay() })
  setInterval(checkDay, 6e4)
  window.addEventListener('pagehide', flush)
}

// --- Photos ---

const urls = reactive(new Map<string, string>())
const asked = new Set<string>()
/** The address of a photo. It is empty until the photo is loaded. */
export function photoUrl(id: string): string {
  const key = `${doc.home.id}/${id}`
  const u = urls.get(key)
  if (u !== undefined) return u
  if (!asked.has(key)) {
    asked.add(key)
    void storage.getPhoto(doc.home.id, id).then(b => urls.set(key, b ? URL.createObjectURL(b) : 'missing'), () => urls.set(key, 'missing'))
  }
  return ''
}

/** The largest home. Its file still opens on a phone. */
export const HOME_LIMIT = 200e6
/** From here on the app asks the person to free space. */
export const HOME_WARN = 0.6 * HOME_LIMIT
const PDF_LIMIT = 20e6
export const megabytes = (n: number) => `${formatNumber(n < 1e7 ? Math.ceil(n / 1e5) / 10 : Math.round(n / 1e6), ui.lang)} MB`

/** Bytes in use: photos and PDFs of this home, files that nothing uses now, and the space of the browser. */
export const space = reactive({ photos: 0, pdfs: 0, unused: 0, total: 0, browser: 0, quota: 0, kept: false })
export async function refreshSpace(): Promise<void> {
  const h = raw(), used = usedPhotos(h), kind = new Map(h.photos.map(p => [p.id, p.mime]))
  const sizes = await storage.sizes(h.id).catch(() => new Map<string, number>())
  const now = { photos: 0, pdfs: 0, unused: 0, total: 0 }
  for (const [id, n] of sizes) { now.total += n; now[!used.has(id) ? 'unused' : kind.get(id) === PDF ? 'pdfs' : 'photos'] += n }
  const all = await navigator.storage?.estimate?.().catch(() => null)
  Object.assign(space, now, { browser: all?.usage ?? 0, quota: all?.quota ?? 0, kept: (await navigator.storage?.persisted?.().catch(() => false)) ?? false })
}
export const spaceLow = computed(() => space.total > HOME_WARN || (space.quota > 0 && space.browser > 0.8 * space.quota))
/** Deletes the files that nothing uses. The undo list goes away, because it could need them. */
export async function freeSpace(): Promise<void> {
  await saveNow()
  if (ui.save === 'error' || ui.save === 'conflict') { say(tr('Resolva primeiro o problema para salvar.', 'First solve the problem with saving.')); return }
  const h = raw(), used = usedPhotos(h)
  await storage.removePhotos(h.id, (await storage.listPhotos(h.id)).filter(id => !used.has(id)))
  log = new History(h); steps.value++
  await refreshSpace()
}

const PDF = 'application/pdf'
export const isPdf = (id: string) => doc.home.photos.find(p => p.id === id)?.mime === PDF
export const fileName = (id: string) => doc.home.photos.find(p => p.id === id)?.name || tr('Documento', 'Document')

/** Makes the photo smaller and removes hidden data, such as the place where it was taken. */
async function shrink(file: Blob, max: number): Promise<{ blob: Blob; w: number; h: number }> {
  const bmp = await createImageBitmap(file)
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height))
  const w = Math.max(1, Math.round(bmp.width * k)), h = Math.max(1, Math.round(bmp.height * k))
  const canvas = document.createElement('canvas')
  canvas.width = w; canvas.height = h
  const g = canvas.getContext('2d')!
  g.fillStyle = '#fff'; g.fillRect(0, 0, w, h)
  g.imageSmoothingQuality = 'high'
  g.drawImage(bmp, 0, 0, w, h)
  bmp.close()
  let blob: Blob | null = null
  for (const q of [0.84, 0.72, 0.6]) {
    blob = await new Promise<Blob | null>(ok => canvas.toBlob(ok, 'image/jpeg', q))
    if (blob && blob.size < 7e5) break
  }
  if (!blob) throw new Error('no image')
  return { blob, w, h }
}
/** Stores a photo or a PDF. It returns null, and says why, when it cannot. */
export async function addPhoto(file: Blob & { name?: string }, max = 1600): Promise<{ id: string; w: number; h: number } | null> {
  const pdf = file.type === PDF || /\.pdf$/i.test(file.name ?? '')
  let data: { blob: Blob; w: number; h: number }
  try {
    if (pdf) {
      if ((await file.slice(0, 5).text()) !== '%PDF-') throw new Error('not a PDF')
      if (file.size > PDF_LIMIT) { say(tr(`Este PDF tem ${megabytes(file.size)}. O limite é ${megabytes(PDF_LIMIT)}. Guarde só as páginas que importam, ou uma foto delas.`, `This PDF has ${megabytes(file.size)}. The limit is ${megabytes(PDF_LIMIT)}. Keep only the pages that matter, or a photo of them.`)); return null }
      data = { blob: new Blob([file], { type: PDF }), w: 0, h: 0 }
    } else data = await shrink(file, max)
  } catch {
    say(pdf ? tr('Não consegui abrir este PDF.', 'This PDF did not open.') : tr('Não consegui abrir esta imagem. Tente uma foto JPG ou PNG.', 'This picture did not open. Try a JPG or PNG photo.'))
    return null
  }
  const { blob, w, h } = data, home = doc.home.id
  try {
    await refreshSpace()
    if (space.total + blob.size > HOME_LIMIT) {
      say(tr(`Não guardei. Os arquivos desta casa já usam ${megabytes(space.total)} de ${megabytes(HOME_LIMIT)}. Remova alguns.`, `Not stored. The files of this home already use ${megabytes(space.total)} of ${megabytes(HOME_LIMIT)}. Remove some.`))
      return null
    }
    const id = uid()
    await storage.putPhoto(home, id, blob)
    if (doc.home.id !== home) return null
    doc.home.photos.push({ id, name: file.name ?? '', mime: blob.type, w, h, added: new Date().toISOString() })
    space.total += blob.size
    if (spaceLow.value) say(tr(`Guardado. Atenção: o espaço está acabando. Esta casa usa ${megabytes(space.total)} de ${megabytes(HOME_LIMIT)}.`, `Stored. Note: space is running out. This home uses ${megabytes(space.total)} of ${megabytes(HOME_LIMIT)}.`))
    return { id, w, h }
  } catch {
    say(tr('Não guardei o arquivo. O navegador não tem mais espaço. Exporte a casa e libere espaço no aparelho.', 'The file was not stored. The browser has no more space. Export the home and free some space on the device.'))
    return null
  }
}
export async function savePdf(id: string) {
  const b = await storage.getPhoto(doc.home.id, id)
  if (!b) { say(tr('O arquivo não está neste aparelho.', 'The file is not on this device.')); return }
  saveAs(b, fileName(id).replace(/(\.pdf)?$/i, '.pdf'))
}
function saveAs(b: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(b); a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}

/**
 * Deletes photos that the home has not used for a week.
 * The time starts when they are first seen without use, because another tab can still undo to them.
 */
async function cleanPhotos() {
  const h = raw(), used = usedPhotos(h)
  const key = `planta.unused.${h.id}`, now = Date.now()
  const unused = (await storage.listPhotos(h.id)).filter(id => !used.has(id))
  let seen: Record<string, number> = {}
  try { seen = JSON.parse(read(key) ?? '{}') } catch { /* Starts again. */ }
  const old = unused.filter(id => seen[id] !== undefined && now - seen[id] > 7 * 864e5)
  write(key, JSON.stringify(Object.fromEntries(unused.filter(id => !old.includes(id)).map(id => [id, seen[id] ?? now]))))
  if (old.length && raw().id === h.id) await storage.removePhotos(h.id, old)
}

// --- One file ---

export function problemText(e: unknown): string {
  if (!(e instanceof FileError)) return tr('Não consegui ler os dados.', 'The data could not be read.')
  return {
    'not-json': tr('Este arquivo não é uma casa do Planta.', 'This file is not a Planta home.'),
    'not-planta': tr('Este arquivo não é uma casa do Planta.', 'This file is not a Planta home.'),
    newer: tr('Este arquivo é de uma versão mais nova do Planta. Atualize o aplicativo.', 'This file is from a newer Planta. Update the app.'),
    broken: tr(`O arquivo está danificado (${e.where}). Nada foi alterado.`, `The file is damaged (${e.where}). Nothing was changed.`),
  }[e.problem]
}
export async function exportFile(): Promise<{ name: string; blob: Blob }> {
  const h = snapshot()
  const { parts, missing } = await exportHome(h, p => storage.getPhoto(h.id, p))
  if (missing.length) say(tr(`${missing.length} foto(s) ou PDF(s) não foram encontrados e ficaram fora do arquivo.`, `${missing.length} photo(s) or PDF(s) were not found and are not in the file.`))
  return { name: `${slug()}-${today()}.planta.json`, blob: new Blob(parts, { type: 'application/json' }) }
}
const slug = (n = doc.home.name) => n.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').toLowerCase() || 'casa'
export async function download() {
  try { const f = await exportFile(); saveAs(f.blob, f.name) } catch { say(tr('Não consegui exportar. Feche outras abas e tente de novo.', 'The export did not work. Close other tabs and try again.')) }
}
/** Downloads the saved copy of a home, also when another home is open. */
export async function downloadStored(id: string) {
  try {
    await queue
    const h = (await storage.load(id))!.home, { parts } = await exportHome(h, p => storage.getPhoto(id, p))
    saveAs(new Blob(parts, { type: 'application/json' }), `${slug(h.name)}-${today()}.planta.json`)
  } catch { say(tr('Não consegui exportar esta casa.', 'This home could not be exported.')) }
}

/** Phones only share known kinds of files, and JSON is not one of them. The same text goes out as a .txt file. */
const asText = (b: Blob[], name: string) => new File(b, name.replace(/\.json$/, '.txt'), { type: 'text/plain' })
export const canShare = (() => { try { return navigator.canShare?.({ files: [asText([new Blob(['x'])], 'x.json')] }) ?? false } catch { return false } })()
export async function share() {
  const f = await exportFile()
  try { await navigator.share({ files: [asText([f.blob], f.name)], title: doc.home.name }) } catch (e) {
    // The browser forgets the tap when a large file takes long. Then the normal download still works.
    if ((e as Error).name !== 'AbortError') saveAs(f.blob, f.name)
  }
}

/** True when the dates of this app are already in a calendar. */
export const hasCalendar = () => read('planta.calendar') !== null
export function saveCalendar() {
  const text = calendarFile(doc.home, today(), { warranty: tr('Fim da garantia', 'End of warranty'), late: tr('Venceu em', 'It was due on') })
  saveAs(new Blob([text], { type: 'text/calendar' }), `${slug()}-prazos.ics`)
  write('planta.calendar', '1')
}

export interface Offer {
  data: ReturnType<typeof importHome>
  /** 'unreadable': a copy is here, but this version of the app cannot read it. */
  relation: Relation | 'unreadable'
  here: { changed: string; name: string } | null
  diff: Difference[]
  /** The saved copy that was compared. It must still be the same when the file takes its place. */
  rev: number | undefined
}
export const offer = shallowRef<Offer | null>(null)

/** Reads a file. A new home opens at once. For a home that is already here, the person sees the differences first. */
export async function offerFile(file: Blob): Promise<void> {
  const data = importHome(await file.text()), id = data.home.id
  const open = ui.ready && doc.home.id === id
  if (open) await saveNow()
  let found: Awaited<ReturnType<HomeStorage['load']>>
  try { found = await storage.load(id) } catch {
    offer.value = { data, relation: 'unreadable', here: null, diff: [], rev: undefined }
    ui.dialog = 'import'
    return
  }
  if (!found) { await acceptFile(data, false, 0); return }
  // After a conflict the saved copy is the one that the file would replace.
  const here = open && ui.save !== 'conflict' ? snapshot() : found.home
  const r = relation(here, data.home)
  if (r === 'same') {
    // The same home, but photos can be missing on one side.
    const have = new Set(await storage.listPhotos(id))
    for (const [k, b] of data.photos) if (!have.has(k)) { await storage.putPhoto(id, k, b); forgetPhoto(`${id}/${k}`) }
    if (!open) await switchHome(id)
    ui.ready = true; ui.dialog = null
    say(tr('O arquivo é igual à casa que está aqui. Nada mudou.', 'The file is the same as the home that is here. Nothing changed.'))
    return
  }
  offer.value = { data, relation: r, here: { changed: here.changed, name: here.name }, diff: differences(here, data.home), rev: found.rev }
  ui.dialog = 'import'
}
const forgetPhoto = (key: string) => { const u = urls.get(key); if (u) URL.revokeObjectURL(u); urls.delete(key); asked.delete(key) }

/** Puts the home of a file in the storage and opens it. */
export async function acceptFile(data: ReturnType<typeof importHome>, copy: boolean, was?: number): Promise<boolean> {
  // The home that the file replaces does not need another save.
  if (!(ui.ready && doc.home.id === data.home.id && !copy) && !(await canLeave())) return false
  else if (!copy && ui.save === 'conflict' && !confirm(tr('As últimas mudanças desta aba não foram salvas, e não estão nesta comparação. Trocar e perder essas mudanças?', 'The last changes of this tab are not saved, and they are not in this comparison. Replace and lose them?'))) return false
  await queue
  const h = data.home
  if (copy) { h.id = uid(); h.name = `${h.name} (${tr('cópia', 'copy')})` }
  let r: number
  try { r = await storage.replace(h, data.photos, copy ? 0 : was) } catch (e) {
    say(e instanceof ConflictError ? tr('A casa daqui mudou agora há pouco. Abra o arquivo de novo para comparar.', 'The home here changed a moment ago. Open the file again to compare.')
      : tr('Não consegui guardar. O navegador pode estar sem espaço. A casa que está aqui não mudou.', 'It was not stored. The browser may have no space. The home that is here did not change.'))
    return false
  }
  // Changes that were left behind can still be on another device. A new mark keeps later changes apart from them.
  if (offer.value?.relation !== 'fileNewer') device = newDevice(true)
  offer.value = null
  for (const k of [...urls.keys()]) if (k.startsWith(`${h.id}/`)) forgetPhoto(k)
  await refreshHomes()
  begin(h, r)
  ui.ready = true; ui.dialog = null
  say(tr(`Casa aberta: ${h.things.length} coisas, ${data.photos.size} fotos e PDFs.`, `Home opened: ${h.things.length} things, ${data.photos.size} photos and PDFs.`))
  return true
}

// --- Care ---

export const careOf = (at: CareTarget): Care | null => doc.home.care.find(c => c.at?.t === at.t && c.at.id === at.id) ?? null
export function openCare(id: string | null) { ui.careId = id; ui.view = 'care'; ui.sheet = false; ui.tool = 'select' }
/** Opens the record of a thing. It makes one when there is none. */
export function careFor(at: CareTarget, fallback = '') {
  let c = careOf(at)
  if (!c) { c = newCare({ ...at }, targetName(doc.home, at) || fallback); const made = c; edit(h => h.care.push(made)) }
  openCare(c.id)
}

// --- Selection ---

export type Target = { type: 'wall'; item: Wall } | { type: 'opening'; item: Opening } | { type: 'room'; item: Room } | { type: 'furniture'; item: Furniture } | { type: 'route'; item: Route } | { type: 'point'; item: Point }
export const selected = computed<Target | null>(() => {
  const s = ui.sel, f = floor.value
  if (!s || s.type === 'image') return null
  const list = { wall: f.walls, opening: f.openings, room: f.rooms, furniture: f.furniture, route: f.routes, point: f.points }[s.type] as { id: string }[]
  const item = list.find(x => x.id === s.id)
  return item ? ({ type: s.type, item } as Target) : null
})
export function select(type: NonNullable<Selection>['type'], id: string) { ui.sel = { type, id }; ui.sheet = true }
export function setTool(tool: Tool) {
  finishRoute()
  ui.tool = tool
  ui.fresh++
  if (tool === 'select') ui.circuit = null
  if (tool !== 'select') { ui.sel = null; ui.sheet = false }
}

export function removeSelected() {
  const s = selected.value
  if (!s) {
    if (ui.sel?.type === 'image') { edit(() => { floor.value.image = null }); ui.sel = null }
    return
  }
  const f = floor.value
  let lost = 0
  edit(h => {
    if (s.type === 'wall') lost = removeWall(f, s.item.id)
    else if (s.type === 'opening') f.openings = f.openings.filter(o => o.id !== s.item.id)
    else if (s.type === 'room') removeRoom(h, f, s.item.id)
    else if (s.type === 'furniture') removeFurniture(h, f, s.item.id)
    else if (s.type === 'route') f.routes = f.routes.filter(o => o.id !== s.item.id)
    else f.points = f.points.filter(o => o.id !== s.item.id)
  })
  ui.sel = null
  ui.sheet = false
  say(lost ? tr(`Parede removida, com ${lost} porta(s), janela(s) ou ponto(s).`, `Wall removed, with ${lost} opening(s) or point(s).`) : tr('Removido.', 'Removed.'), true)
}
export function deletePlace(id: string) {
  edit(h => removePlaces(h, [id]))
  if (ui.open?.id === id) ui.open = null
  say(tr('Lugar removido. As coisas dele ficaram sem lugar.', 'Place removed. Its things now have no place.'), true)
}

/** Says that records moved with a corner. */
export const sayMoved = (n: number) => { if (n) say(tr(`${n} registro(s) mantiveram a distância até o canto mais perto, e o canto mudou de lugar. Confira essas medidas.`, `${n} record(s) kept their distance to the nearest corner, and that corner moved. Check those measures.`), true) }
export function finishRoute() {
  const r = floor.value.routes.find(x => x.id === ui.routeId)
  ui.routeId = null
  if (r && r.points.length < 2) {
    edit(() => { floor.value.routes = floor.value.routes.filter(x => x !== r) })
    say(tr('O trajeto tinha só um canto e não foi guardado. Marque pelo menos dois.', 'The route had only one corner and was not kept. Mark at least two.'), true)
    return
  }
  if (r) select('route', r.id)
}

let toastTimer = 0
export function say(text: string, canUndoIt = false) {
  ui.toast = { text, undo: canUndoIt, at: Date.now() }
  clearTimeout(toastTimer)
  toastTimer = window.setTimeout(() => { ui.toast = null }, 6000)
}

// --- Moving between views ---

export function goWall(id: string, side: Side, drill: { s: number; z: number } | null = null) {
  ui.wallId = id; ui.side = side; ui.drill = drill && { s: drill.s, z: Math.round(drill.z) }; ui.view = 'wall'
  ui.tool = 'drill'
}
/** Opens the wall view for an element in a wall, on the side from which it was measured. */
export function goSpot(at: InWall) { ui.drill = null; ui.wallId = at.wall; ui.side = at.side; ui.view = 'wall'; ui.tool = 'select' }
export function flyTo(target: Parent, thing: string | null = null) {
  const ix = places.value
  const holder = holderOf(ix, target)
  const f = holder ? ix.furniture.get(holder)?.floor : ix.rooms.get(target.id)?.floor
  if (f) ui.floorId = f.id
  if (holder) ui.sel = { type: 'furniture', id: holder }
  ui.sheet = false
  ui.view = 'space'
  ui.fly = { target, thing, at: Date.now() }
}
export function openParent(p: Parent | null) { ui.open = p; ui.query = ''; ui.thingId = null; ui.lent = false; ui.view = 'things' }

/** The side of a wall that a person sees from a place on the plan. */
export function wallFrom(p: Vec, reach: number): { wall: Wall; side: Side; s: number } | null {
  const hit = wallNear(floor.value, p, reach)
  return hit && { wall: hit.wall, side: sideOf(hit.wall, p), s: toWall(frameOf(hit.wall), p).s }
}
/** A short name for a wall side: the room that it looks into, and a compass-free number. */
export function wallTitle(id: string, side: Side): string {
  const w = floor.value.walls.find(x => x.id === id)
  if (!w) return ''
  const rooms = faces.value.filter(f => f.edges.some(e => e.wall === id && e.side === side)).map(f => f.room?.name || tr('Cômodo sem nome', 'Unnamed room'))
  const spans = faceSpans(floor.value, w, side)
  const length = spans.reduce((n, s) => n + s.to - s.from, 0)
  return `${rooms.length ? [...new Set(rooms)].join(', ') : tr('Lado de fora', 'Outside')}, ${cm(length)}`
}

export function addFloor(up: boolean) {
  const levels = doc.home.floors.map(f => f.level)
  const level = up ? Math.max(...levels) + 1 : Math.min(...levels) - 1
  const f = newFloor(level > 0 ? tr(`${level}º andar`, `Floor ${level}`) : level === 0 ? tr('Térreo', 'Ground floor') : tr(`Subsolo ${-level}`, `Basement ${-level}`), level)
  edit(h => h.floors.push(f))
  ui.floorId = f.id; ui.sel = null
}
export const spotWall = (p: Point | Route): InWall | null => {
  const at = 'at' in p ? p.at : p.points.find(inWall)
  return at && inWall(at) ? at : null
}
