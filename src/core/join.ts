import type { Clash, ClashGroup, Floor, Home, Point, Route, Spot, Vec, Wall } from './types'
import { inWall, uid } from './types'
import { removeWall } from './edit'
import { clearLostLinks, readHome, usedPhotos } from './file'
import { cross, dist, dot } from './geometry'
import { JOIN, frameOf, fromWall, other as otherSide, toFree, toWall } from './walls'

/**
 * Joins two copies of one home that changed apart. `base` is the last copy that both sides had.
 *
 * - A change of one side only is taken.
 * - When both sides changed the same thing, the version of `theirs` stays in the home.
 *   The version of `mine` goes into `clashes`, until a person chooses.
 * - A thing that one side removed and the other side changed stays.
 * - The drill check reads the pipes in `clashes` too. A record that waits for a choice is never silent.
 */
export function join(base: Home | null, mine: Home, theirs: Home, who: { me: string; they: string }, now = new Date()): { home: Home; clashes: Clash[] } {
  const found: Clash[] = []
  const add = (c: Omit<Clash, 'id' | 'at'>) => { found.push({ ...c, id: uid(), at: now.toISOString() }) }
  const none = { walls: [], routes: [], points: [] }

  /** Joins lists by id. `floors` are the two sides of the floor that holds the list. */
  function lists<T extends Item>(group: ClashGroup, b: T[] | undefined, m: T[], t: T[], floor?: { id: string; mine: Floor }): T[] {
    // Without a change on one side the other list is taken as it is, also its order. Or two devices would save forever.
    if (b && same(m, b)) return t
    if (b && same(t, b)) return m
    const B = byId(b ?? []), M = byId(m), T = byId(t), out: T[] = []
    for (const id of order(b ?? [], m, t)) {
      const x = M.get(id), y = T.get(id), was = B.get(id)
      if (x && y) {
        const kept = item(group, was, x, y)
        const aside = item(group, was, y, x), fields = Object.keys(kept).filter(k => !same(kept[k as keyof T], aside[k as keyof T]))
        out.push(kept)
        if (fields.length) add({ group, floor: floor?.id ?? null, item: id, name: x.name ?? y.name ?? '', by: who.me, fields, other: aside, hidden: floor ? hiddenOf(group, x, floor.mine) : none })
        continue
      }
      const one = (x ?? y)!
      if (!was) { out.push(one); continue }
      if (same(one, was)) continue
      out.push(one)
      add({ group, floor: floor?.id ?? null, item: id, name: one.name ?? '', by: x ? who.they : who.me, fields: [], other: null, hidden: none })
    }
    return out
  }

  function floors(b: Floor | undefined, m: Floor, t: Floor): Floor {
    const at = { id: t.id, mine: m }
    const meta = item('floors', b && metaOf(b), metaOf(m), metaOf(t)), aside = item('floors', b && metaOf(b), metaOf(t), metaOf(m))
    const furniture = lists('furniture', b?.furniture, m.furniture, t.furniture, at)
    const mShape = shapeOf(m), tShape = shapeOf(t), bShape = b && shapeOf(b)
    // Positions in a wall are measured along that wall. When one side moved walls and the other side recorded something
    // in the walls of this floor, the two cannot be mixed: a pipe would land in the wrong place.
    const apart = !same(mShape, tShape) && (!b || !bShape || (!same(mShape, bShape) && !same(tShape, bShape))
      || (moved(b, m) && !same(boundOf(t), boundOf(b))) || (moved(b, t) && !same(boundOf(m), boundOf(b))))
    if (apart) {
      add({ group: 'floors', floor: t.id, item: t.id, name: m.name, by: who.me, fields: [...STRUCTURE], other: { ...m, ...meta, ...structureOf(m) }, hidden: differentHidden(m, t) })
      return { ...t, name: meta.name, image: meta.image, furniture }
    }
    const names = (['name', 'image'] as const).filter(k => !same(meta[k], aside[k]))
    if (names.length) add({ group: 'floors', floor: t.id, item: t.id, name: m.name, by: who.me, fields: names, other: { ...m, ...aside }, hidden: none })
    return {
      ...t, ...meta, furniture,
      walls: lists('walls', b?.walls, m.walls, t.walls, at), openings: lists('openings', b?.openings, m.openings, t.openings, at),
      rooms: lists('rooms', b?.rooms, m.rooms, t.rooms, at), routes: lists('routes', b?.routes, m.routes, t.routes, at), points: lists('points', b?.points, m.points, t.points, at),
    }
  }

  const B = byId(base?.floors ?? []), M = byId(mine.floors), T = byId(theirs.floors)
  const outFloors: Floor[] = []
  const floorIds = (l: Floor[]) => l.map(f => ({ id: f.id }))
  for (const id of base && same(floorIds(mine.floors), floorIds(base.floors)) ? order(theirs.floors, mine.floors, theirs.floors) : order(base?.floors ?? [], mine.floors, theirs.floors)) {
    const m = M.get(id), t = T.get(id), b = B.get(id)
    if (m && t) { outFloors.push(floors(b, m, t)); continue }
    const one = (m ?? t)!
    if (b && same(one, b)) continue
    outFloors.push(one)
    if (b) add({ group: 'floors', floor: id, item: id, name: one.name, by: m ? who.they : who.me, fields: [], other: null, hidden: none })
  }
  const nameKept = pick(base?.name, mine.name, theirs.name)
  const home: Home = {
    id: theirs.id, name: nameKept,
    floors: outFloors.length ? outFloors : theirs.floors,
    circuits: lists('circuits', base?.circuits, mine.circuits, theirs.circuits),
    places: lists('places', base?.places, mine.places, theirs.places),
    things: lists('things', base?.things, mine.things, theirs.things),
    care: lists('care', base?.care, mine.care, theirs.care),
    photos: [...new Map([...theirs.photos, ...mine.photos].map(p => [p.id, p])).values()],
    clashes: [],
    seen: Object.fromEntries([...new Set([...Object.keys(mine.seen), ...Object.keys(theirs.seen)])].map(k => [k, Math.max(mine.seen[k] ?? 0, theirs.seen[k] ?? 0)])),
    changed: mine.changed > theirs.changed ? mine.changed : theirs.changed,
  }
  if (nameKept !== pick(base?.name, theirs.name, mine.name)) add({ group: 'home', floor: null, item: home.id, name: mine.name, by: who.me, fields: ['name'], other: { name: mine.name }, hidden: none })

  // Ana puts box 1 into box 2, and Bia puts box 2 into box 1. Each is fine alone, but together nothing holds them.
  const theirPlaces = byId(theirs.places)
  const unring = () => { for (let ring = ringOf(home.places); ring; ring = ringOf(home.places)) {
    for (const p of ring) {
      const t = theirPlaces.get(p.id)
      if (!t || same(t.parent, p.parent)) continue
      add({ group: 'places', floor: null, item: p.id, name: p.name, by: who.me, fields: ['parent'], other: JSON.parse(JSON.stringify(p)) as Item, hidden: none })
      home.places = home.places.map(x => (x.id === p.id ? { ...x, parent: t.parent } : x))
    }
  } }
  unring()

  // One side put something into a thing that the other side removed. The thing comes back.
  for (let again = true; again;) {
    again = false
    for (const [group, id] of missing(home)) {
      const side = [mine, theirs].find(h => has(h, group, id))
      if (!side) continue
      bring(home, side, group, id)
      add({ group, floor: floorWith(side, id)?.id ?? null, item: id, name: nameIn(side, group, id), by: side === mine ? who.they : who.me, fields: [], other: null, hidden: none })
      again = true
      break
    }
  }
  unring()
  // An older clash goes away when one side settled it.
  const old = byId(base?.clashes ?? []), mc = byId(mine.clashes), tc = byId(theirs.clashes)
  const open = [...new Map([...theirs.clashes, ...mine.clashes].map(c => [c.id, c])).values()].filter(c => (mc.has(c.id) && tc.has(c.id)) || !old.has(c.id))
  // The connection can break after the other side got this same clash. It is not written down twice.
  const fresh = found.filter(c => !open.some(o => o.group === c.group && o.item === c.item && o.floor === c.floor && same(o.other, c.other)))
  home.clashes = open.concat(fresh)
  const plain = JSON.parse(JSON.stringify(home)) as Home
  clearLostLinks(plain)
  const used = usedPhotos(plain)
  plain.photos = plain.photos.filter(p => used.has(p.id) || mine.photos.some(q => q.id === p.id) || theirs.photos.some(q => q.id === p.id))
  return { home: plain, clashes: fresh }
}

