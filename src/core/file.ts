import type { CareTarget, Clash, ClashGroup, Floor, Home, Parent, PhotoInfo, Source, Spot, Vec } from './types'
import { FORMAT, VERSION, inWall } from './types'
import { isDay } from './care'
import { LAYERS, POINTS } from './catalog'

/** One file with the whole home. Photos are inside, as base64 text. */
export interface PlantaFile {
  format: typeof FORMAT
  version: number
  exportedAt: string
  home: Home
  photos: Record<string, { mime: string; data: string }>
}

export type FileProblem = 'not-json' | 'not-planta' | 'newer' | 'broken'
export class FileError extends Error {
  readonly problem: FileProblem
  readonly where: string
  constructor(problem: FileProblem, where = '') {
    super(`${problem} ${where}`.trim())
    this.problem = problem
    this.where = where
  }
}

type Raw = Record<string, unknown>
const isRaw = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)

// --- Migrations: each step changes a file of version n into version n + 1. ---

const spotsOf = (floor: Raw): Raw[] => [
  ...((floor.routes as Raw[] | undefined) ?? []).flatMap(r => (r.points as Raw[] | undefined) ?? []),
  ...((floor.points as Raw[] | undefined) ?? []).map(p => p.at as Raw),
]

const MIGRATIONS: Record<number, (home: Raw) => void> = {
  // Version 1 always measured the depth from side L, had no slab, and kept only one loan.
  1: home => {
    for (const f of (home.floors as Raw[] | undefined) ?? []) {
      f.slab ??= 15
      for (const s of spotsOf(f)) if (isRaw(s) && 'wall' in s) s.side ??= 'L'
    }
    for (const t of (home.things as Raw[] | undefined) ?? []) {
      t.loans ??= t.lentTo ? [{ id: `${t.id}-loan`, to: t.lentTo, since: t.lentSince ?? '', back: null }] : []
      delete t.lentTo; delete t.lentSince
    }
  },
  // Version 2 had no care records and no marks of the devices.
  2: home => { home.care ??= []; home.seen ??= {}; home.changed ??= '' },
  // Version 3 could not be shared.
  3: home => { home.clashes ??= [] },
}

export function migrate(home: Raw, version: number): Raw {
  if (!Number.isInteger(version) || version < 1) throw new FileError('not-planta')
  if (version > VERSION) throw new FileError('newer')
  const copy = JSON.parse(JSON.stringify(home)) as Raw
  for (let v = version; v < VERSION; v++) MIGRATIONS[v](copy)
  return copy
}

// --- Reading: every field is checked, so that a damaged file cannot enter the app. ---

const LIMIT = 1e6
const bad = (where: string): never => { throw new FileError('broken', where) }
const num = (v: unknown, where: string, min = -LIMIT, max = LIMIT): number =>
  typeof v === 'number' && Number.isFinite(v) && v >= min && v <= max ? v : bad(where)
const str = (v: unknown, where: string): string => (typeof v === 'string' ? v : bad(where))
const text = (v: unknown): string => (typeof v === 'string' ? v : '')
const id = (v: unknown, where: string): string => (typeof v === 'string' && v.length > 0 && v.length < 200 ? v : bad(where))
const one = <T extends string>(v: unknown, list: readonly T[], where: string): T => (list.includes(v as T) ? (v as T) : bad(where))
const list = <T>(v: unknown, where: string, read: (r: Raw, where: string) => T): T[] => {
  if (v === undefined) return []
  if (!Array.isArray(v)) return bad(where)
  return v.map((x, i) => (isRaw(x) ? read(x, `${where}[${i}]`) : bad(`${where}[${i}]`)))
}
const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])
const maybe = <T>(v: unknown, read: (v: unknown) => T): T | null => (v === null || v === undefined ? null : read(v))
const vec = (v: unknown, where: string): Vec => (isRaw(v) ? { x: num(v.x, `${where}.x`), y: num(v.y, `${where}.y`) } : bad(where))

