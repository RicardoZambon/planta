import type { Floor, Home, InWall, Opening, Parent, Route, Spot, Vec, Wall } from './types'
import { inWall, uid } from './types'
import { add, cross, dist, dot, len, mul, nearestOnSegment, sub, unit } from './geometry'
import { JOIN, cornerSpans, frameOf, fromWall, other, resolveSpot, toFree, toWall, type Frame } from './walls'
import { faceContains, findFaces, namedFaces, type FaceEdge } from './rooms'

/** Everything on a floor that sits in a wall. */
function hosted(floor: Floor, wallId: string): (Opening | InWall)[] {
  const spots = [...floor.points.map(p => p.at), ...floor.routes.flatMap(r => r.points)]
  return [...floor.openings.filter(o => o.wall === wallId), ...spots.filter((s): s is InWall => inWall(s) && s.wall === wallId)]
}

/**
 * Runs a change of wall ends and keeps the rest true:
 * walls that touch another wall follow it, elements in a wall stay where they are,
 * and room names stay in their rooms.
 */
export function changeWalls(floor: Floor, change: () => void): void {
  const before = new Map<string, Frame & { b: Vec }>(floor.walls.map(w => [w.id, { ...frameOf(w), a: { ...w.a }, b: { ...w.b } }]))
  const touching: { wall: Wall; end: 'a' | 'b'; host: Wall; s: number }[] = []
  for (const wall of floor.walls) for (const end of ['a', 'b'] as const) for (const host of floor.walls) {
    if (host === wall || dist(host.a, wall[end]) <= JOIN || dist(host.b, wall[end]) <= JOIN) continue
    const n = nearestOnSegment(wall[end], host.a, host.b)
    if (n.d <= JOIN) touching.push({ wall, end, host, s: n.t * frameOf(host).length })
  }
  const rooms = namedFaces(floor).filter(f => f.room).map(f => ({ room: f.room!, walls: f.walls }))

  change()

  const shift = (w: Wall) => {
    const old = before.get(w.id)
    if (!old) return 0
    const movedA = dist(old.a, w.a) > 1e-6, movedB = dist(old.b, w.b) > 1e-6
    return movedA && !movedB ? frameOf(w).length - old.length : 0
  }
  for (let pass = 0; pass < 3; pass++) for (const t of touching) {
    const old = before.get(t.host.id)!
    if (!floor.walls.includes(t.host)) continue
    if (dist(old.a, t.host.a) < 1e-6 && dist(old.b, t.host.b) < 1e-6) continue
    const f = frameOf(t.host)
    t.wall[t.end] = fromWall(f, Math.min(Math.max(t.s + shift(t.host), 0), f.length), 0)
  }
  for (const w of floor.walls) {
    const ds = shift(w)
    if (ds) for (const h of hosted(floor, w.id)) h.s += ds
  }
  if (rooms.length) {
    const faces = findFaces(floor.walls)
    const used = new Set<number>()
    for (const { room, walls } of rooms) {
      let best = -1, score = 0
      faces.forEach((f, i) => {
        if (used.has(i)) return
        const common = f.walls.filter(w => walls.includes(w)).length / Math.max(f.walls.length, walls.length)
        const s = common + (faceContains(f, room.at) ? 0.4 : 0)
        if (s > score) { score = s; best = i }
      })
      if (best >= 0) { used.add(best); room.at = { ...faces[best].label } }
    }
  }
}

/**
 * Runs a change that gives walls another length. The person measured pipes and doors from a corner,
 * so each one keeps its distance to the nearest corner. Returns how many moved with a corner because of that.
 */
function keepCorners(floor: Floor, change: () => void): number {
  const held = floor.walls.flatMap(w => {
    const items = hosted(floor, w.id)
    if (!items.length) return []
    const spans = { L: cornerSpans(floor, w, 'L'), R: cornerSpans(floor, w, 'R') }
    return items.flatMap(h => {
      const side = 'side' in h ? h.side : 'L', k = spans[side].findIndex(v => h.s >= v.from && h.s <= v.to)
      if (k < 0) return []
      const v = spans[side][k], first = h.s - v.from <= v.to - h.s
      return [{ w, h, side, k, count: spans[side].length, first, d: first ? h.s - v.from : v.to - h.s }]
    })
  })
  change()
  const now = new Map<string, ReturnType<typeof cornerSpans>>()
  let moved = 0
  for (const { w, h, side, k, count, first, d } of held) {
    const key = w.id + side, spans = now.get(key) ?? cornerSpans(floor, w, side)
    now.set(key, spans)
    if (spans.length !== count) continue
    const s = first ? spans[k].from + d : spans[k].to - d
    if (Math.abs(s - h.s) < 1e-6) continue
    h.s = s; moved++
  }
  return moved
}