/** Places that hold each other in a circle, or null. */
function ringOf(places: Home['places']): Home['places'] | null {
  const by = byId(places)
  for (const p of places) {
    const way = [p]
    for (let at = p; at.parent.t === 'place';) {
      const up = by.get(at.parent.id)
      if (!up) break
      const i = way.indexOf(up)
      if (i >= 0) return way.slice(i)
      way.push(up); at = up
    }
  }
  return null
}

/**
 * Ends a clash. 'other' puts the version that was set aside into the home.
 * `done` is false when that version has no place in the home any more. The clash then stays.
 * A choice of a floor or a wall shows only a few numbers. So it never decides about a pipe or a point in silence:
 * - `kept` counts those that only the version that goes has. They stay, because losing one is worse.
 * - `asked` counts those that are different in the two versions. Each one becomes a clash of its own.
 */
export function settle(home: Home, id: string, choice: 'keep' | 'other', now = new Date()): Settled {
  const c = home.clashes.find(x => x.id === id), no = { done: false, kept: 0, asked: 0 }
  if (!c) return no
  const before = JSON.stringify(home)
  const r = choose(home, c, choice, now)
  if (!r) return no
  home.clashes = home.clashes.filter(x => x !== c)
  clearLostLinks(home)
  // A home that cannot be read again would be lost for everybody.
  try { readHome(JSON.parse(JSON.stringify(home)), true) } catch { Object.assign(home, JSON.parse(before)); return no }
  return { done: true, ...r }
}
export interface Settled { done: boolean; kept: number; asked: number }