const spot = (v: unknown, w: string): Spot => {
  if (!isRaw(v)) return bad(w)
  if ('wall' in v) return { wall: id(v.wall, w), s: num(v.s, `${w}.s`), z: num(v.z, `${w}.z`), side: one(v.side, ['L', 'R'], `${w}.side`), depth: maybe(v.depth, d => num(d, `${w}.depth`)) }
  return { ...vec(v, w), z: num(v.z, `${w}.z`), ...(v.spread ? { spread: num(v.spread, `${w}.spread`, 0) } : {}) }
}
const source = (v: unknown, w: string): Source =>
  isRaw(v) ? { how: one(v.how, ['measured', 'photo', 'project', 'guess'], `${w}.how`), note: text(v.note) } : bad(w)
const parent = (v: unknown, w: string): Parent =>
  isRaw(v) ? { t: one(v.t, ['room', 'furniture', 'place'], w), id: id(v.id, w) } : bad(w)
const day = (v: unknown, w: string): string => (isDay(v) ? v : bad(w))
const target = (v: unknown, w: string): CareTarget =>
  isRaw(v) ? { t: one(v.t, ['furniture', 'thing', 'room', 'route', 'point'], w), id: id(v.id, w) } : bad(w)
const KINDS = LAYERS.map(l => l.kind)
const POINT_KINDS = POINTS.map(p => p.kind)

const readFloor = (f: Raw, w: string): Floor => ({
  id: id(f.id, w), name: text(f.name), level: num(f.level, `${w}.level`, -20, 200),
  height: num(f.height, `${w}.height`, 1), slab: num(f.slab, `${w}.slab`, 0),
  walls: list(f.walls, `${w}.walls`, (x, p) => ({
    id: id(x.id, p), a: vec(x.a, `${p}.a`), b: vec(x.b, `${p}.b`), thickness: num(x.thickness, `${p}.thickness`, 0.1),
    height: maybe(x.height, h => num(h, `${p}.height`, 0.1)), photos: strings(x.photos), note: text(x.note),
  })),
  openings: list(f.openings, `${w}.openings`, (x, p) => ({
    id: id(x.id, p), wall: id(x.wall, p), kind: one(x.kind, ['door', 'window', 'gap'], `${p}.kind`), s: num(x.s, `${p}.s`),
    w: num(x.w, `${p}.w`, 0.1), h: num(x.h, `${p}.h`, 0.1), sill: num(x.sill, `${p}.sill`, 0),
    hinge: one(x.hinge, ['a', 'b'], `${p}.hinge`), swing: one(x.swing, ['L', 'R'], `${p}.swing`), sliding: x.sliding === true,
  })),
  rooms: list(f.rooms, `${w}.rooms`, (x, p) => ({ id: id(x.id, p), name: text(x.name), at: vec(x.at, `${p}.at`), color: num(x.color, `${p}.color`, 0, 99) })),
  furniture: list(f.furniture, `${w}.furniture`, (x, p) => ({
    id: id(x.id, p), kind: str(x.kind, `${p}.kind`), name: text(x.name), x: num(x.x, `${p}.x`), y: num(x.y, `${p}.y`), z: num(x.z, `${p}.z`),
    rot: num(x.rot, `${p}.rot`), w: num(x.w, `${p}.w`, 0.1), d: num(x.d, `${p}.d`, 0.1), h: num(x.h, `${p}.h`, 0.1),
    color: num(x.color, `${p}.color`, 0, 99), photos: strings(x.photos), note: text(x.note),
  })),
  routes: list(f.routes, `${w}.routes`, (x, p) => ({
    id: id(x.id, p), kind: one(x.kind, KINDS, `${p}.kind`), name: text(x.name), diameter: num(x.diameter, `${p}.diameter`, 0.05),
    circuit: maybe(x.circuit, c => id(c, p)), points: list(x.points, `${p}.points`, (s, q) => spot(s, q)), source: source(x.source, `${p}.source`), photos: strings(x.photos),
  })),
  points: list(f.points, `${w}.points`, (x, p) => ({
    id: id(x.id, p), kind: one(x.kind, POINT_KINDS, `${p}.kind`), name: text(x.name), layer: one(x.layer, KINDS, `${p}.layer`), at: spot(x.at, `${p}.at`),
    w: num(x.w, `${p}.w`, 0.1), h: num(x.h, `${p}.h`, 0.1), circuit: maybe(x.circuit, c => id(c, p)), source: source(x.source, `${p}.source`), photos: strings(x.photos),
  })),
  image: maybe(f.image, v => {
    if (!isRaw(v)) return bad(`${w}.image`)
    return {
      photo: id(v.photo, `${w}.image`), ...vec(v, `${w}.image`), cmPerPx: num(v.cmPerPx, `${w}.image.cmPerPx`, 1e-6),
      w: num(v.w, `${w}.image.w`, 1), h: num(v.h, `${w}.image.h`, 1), opacity: num(v.opacity, `${w}.image.opacity`, 0, 1), visible: v.visible !== false,
    }
  }),
})