/** Moves a corner with all walls that end there. Returns how many records moved with their corner. */
export function moveNode(floor: Floor, from: Vec, to: Vec): number {
  const at = { ...from }
  // A corner on top of the other end of its wall would leave a wall without a length.
  const here = (p: Vec) => dist(p, at) <= JOIN
  if (floor.walls.some(w => here(w.a) !== here(w.b) && dist(here(w.a) ? w.b : w.a, to) < 5)) return 0
  return keepCorners(floor, () => changeWalls(floor, () => {
    for (const w of floor.walls) for (const end of ['a', 'b'] as const) if (dist(w[end], at) <= JOIN) w[end] = { ...to }
  }))
}

/** The wall and the walls that continue it in a straight line. */
function straightGroup(floor: Floor, wall: Wall): Wall[] {
  const group = [wall]
  for (let i = 0; i < group.length; i++) {
    const g = group[i], u = unit(sub(g.b, g.a))
    for (const w of floor.walls) {
      if (group.includes(w) || Math.abs(cross(u, unit(sub(w.b, w.a)))) > 0.01) continue
      if ([w.a, w.b].some(p => dist(p, g.a) <= JOIN || dist(p, g.b) <= JOIN)) group.push(w)
    }
  }
  return group
}

/** Moves a wall sideways. The walls that end on it become longer or shorter. Returns how many records moved with their corner. */
export function moveWall(floor: Floor, wall: Wall, delta: Vec): number {
  const n = frameOf(wall).n
  const d = mul(n, dot(delta, n))
  if (len(d) < 1e-9) return 0
  const ends = straightGroup(floor, wall).flatMap(w => [{ ...w.a }, { ...w.b }])
  return keepCorners(floor, () => changeWalls(floor, () => {
    for (const w of floor.walls) for (const end of ['a', 'b'] as const) {
      if (ends.some(p => dist(p, w[end]) <= JOIN)) w[end] = add(w[end], d)
    }
  }))
}

/**
 * Gives one side of a room an exact length. It moves the wall at the end (or at the start) of that side.
 * Returns how many records moved with their corner, or null when this side cannot change.
 */
export function setEdgeLength(floor: Floor, edges: FaceEdge[], index: number, value: number, moveStart = false): number | null {
  const e = edges[index]
  const next = edges[(index + (moveStart ? edges.length - 1 : 1)) % edges.length]
  const wall = floor.walls.find(w => w.id === next.wall)
  const delta = value - dist(e.a, e.b)
  if (!wall || next.wall === e.wall || value < 1) return null
  const dir = mul(unit(sub(e.b, e.a)), moveStart ? -1 : 1)
  const n = frameOf(wall).n
  if (Math.abs(dot(dir, n)) < 0.1) return null
  return moveWall(floor, wall, mul(n, delta * dot(dir, n)))
}

/**
 * Changes the thickness of a wall. The corners next to it move, but the real pipes do not.
 * So everything in the walls next to it keeps its distance to the nearest corner.
 * Returns how many records and openings got a new position because of that.
 */
export function setThickness(floor: Floor, wall: Wall, thickness: number): number {
  return keepCorners(floor, () => { wall.thickness = thickness })
}

/**
 * Changes the height of a floor. Pipes in or on the ceiling go with it. Returns how many.
 */
export function setFloorHeight(floor: Floor, height: number): number {
  const by = height - floor.height, old = floor.height
  let moved = 0
  if (by) for (const p of [...floor.points.map(x => x.at), ...floor.routes.flatMap(r => r.points)]) if (p.z >= old - 0.5) { p.z += by; moved++ }
  floor.height = height
  return moved
}

function reverse(floor: Floor, w: Wall): void {
  const l = frameOf(w).length
  for (const h of hosted(floor, w.id)) {
    h.s = l - h.s
    if ('hinge' in h) { h.hinge = h.hinge === 'a' ? 'b' : 'a'; h.swing = other(h.swing) } else h.side = other(h.side)
  }
  ;[w.a, w.b] = [w.b, w.a]
}

/** Joins two walls in one straight line. Everything in the second wall goes to the first one. */
function joinWalls(floor: Floor, one: Wall, two: Wall): boolean {
  if (one.thickness !== two.thickness || one.height !== two.height) return false
  if (Math.abs(cross(unit(sub(one.b, one.a)), unit(sub(two.b, two.a)))) > 0.002) return false
  const meet = ([['a', 'a'], ['a', 'b'], ['b', 'a'], ['b', 'b']] as const).find(([p, q]) => dist(one[p], two[q]) <= JOIN)
  if (!meet || dot(sub(one[meet[0] === 'a' ? 'b' : 'a'], one[meet[0]]), sub(two[meet[1] === 'a' ? 'b' : 'a'], two[meet[1]])) > 0) return false
  if (meet[0] === 'a') reverse(floor, one)
  if (meet[1] === 'b') reverse(floor, two)
  const shift = toWall(frameOf(one), two.a).s
  for (const h of hosted(floor, two.id)) { h.wall = one.id; h.s += shift }
  one.b = { ...two.b }
  one.photos.push(...two.photos)
  if (two.note) one.note = [one.note, two.note].filter(Boolean).join('\n')
  floor.walls.splice(floor.walls.indexOf(two), 1)
  return true
}