function choose(home: Home, c: Clash, choice: 'keep' | 'other', now: Date): Omit<Settled, 'done'> | null {
  const quiet = { kept: 0, asked: 0 }
  const floor = home.floors.find(f => f.id === c.floor)
  const other = c.other ? copy(c.other as Item) : null
  if (c.group === 'floors' && other && floor && c.fields.includes('walls')) {
    if (choice === 'keep') return bringHidden(home, floor, other as unknown as Floor, c.by, now)
    const leaves = copy(floor)
    for (const k of c.fields) (floor as unknown as Record<string, unknown>)[k] = (other as unknown as Record<string, unknown>)[k]
    return bringHidden(home, floor, leaves, '', now)
  }
  if (choice === 'keep') return quiet
  if (c.group === 'home') { home.name = (c.other as { name: string }).name; return quiet }
  if (c.group === 'floors') {
    if (!other) { if (home.floors.length < 2) return null; home.floors = home.floors.filter(f => f.id !== c.item) }
    else if (floor) for (const k of c.fields) (floor as unknown as Record<string, unknown>)[k] = (other as unknown as Record<string, unknown>)[k]
    else home.floors.push(other as unknown as Floor)
    return quiet
  }
  const holder = (c.floor === null ? home : floor) as unknown as Record<string, Item[]> | undefined
  if (!holder) return null
  if (!other && c.group === 'walls') {
    // Pipes and points can be in this wall by now. They stay at their place on the plan.
    const inIt = floor!.points.filter(p => inWall(p.at) && p.at.wall === c.item)
    for (const p of inIt) p.at = toFree(floor!, p.at) ?? p.at
    const kept = inIt.length + floor!.routes.filter(r => wallsOf(r).includes(c.item)).length
    removeWall(floor!, c.item)
    return { kept, asked: 0 }
  }
  if (!other) { holder[c.group] = holder[c.group].filter(x => x.id !== c.item); return quiet }
  if (floor && c.group === 'openings' && !floor.walls.some(w => w.id === (other as unknown as { wall: string }).wall)) return null
  // The walls can be others by now.
  if (floor && (c.group === 'routes' || c.group === 'points')) toWallsOf(other as unknown as Route | Point, { ...floor, walls: c.hidden.walls }, floor)
  const list = holder[c.group], was = list.find(x => x.id === c.item)
  const next = was ? ({ ...was, ...Object.fromEntries(c.fields.map(k => [k, (other as unknown as Record<string, unknown>)[k]])) } as Item) : other
  holder[c.group] = was ? list.map(x => (x === was ? next : x)) : [...list, next]
  return c.group === 'places' && ringOf(home.places) ? (holder[c.group] = list, null) : quiet
}