const readCircuit = (x: Raw, p: string) => ({ id: id(x.id, p), name: text(x.name), breaker: text(x.breaker), amps: maybe(x.amps, a => num(a, `${p}.amps`, 0)) })
const readPlace = (x: Raw, p: string): Home['places'][number] => ({
  id: id(x.id, p), kind: one(x.kind, ['shelf', 'drawer', 'door', 'box'], `${p}.kind`), name: text(x.name), parent: parent(x.parent, `${p}.parent`),
  col: num(x.col, `${p}.col`, 0, 99), height: maybe(x.height, h => num(h, `${p}.height`, 0.1)), order: num(x.order, `${p}.order`), photos: strings(x.photos),
})
const readThing = (x: Raw, p: string): Home['things'][number] => ({
  id: id(x.id, p), name: text(x.name), qty: num(x.qty, `${p}.qty`, 0), at: maybe(x.at, a => parent(a, `${p}.at`)), tags: strings(x.tags), note: text(x.note), photos: strings(x.photos),
  loans: list(x.loans, `${p}.loans`, (l, q) => ({ id: id(l.id, q), to: text(l.to), since: text(l.since), back: maybe(l.back, b => str(b, `${q}.back`)) })),
})
const readCare = (x: Raw, p: string): Home['care'][number] => ({
  id: id(x.id, p), at: maybe(x.at, a => target(a, `${p}.at`)), name: text(x.name),
  bought: maybe(x.bought, d => day(d, `${p}.bought`)), warranty: maybe(x.warranty, d => day(d, `${p}.warranty`)),
  tasks: list(x.tasks, `${p}.tasks`, (t, q) => ({ id: id(t.id, q), name: text(t.name), every: maybe(t.every, n => num(n, `${q}.every`, 1, 10000)), unit: one(t.unit, ['day', 'month', 'year'], `${q}.unit`), first: day(t.first, `${q}.first`) })),
  log: list(x.log, `${p}.log`, (s, q) => ({ id: id(s.id, q), date: day(s.date, `${q}.date`), task: maybe(s.task, t => id(t, q)), text: text(s.text), files: strings(s.files) })),
  files: strings(x.files), note: text(x.note),
})
const GROUPS: readonly ClashGroup[] = ['home', 'floors', 'walls', 'openings', 'rooms', 'furniture', 'routes', 'points', 'circuits', 'places', 'things', 'care']
const readClash = (x: Raw, p: string): Clash => {
  const group = one(x.group, GROUPS, `${p}.group`)
  const other = maybe(x.other, v => {
    if (!isRaw(v)) return bad(`${p}.other`)
    if (group === 'home') return { name: str(v.name, p) }
    if (group === 'floors') return readFloor(v, `${p}.other`)
    if (group === 'circuits') return readCircuit(v, p)
    if (group === 'places') return readPlace(v, p)
    if (group === 'things') return readThing(v, p)
    if (group === 'care') return readCare(v, p)
    // The parts of a floor have one reader. An empty floor around the part is enough for it.
    return (readFloor({ id: 'x', name: '', level: 0, height: 260, slab: 15, [group]: [v] }, p)[group] as unknown[])[0]
  })
  const h = isRaw(x.hidden) ? x.hidden : {}
  const { walls, routes, points } = readFloor({ id: 'x', name: '', level: 0, height: 260, slab: 15, walls: h.walls, routes: h.routes, points: h.points }, `${p}.hidden`)
  return { id: id(x.id, p), at: text(x.at), group, floor: maybe(x.floor, f => id(f, p)), item: id(x.item, p), name: text(x.name), by: text(x.by), fields: strings(x.fields), other, hidden: { walls, routes, points } }
}

