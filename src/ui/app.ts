import { computed, reactive, ref, shallowRef, toRaw } from 'vue'
import type { Floor, Furniture, Home, How, InWall, Opening, Parent, Point, PointKind, Room, Route, RouteKind, Side, Vec, Wall } from '../core/types'
import { inWall, newFloor, newHome, uid } from '../core/types'
import { LAYERS } from '../core/catalog'
import { demoHome } from '../core/demo'
import { removeFurniture, removePlaces, removeRoom, removeWall } from '../core/edit'
import { FileError, clearLostLinks, exportHome, importHome, usedPhotos } from '../core/file'
import { allClashes } from '../core/fit'
import { History } from '../core/history'
import { holderOf, indexPlaces } from '../core/places'
import { namedFaces } from '../core/rooms'
import { BrowserStorage, ConflictError, MemoryStorage, type HomeInfo, type HomeStorage } from '../core/storage'
import { faceSpans, frameOf, sideOf, toWall, wallNear } from '../core/walls'
import { formatArea, formatLength, formatNumber } from '../core/units'

export type View = 'plan' | 'space' | 'wall' | 'things'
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
  /** Asks the 3D view to go to a place. */
  fly: null as { target: Parent; thing: string | null; at: number } | null,
  save: 'saved' as SaveState,
  toast: null as { text: string; undo: boolean; at: number } | null,
  photo: null as { ids: string[]; at: number } | null,
  dialog: null as 'homes' | 'fit' | 'circuits' | 'help' | 'floors' | null,
  phone: false,
})

export const tr = (pt: string, en: string) => (ui.lang === 'pt' ? pt : en)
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
export function preview(change: (h: Home) => void): void { change(doc.home); touched.value++ }

/** Forgets every choice whose target is gone, so that new records cannot point to it. */
function dropLost() {
  const h = doc.home, has = (l: { id: string }[], id: string) => l.some(x => x.id === id)
  if (ui.circuit && !has(h.circuits, ui.circuit)) ui.circuit = null
  const o = ui.open
  if (o && !(o.t === 'place' ? has(h.places, o.id) : h.floors.some(f => has(o.t === 'room' ? f.rooms : f.furniture, o.id)))) ui.open = null
  if (ui.moving && !has(ui.moving.type === 'thing' ? h.things : h.places, ui.moving.id)) ui.moving = null
  if (ui.thingId && !has(h.things, ui.thingId)) ui.thingId = null
}

function show(h: Home | null) {
  if (!h) return
  doc.home = h
  steps.value++; touched.value++
  if (!h.floors.some(f => f.id === ui.floorId)) ui.floorId = h.floors[0].id
  if (ui.sel && ui.sel.type !== 'image' && !selected.value) ui.sel = null
  if (ui.routeId && !floor.value.routes.some(r => r.id === ui.routeId)) ui.routeId = null
  dropLost()
  if (!floor.value.walls.some(w => w.id === ui.wallId)) ui.drill = null
}
export function undo() { const h = log.undo<Home>(); show(h); if (h) saveSoon() }
export function redo() { const h = log.redo<Home>(); show(h); if (h) saveSoon() }
/** Forgets a drag that was not finished. */
export function cancelPreview() { show(log.current<Home>()) }

let timer = 0
let queue: Promise<unknown> = Promise.resolve()
/** Counts the changes. A save that ends after a newer change must not say "saved". */
let changes = 0
function saveSoon() {
  changes++
  if (ui.save === 'conflict') return
  if (ui.save !== 'memory') ui.save = 'saving'
  clearTimeout(timer)
  timer = window.setTimeout(saveNow, 400)
}
export function saveNow(): Promise<unknown> {
  clearTimeout(timer)
  if (ui.save === 'conflict') return queue
  const copy = JSON.parse(JSON.stringify(raw())) as Home
  const mine = changes
  queue = queue.then(async () => {
    if (copy.id !== doc.home.id) return
    try {
      rev = await storage.save(copy, rev)
      if (mine === changes && (ui.save === 'saving' || ui.save === 'error')) ui.save = 'saved'
    } catch (e) {
      ui.save = e instanceof ConflictError ? 'conflict' : 'error'
    }
  })
  return queue
}

// --- Homes ---

export const refreshHomes = async () => { homes.value = await storage.list() }

function begin(h: Home, revision: number) {
  rev = revision
  log = new History(h)
  Object.assign(ui, { sel: null, floorId: ([...h.floors].sort((a, b) => Math.abs(a.level) - Math.abs(b.level))[0]).id, open: null, thingId: null, moving: null, wallId: '', drill: null, routeId: null, query: '', tool: 'select', circuit: null, lent: false })
  if (ui.save !== 'memory') ui.save = 'saved'
  show(h)
  write('planta.last', h.id)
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
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush() })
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
/** Makes the photo smaller and removes hidden data, such as the place where it was taken. */
export async function addPhoto(file: Blob & { name?: string }, max = 1600): Promise<{ id: string; w: number; h: number } | null> {
  try {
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
    const blob = await new Promise<Blob | null>(ok => canvas.toBlob(ok, 'image/jpeg', 0.84))
    if (!blob) throw new Error('no image')
    const id = uid()
    await storage.putPhoto(doc.home.id, id, blob)
    doc.home.photos.push({ id, name: file.name ?? '', mime: blob.type, w, h, added: new Date().toISOString() })
    return { id, w, h }
  } catch {
    say(tr('Não consegui abrir esta imagem. Tente uma foto JPG ou PNG.', 'This picture did not open. Try a JPG or PNG photo.'))
    return null
  }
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
export async function exportFile(): Promise<{ name: string; text: string } | null> {
  const id = doc.home.id
  const { text, missing } = await exportHome(JSON.parse(JSON.stringify(raw())) as Home, p => storage.getPhoto(id, p))
  if (missing.length) say(tr(`${missing.length} foto(s) não foram encontradas e ficaram fora do arquivo.`, `${missing.length} photo(s) were not found and are not in the file.`))
  const slug = doc.home.name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '-').toLowerCase() || 'casa'
  return { name: `${slug}-${new Date().toISOString().slice(0, 10)}.planta.json`, text }
}
export async function download() {
  const f = await exportFile()
  if (!f) return
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([f.text], { type: 'application/json' }))
  a.download = f.name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 60000)
}
export function readFile(text: string) { return importHome(text) }
export async function acceptFile(data: ReturnType<typeof importHome>, copy: boolean): Promise<boolean> {
  if (!(await canLeave())) return false
  await queue
  const h = data.home
  if (copy) { h.id = uid(); h.name = `${h.name} (${tr('cópia', 'copy')})` }
  const r = await storage.replace(h, data.photos)
  for (const k of [...urls.keys()]) if (k.startsWith(`${h.id}/`)) { URL.revokeObjectURL(urls.get(k)!); urls.delete(k); asked.delete(k) }
  await refreshHomes()
  begin(h, r)
  ui.ready = true
  return true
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
export function goSpot(at: InWall) { ui.wallId = at.wall; ui.side = at.side; ui.view = 'wall'; ui.tool = 'select' }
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