/**
 * Adds a wall. Parts that already have a wall are left out,
 * and a part that continues a wall makes that wall longer.
 */
export function addWall(floor: Floor, a: Vec, b: Vec, thickness: number): Wall[] {
  if (dist(a, b) <= JOIN) return []
  const f = frameOf({ a, b, thickness } as Wall)
  const covered: [number, number][] = []
  for (const w of floor.walls) {
    const p = toWall(f, w.a), q = toWall(f, w.b)
    if (Math.abs(cross(f.u, unit(sub(w.b, w.a)))) > 0.02) continue
    if (Math.abs(p.q) <= JOIN && Math.abs(q.q) <= JOIN) covered.push([Math.min(p.s, q.s), Math.max(p.s, q.s)])
  }
  covered.sort((p, q) => p[0] - q[0])
  const free: [number, number][] = []
  let at = 0
  for (const [lo, hi] of covered) {
    if (hi <= at) continue
    if (lo >= f.length) break
    if (lo - at > JOIN) free.push([at, lo])
    at = Math.max(at, hi)
  }
  if (f.length - at > JOIN) free.push([at, f.length])

  const made: Wall[] = []
  for (const [lo, hi] of free) {
    const fresh: Wall = { id: uid(), a: snapToEnd(floor, fromWall(f, lo, 0)), b: snapToEnd(floor, fromWall(f, hi, 0)), thickness, height: null, photos: [], note: '' }
    floor.walls.push(fresh)
    // Use the stored object, because the list can wrap its values.
    let mine = floor.walls[floor.walls.length - 1]
    for (const w of [...floor.walls]) {
      if (w.id === mine.id || !floor.walls.some(v => v.id === w.id)) continue
      if (joinWalls(floor, w, mine)) mine = w
    }
    made.push(mine)
  }
  return made
}

function snapToEnd(floor: Floor, p: Vec): Vec {
  for (const w of floor.walls) for (const q of [w.a, w.b]) if (dist(p, q) <= JOIN) return { ...q }
  return p
}

/** Cuts a wall in two at s. */
export function splitWall(floor: Floor, wall: Wall, s: number): Wall | null {
  const f = frameOf(wall)
  if (s < 5 || s > f.length - 5) return null
  if (floor.openings.some(o => o.wall === wall.id && Math.abs(o.s - s) < o.w / 2)) return null
  const mid = fromWall(f, s, 0)
  const two: Wall = { ...wall, id: uid(), a: mid, b: { ...wall.b }, photos: [...wall.photos] }
  for (const h of hosted(floor, wall.id)) if (h.s > s) { h.wall = two.id; h.s -= s }
  wall.b = { ...mid }
  floor.walls.push(two)
  return two
}

/** Adds four walls around a free space of the given size. It uses walls that are already there. */
export function addRoomRect(floor: Floor, p: Vec, q: Vec, thickness: number, name: string): boolean {
  const x0 = Math.min(p.x, q.x), x1 = Math.max(p.x, q.x), y0 = Math.min(p.y, q.y), y1 = Math.max(p.y, q.y)
  if (x1 - x0 < 20 || y1 - y0 < 20) return false
  const axis = (key: 'x' | 'y', face: number, out: 1 | -1, lo: number, hi: number) => {
    const wish = face + (out * thickness) / 2
    const along = key === 'x' ? 'y' : 'x'
    let best = wish, gap = 2.01
    for (const w of floor.walls) {
      if (Math.abs(w.a[key] - w.b[key]) > 0.1) continue
      if (Math.min(w.a[along], w.b[along]) > hi || Math.max(w.a[along], w.b[along]) < lo) continue
      const d = Math.min(Math.abs(w.a[key] - wish), Math.abs(w.a[key] - (out * w.thickness) / 2 - face))
      if (d < gap) { gap = d; best = w.a[key] }
    }
    return best
  }
  const l = axis('x', x0, -1, y0, y1), r = axis('x', x1, 1, y0, y1), t = axis('y', y0, -1, x0, x1), b = axis('y', y1, 1, x0, x1)
  const c = [{ x: l, y: t }, { x: r, y: t }, { x: r, y: b }, { x: l, y: b }]
  for (let i = 0; i < 4; i++) addWall(floor, c[i], c[(i + 1) % 4], thickness)
  floor.rooms.push({ id: uid(), name, at: { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }, color: floor.rooms.length % 6 })
  return true
}