/** Checks a home and returns a clean copy. It throws when a value is wrong. */
export function readHome(raw: unknown, repair = false): Home {
  if (!isRaw(raw)) return bad('home')
  const home: Home = {
    id: id(raw.id, 'home.id'), name: text(raw.name),
    floors: list(raw.floors, 'floors', readFloor),
    circuits: list(raw.circuits, 'circuits', readCircuit),
    places: list(raw.places, 'places', readPlace),
    things: list(raw.things, 'things', readThing),
    care: list(raw.care, 'care', readCare),
    clashes: list(raw.clashes, 'clashes', readClash),
    seen: isRaw(raw.seen) ? Object.fromEntries(Object.entries(raw.seen).map(([k, v]) => [k, num(v, 'seen', 0, 1e15)])) : {},
    changed: text(raw.changed),
    photos: list(raw.photos, 'photos', (x, p): PhotoInfo => ({ id: id(x.id, p), name: text(x.name), mime: str(x.mime, `${p}.mime`), w: num(x.w, `${p}.w`, 0), h: num(x.h, `${p}.h`, 0), added: text(x.added) })),
  }
  if (!home.floors.length) bad('floors')
  if (repair) clearLostLinks(home)
  checkLinks(home)
  return home
}

/**
 * Clears links to things that are gone: circuits, places, rooms and furniture. Nothing else is lost.
 * The app runs it after each change, so that a home that cannot be opened is never saved.
 * Returns how many links it cleared.
 */
export function clearLostLinks(home: Home): number {
  let n = 0
  const circuits = new Set(home.circuits.map(c => c.id))
  for (const f of home.floors) for (const e of [...f.routes, ...f.points]) if (e.circuit && !circuits.has(e.circuit)) { e.circuit = null; n++ }
  const holders = new Set(home.floors.flatMap(f => [...f.rooms.map(r => `room ${r.id}`), ...f.furniture.map(x => `furniture ${x.id}`)]))
  for (let size = -1; size !== home.places.length;) {
    size = home.places.length
    const places = new Set(home.places.map(p => p.id))
    const known = (p: Parent) => (p.t === 'place' ? places.has(p.id) : holders.has(`${p.t} ${p.id}`))
    if (home.places.some(p => !known(p.parent))) home.places = home.places.filter(p => known(p.parent))
    else for (const t of home.things) if (t.at && !known(t.at)) { t.at = null; n++ }
    n += size - home.places.length
  }
  const all = new Set([...holders, ...home.things.map(t => `thing ${t.id}`), ...home.floors.flatMap(f => [...f.routes.map(r => `route ${r.id}`), ...f.points.map(p => `point ${p.id}`)])])
  for (const c of home.care) if (c.at && !all.has(`${c.at.t} ${c.at.id}`)) { c.at = null; n++ }
  return n
}

/** A link to a missing element means that the file is damaged. Say it, and do not drop data in silence. */
function checkLinks(home: Home): void {
  const unique = (ids: string[], where: string) => { if (new Set(ids).size !== ids.length) bad(`${where}: id`) }
  const places = new Map(home.places.map(p => [p.id, p]))
  const rooms = new Set(home.floors.flatMap(f => f.rooms.map(r => r.id)))
  const furniture = new Set(home.floors.flatMap(f => f.furniture.map(x => x.id)))
  const circuits = new Set(home.circuits.map(c => c.id))
  unique(home.places.map(p => p.id), 'places'); unique(home.things.map(t => t.id), 'things'); unique(home.floors.map(f => f.id), 'floors')
  for (const f of home.floors) {
    const walls = new Set(f.walls.map(w => w.id))
    unique(f.walls.map(w => w.id), 'walls'); unique(f.furniture.map(w => w.id), 'furniture')
    unique([...f.routes, ...f.points].map(w => w.id), 'routes')
    for (const o of f.openings) if (!walls.has(o.wall)) bad(`openings ${o.id}`)
    for (const e of [...f.routes, ...f.points]) if (e.circuit && !circuits.has(e.circuit)) bad(`circuit ${e.circuit}`)
    for (const s of [...f.points.map(p => p.at), ...f.routes.flatMap(r => r.points)]) if (inWall(s) && !walls.has(s.wall)) bad(`wall ${s.wall}`)
  }
  const known = (p: Parent) => (p.t === 'place' ? places.has(p.id) : p.t === 'room' ? rooms.has(p.id) : furniture.has(p.id))
  for (const t of home.things) if (t.at && !known(t.at)) bad(`things ${t.id}`)
  unique(home.care.map(c => c.id), 'care')
  const thingIds = new Set(home.things.map(t => t.id)), lines = new Set(home.floors.flatMap(f => f.routes.map(r => r.id))), dots = new Set(home.floors.flatMap(f => f.points.map(p => p.id)))
  for (const c of home.care) if (c.at && !{ thing: thingIds, room: rooms, furniture, route: lines, point: dots }[c.at.t].has(c.at.id)) bad(`care ${c.id}`)
  for (const p of home.places) {
    if (!known(p.parent)) bad(`places ${p.id}`)
    let at: Parent | undefined = p.parent
    for (let i = 0; at?.t === 'place'; i++) {
      if (i > home.places.length) bad(`places ${p.id}`)
      at = places.get(at.id)?.parent
    }
  }
}