const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T
/** Brings the pipes and points of the floor version that goes into the floor that stays. */
function bringHidden(home: Home, floor: Floor, leaves: Floor, by: string, now: Date): Omit<Settled, 'done'> {
  let kept = 0, asked = 0
  const near = (v: unknown) => JSON.stringify(sorted(v), (_k, x: unknown) => (typeof x === 'number' ? Math.round(x * 1e4) / 1e4 : x))
  const bring = <T extends Route | Point>(group: 'routes' | 'points', here: T[], there: T[]) => {
    for (const e of copy(there)) {
      toWallsOf(e, leaves, floor)
      const mine = here.find(x => x.id === e.id)
      if (!mine) { here.push(e); kept++; continue }
      if (near(mine) === near(e)) continue
      asked++
      if (home.clashes.some(o => o.group === group && o.item === e.id && o.floor === floor.id && near(o.other) === near(e))) continue
      const fields = [...new Set([...Object.keys(mine), ...Object.keys(e)])].filter(k => near(mine[k as keyof T]) !== near(e[k as keyof T]))
      home.clashes.push(copy({ id: uid(), at: now.toISOString(), group, floor: floor.id, item: e.id, name: e.name, by, fields, other: e as unknown as Item, hidden: hiddenOf(group, e, floor) }))
    }
  }
  bring('routes', floor.routes, leaves.routes); bring('points', floor.points, leaves.points)
  // A room that holds something stays too.
  const held = new Set([...home.places.map(p => p.parent), ...home.things.map(t => t.at), ...home.care.map(x => x.at)].flatMap(p => (p?.t === 'room' ? [p.id] : [])))
  for (const r of leaves.rooms) if (held.has(r.id) && !home.floors.some(f => f.rooms.some(x => x.id === r.id))) floor.rooms.push(copy(r))
  return { kept, asked }
}

/** Moves a pipe or point from the walls of one floor version to the walls of another one. */
function toWallsOf(e: Route | Point, from: Floor, to: Floor) {
  const rise = to.height - from.height
  const move = (p: Spot): Spot => {
    // What is in or on the ceiling goes with it, as when a person changes the height.
    const z = p.z >= from.height - 0.5 ? p.z + rise : p.z
    if (!inWall(p)) return { ...p, z }
    const old = from.walls.find(w => w.id === p.wall), w = to.walls.find(x => x.id === p.wall)
    if (!old) return { ...p, z }
    const inside = (v: Wall, s: number): Spot => ({ ...p, wall: v.id, s, z, side: dot(frameOf(old).u, frameOf(v).u) < 0 ? otherSide(p.side) : p.side, depth: p.depth !== null && p.depth > v.thickness ? null : p.depth })
    if (w && same(old.a, w.a) && same(old.b, w.b)) return inside(w, p.s)
    const f = frameOf(old), at = fromWall(f, p.s, 0)
    if (w) {
      // A cut wall has its rest in another wall, and a joined wall has another one in it. No corner moved then, so the
      // place on the plan counts.
      const part = [w, ...pieces(old, w, to.walls)], joined = pieces(w, old, from.walls).length > 0
      const there = part.length > 1 || joined ? part.find(v => on(v, at)) : undefined
      if (there) return inside(there, toWall(frameOf(there), at).s)
      // Else the person measured from a corner, and the pipe keeps its distance to the nearest one.
      const g = frameOf(w), d = Math.min(p.s, f.length - p.s), first = p.s <= f.length / 2 === dot(f.u, g.u) >= 0
      if (d <= g.length) return inside(w, first ? d : g.length - d)
    }
    return { ...toFree(from, p)!, z }
  }
  if ('points' in e) e.points = e.points.map(move)
  else e.at = move(e.at)
}
/** The walls that go on from the end of `short` in one line, and cover an end of `long` that `short` does not reach. */
const pieces = (long: Wall, short: Wall, walls: Wall[]) => walls.filter(v => v.id !== short.id && Math.abs(cross(frameOf(v).u, frameOf(long).u)) < 0.01
  && [long.a, long.b].some(q => on(v, q) && !on(short, q)) && touch(v, short))