/** Removes a wall. Routes keep their position. Openings and points in the wall go away. */
export function removeWall(floor: Floor, id: string): number {
  for (const r of floor.routes) r.points = r.points.map(p => (inWall(p) && p.wall === id ? toFree(floor, p)! : p))
  const count = floor.openings.length + floor.points.length
  floor.openings = floor.openings.filter(o => o.wall !== id)
  floor.points = floor.points.filter(p => !(inWall(p.at) && p.at.wall === id))
  floor.walls = floor.walls.filter(w => w.id !== id)
  return count - floor.openings.length - floor.points.length
}

const inside = (p: Parent | null, t: Parent['t'], ids: Set<string>) => p !== null && p.t === t && ids.has(p.id)

/** Removes places with everything below them. The things in them stay, without a place. */
export function removePlaces(home: Home, ids: string[]): void {
  const gone = new Set(ids)
  for (let grew = true; grew;) {
    grew = false
    for (const p of home.places) if (!gone.has(p.id) && inside(p.parent, 'place', gone)) { gone.add(p.id); grew = true }
  }
  home.places = home.places.filter(p => !gone.has(p.id))
  for (const t of home.things) if (inside(t.at, 'place', gone)) t.at = null
}

export function removeFurniture(home: Home, floor: Floor, id: string): void {
  const ids = new Set([id])
  removePlaces(home, home.places.filter(p => inside(p.parent, 'furniture', ids)).map(p => p.id))
  for (const t of home.things) if (inside(t.at, 'furniture', ids)) t.at = null
  floor.furniture = floor.furniture.filter(f => f.id !== id)
}

export function removeRoom(home: Home, floor: Floor, id: string): void {
  const ids = new Set([id])
  removePlaces(home, home.places.filter(p => inside(p.parent, 'room', ids)).map(p => p.id))
  for (const t of home.things) if (inside(t.at, 'room', ids)) t.at = null
  floor.rooms = floor.rooms.filter(r => r.id !== id)
}

export function removeFloor(home: Home, id: string): void {
  const floor = home.floors.find(f => f.id === id)
  if (!floor || home.floors.length < 2) return
  for (const f of [...floor.furniture]) removeFurniture(home, floor, f.id)
  for (const r of [...floor.rooms]) removeRoom(home, floor, r.id)
  home.floors = home.floors.filter(f => f.id !== id)
}

export function removeCircuit(home: Home, id: string): void {
  home.circuits = home.circuits.filter(c => c.id !== id)
  for (const f of home.floors) for (const e of [...f.routes, ...f.points]) if (e.circuit === id) e.circuit = null
}

/** The points to add to a route, so that it follows the walls and does not cross the open room. */
export function routeStep(floor: Floor, prev: Spot | null, next: Spot): Spot[] {
  if (!prev) return [next]
  const p = resolveSpot(floor, prev), n = resolveSpot(floor, next)
  if (!p || !n) return [next]
  if (inWall(prev) && inWall(next)) {
    if (prev.wall === next.wall) return [next]
    const v = floor.walls.find(w => w.id === prev.wall)!, w = floor.walls.find(x => x.id === next.wall)!
    const f = frameOf(v), g = frameOf(w)
    const k = cross(f.u, g.u)
    if (Math.abs(k) < 0.05) return [next]
    const at = add(p, mul(f.u, cross(sub(n, p), g.u) / k))
    const s1 = toWall(f, at).s, s2 = toWall(g, at).s
    const reach = f.half + g.half + JOIN
    if (s1 < -reach || s1 > f.length + reach || s2 < -reach || s2 > g.length + reach) return [next]
    return [{ ...prev, s: s1 }, { ...next, s: s2, z: prev.z }, next]
  }
  if (inWall(prev) && !inWall(next)) return Math.abs(prev.z - next.z) > 1 ? [{ ...prev, z: next.z }, next] : [next]
  if (!inWall(prev) && inWall(next)) return Math.abs(prev.z - next.z) > 1 ? [{ ...next, z: prev.z }, next] : [next]
  return [next]
}

/**
 * Sockets and boxes that a conduit touches take its circuit, if they had none.
 * A panel never does: it holds all circuits.
 */
export function joinCircuit(f: Floor, r: Route) {
  if (r.kind !== 'conduit' || !r.circuit) return
  for (const p of f.points) {
    if (p.layer !== 'conduit' || p.circuit || p.kind === 'panel') continue
    const a = p.at
    if (r.points.some(q => inWall(a) ? inWall(q) && q.wall === a.wall && Math.abs(q.s - a.s) < 0.5 && Math.abs(q.z - a.z) < 0.5
      : !inWall(q) && Math.hypot(q.x - a.x, q.y - a.y, q.z - a.z) < 0.5)) p.circuit = r.circuit
  }
}