// --- One file, in and out ---

export async function toBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer())
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}
export function fromBase64(data: string, mime: string): Blob {
  const s = atob(data)
  const bytes = new Uint8Array(s.length)
  for (let i = 0; i < s.length; i++) bytes[i] = s.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

/** The ids of the photos that the model uses. */
export function usedPhotos(home: Home): Set<string> {
  const ids = [...home.places, ...home.things].flatMap(x => x.photos)
  // The version that was set aside keeps its photos too.
  for (const c of home.clashes) JSON.stringify([c.other, c.hidden], (k, v) => { if ((k === 'photos' || k === 'files') && Array.isArray(v)) ids.push(...v); if (k === 'photo' && typeof v === 'string') ids.push(v); return v })
  for (const c of home.care) ids.push(...c.files, ...c.log.flatMap(s => s.files))
  for (const f of home.floors) {
    ids.push(...[...f.walls, ...f.furniture, ...f.routes, ...f.points].flatMap(x => x.photos))
    if (f.image) ids.push(f.image.photo)
  }
  return new Set(ids)
}

export async function exportHome(home: Home, getPhoto: (id: string) => Promise<Blob | null>, now = new Date()): Promise<{ parts: string[]; missing: string[] }> {
  const used = usedPhotos(home)
  // Many short texts, because one text with all photos can be too long for the browser.
  const parts: string[] = []
  const missing: string[] = []
  for (const p of used) {
    // One file that cannot be read must not stop the copy of the rest.
    const blob = await getPhoto(p).catch(() => null)
    if (blob) parts.push(`${parts.length ? ',' : ''}${JSON.stringify(p)}:{"mime":${JSON.stringify(blob.type)},"data":"`, await toBase64(blob), '"}')
    else missing.push(p)
  }
  const head: Omit<PlantaFile, 'photos'> = { format: FORMAT, version: VERSION, exportedAt: now.toISOString(), home: { ...home, photos: home.photos.filter(p => used.has(p.id)) } }
  return { parts: [JSON.stringify(head).slice(0, -1), ',"photos":{', ...parts, '}}'], missing }
}

const IMAGE = /^(image\/(jpeg|png|webp|gif|avif)|application\/pdf)$/

export function importHome(content: string): { home: Home; photos: Map<string, Blob>; from: number; exported: string } {
  let raw: unknown
  try { raw = JSON.parse(content) } catch { throw new FileError('not-json') }
  if (!isRaw(raw) || raw.format !== FORMAT || !isRaw(raw.home)) throw new FileError('not-planta')
  const home = readHome(migrate(raw.home, raw.version as number))
  const photos = new Map<string, Blob>()
  for (const [key, v] of Object.entries(isRaw(raw.photos) ? raw.photos : {})) {
    if (!isRaw(v) || typeof v.data !== 'string' || !IMAGE.test(text(v.mime))) bad(`photos ${key}`)
    try { photos.set(key, fromBase64((v as { data: string }).data, text((v as Raw).mime))) } catch { bad(`photos ${key}`) }
  }
  return { home, photos, from: raw.version as number, exported: text(raw.exportedAt) }
}