const touch = (v: Wall, w: Wall) => [v.a, v.b].some(q => dist(q, w.a) <= JOIN || dist(q, w.b) <= JOIN)
/** True when the place is on the centre line of the wall. */
const on = (w: Wall, p: Vec) => { const f = frameOf(w), t = toWall(f, p); return Math.abs(t.q) <= JOIN && t.s >= -JOIN && t.s <= f.length + JOIN }

// --- What belongs together ---

interface Item { id: string; name?: string }
/** Fields that make sense only together. They are never mixed from two sides. */
const UNITS: Partial<Record<ClashGroup, string[][]>> = {
  furniture: [['x', 'y', 'z', 'rot', 'w', 'd', 'h']],
  places: [['parent', 'col', 'height', 'order']],
  walls: [['a', 'b', 'thickness', 'height']],
}
/** Records about hidden things are taken whole. Half of a pipe from each side would be a pipe that nobody saw. */
const WHOLE = new Set<ClashGroup>(['openings', 'routes', 'points', 'circuits'])
const SETS = new Set(['photos', 'files', 'tags'])
const NESTED = new Set(['loans', 'tasks', 'log'])
const STRUCTURE = ['height', 'slab', 'level', 'walls', 'openings', 'rooms', 'routes', 'points'] as const

const byId = <T extends { id: string }>(l: T[]) => new Map(l.map(x => [x.id, x]))
/** The order of the base, then the new ones. Both sides get the same order. */
function order(b: { id: string }[], m: { id: string }[], t: { id: string }[]): string[] {
  const here = new Set([...m, ...t].map(x => x.id)), old = b.map(x => x.id).filter(id => here.has(id)), known = new Set(old)
  return [...old, ...[...here].filter(id => !known.has(id)).sort()]
}
const sorted = (v: unknown): unknown => Array.isArray(v) ? v.map(sorted)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v
const same = (a: unknown, b: unknown) => a === b || JSON.stringify(sorted(a)) === JSON.stringify(sorted(b))
/** The changed one of two values. When both changed, the second wins. */
const pick = <T>(b: T | undefined, m: T, t: T): T => (b !== undefined && same(t, b) ? m : t)

/** One element from both sides. When a field changed on both sides, `t` wins. */
function item<T extends object>(group: ClashGroup | 'nested', b: T | undefined, m: T, t: T): T {
  if (same(m, t)) return t
  if (group !== 'nested' && WHOLE.has(group)) return pick(b, m, t)
  const out = { ...t } as unknown as Record<string, unknown>, B = b as unknown as Record<string, unknown> | undefined, M = m as unknown as Record<string, unknown>, T = t as unknown as Record<string, unknown>
  const units = (group !== 'nested' && UNITS[group]) || []
  const together = new Set(units.flat())
  for (const u of units) {
    const part = (x: Record<string, unknown> | undefined): object | undefined => x && Object.fromEntries(u.map(k => [k, x[k]]))
    Object.assign(out, pick(part(B), part(M)!, part(T)!))
  }
  for (const k of new Set([...Object.keys(m), ...Object.keys(t)])) {
    if (together.has(k)) continue
    if (SETS.has(k)) out[k] = sets(B?.[k] as string[] | undefined, M[k] as string[], T[k] as string[])
    else if (NESTED.has(k)) out[k] = nested(B?.[k] as Item[] | undefined, M[k] as Item[], T[k] as Item[])
    else out[k] = pick(B?.[k], M[k], T[k])
  }
  return out as T
}
function sets(b: string[] = [], m: string[], t: string[]): string[] {
  const all = new Set([...b, ...[...m, ...t].filter(x => !b.includes(x)).sort()])
  return [...all].filter(x => (b.includes(x) ? m.includes(x) && t.includes(x) : true))
}
function nested(b: Item[] = [], m: Item[], t: Item[]): Item[] {
  const B = byId(b), M = byId(m), T = byId(t)
  return order(b, m, t).flatMap(id => {
    const x = M.get(id), y = T.get(id), was = B.get(id)
    if (x && y) return [item('nested', was, x, y)]
    const one = (x ?? y)!
    return was && same(one, was) ? [] : [one]
  })
}

const metaOf = (f: Floor) => ({ id: f.id, name: f.name, image: f.image, height: f.height, slab: f.slab, level: f.level })
const structureOf = (f: Floor) => Object.fromEntries(STRUCTURE.map(k => [k, f[k]]))
const wallShape = (w: Wall) => ({ id: w.id, a: w.a, b: w.b, thickness: w.thickness, height: w.height })
const shapeOf = (f: Floor) => ({ height: f.height, slab: f.slab, level: f.level, walls: f.walls.map(wallShape).sort((a, b) => (a.id < b.id ? -1 : 1)) })
const boundOf = (f: Floor) => [f.openings, f.routes, f.points]
/** True when a wall of the base is gone or changed, or the floor has other heights. New walls alone move nothing. */
function moved(b: Floor, f: Floor): boolean {
  const now = byId(f.walls)
  return b.height !== f.height || b.slab !== f.slab || b.level !== f.level || b.walls.some(w => { const n = now.get(w.id); return !n || !same(wallShape(w), wallShape(n)) })
}

// --- Hidden things of the version that was set aside ---

const wallsOf = (e: Route | Point) => ('points' in e ? e.points : [e.at]).filter(inWall).map(s => s.wall)
function hiddenOf(group: ClashGroup, x: Item, floor: Floor): Clash['hidden'] {
  if (group !== 'routes' && group !== 'points') return { walls: [], routes: [], points: [] }
  const e = x as unknown as Route | Point, ids = new Set(wallsOf(e))
  // The walls next to them tell later whether a wall was joined with another one.
  const own = floor.walls.filter(w => ids.has(w.id))
  return { walls: floor.walls.filter(w => own.some(v => v === w || touch(v, w))), routes: 'points' in e ? [e] : [], points: 'points' in e ? [] : [e] }
}
/** The pipes and points of one floor that are not at the same place on the other one. */
function differentHidden(m: Floor, t: Floor): Clash['hidden'] {
  const key = (f: Floor, e: Route | Point) => [e, wallsOf(e).map(id => { const w = f.walls.find(v => v.id === id); return w && wallShape(w) })]
  const other = <T extends Route | Point>(mine: T[], theirs: T[]) => mine.filter(e => { const o = theirs.find(x => x.id === e.id); return !o || !same(key(m, e), key(t, o)) })
  const routes = other(m.routes, t.routes), points = other(m.points, t.points), ids = new Set([...routes, ...points].flatMap(wallsOf))
  return { walls: m.walls.filter(w => ids.has(w.id)), routes, points }
}

// --- Links ---

type Linked = 'circuits' | 'places' | 'rooms' | 'furniture'
const floorWith = (h: Home, id: string) => h.floors.find(f => [...f.rooms, ...f.furniture].some(x => x.id === id))
const has = (h: Home, g: Linked, id: string) => (g === 'circuits' || g === 'places' ? h[g].some(x => x.id === id) : h.floors.some(f => f[g].some(x => x.id === id)))
const nameIn = (h: Home, g: Linked, id: string) => (g === 'circuits' || g === 'places' ? h[g] : h.floors.flatMap(f => f[g] as Item[])).find(x => x.id === id)?.name ?? ''
function missing(h: Home): [Linked, string][] {
  const out: [Linked, string][] = []
  const want = (g: Linked, id: string) => { if (!has(h, g, id)) out.push([g, id]) }
  for (const f of h.floors) for (const e of [...f.routes, ...f.points]) if (e.circuit) want('circuits', e.circuit)
  for (const p of [...h.places.map(x => x.parent), ...h.things.flatMap(x => (x.at ? [x.at] : []))]) want(p.t === 'place' ? 'places' : p.t === 'room' ? 'rooms' : 'furniture', p.id)
  return out
}
function bring(h: Home, from: Home, g: Linked, id: string) {
  if (g === 'circuits') { h.circuits.push(from.circuits.find(x => x.id === id)!); return }
  if (g === 'places') { h.places.push(from.places.find(x => x.id === id)!); return }
  const f = floorWith(from, id)!
  const to = h.floors.find(x => x.id === f.id)
  if (!to) { h.floors.push({ ...f, furniture: [], rooms: [], [g]: (f[g] as Item[]).filter(x => x.id === id) }); return }
  ;(to[g] as Item[]).push((f[g] as Item[]).find(x => x.id === id)!)
}
