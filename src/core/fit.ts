import type { Floor, Furniture, Opening, Vec } from './types'
import { furnitureKind } from './catalog'
import { add, dist, dot, mul, overlapDepth, rectCorners, sub, unit } from './geometry'
import { faceContains, type Face } from './rooms'
import { frameOf, fromWall, wallOutline } from './walls'

/** An overlap of less than this is a rounding error or a baseboard (cm). */
const SLACK = 1
/** The answer to "does it fit?" only forgives rounding errors (cm). */
const EXACT = 0.05
/** Free depth that a door or a passage needs on each side (cm). */
const PASSAGE = 50

export const footprint = (f: Pick<Furniture, 'x' | 'y' | 'w' | 'd' | 'rot'>) => rectCorners(f, f.w, f.d, f.rot)

/** The four main corners of a wall. They make a convex shape. */
export function wallQuad(floor: Floor, id: string): Vec[] | null {
  const w = floor.walls.find(v => v.id === id)
  if (!w) return null
  const f = frameOf(w), o = wallOutline(floor, w)
  return [fromWall(f, o.L[0], f.half), fromWall(f, o.L[1], f.half), fromWall(f, o.R[1], -f.half), fromWall(f, o.R[0], -f.half)]
}

/** The area that a door leaf crosses. Null for a sliding door or a gap. */
export function doorSweep(floor: Floor, o: Opening): Vec[] | null {
  const w = floor.walls.find(v => v.id === o.wall)
  if (!w || o.kind !== 'door' || o.sliding) return null
  const f = frameOf(w)
  const sign = o.swing === 'L' ? 1 : -1
  const dir = o.hinge === 'a' ? 1 : -1
  const hinge = fromWall(f, o.s - (dir * o.w) / 2, sign * f.half)
  const arc: Vec[] = [hinge]
  for (let i = 0; i <= 8; i++) {
    const t = (i / 8) * (Math.PI / 2)
    arc.push(add(hinge, add(mul(f.u, dir * Math.cos(t) * o.w), mul(f.n, sign * Math.sin(t) * o.w))))
  }
  return arc
}

function passages(floor: Floor, o: Opening): Vec[][] {
  const w = floor.walls.find(v => v.id === o.wall)
  if (!w || o.kind === 'window') return []
  const f = frameOf(w), a = o.s - o.w / 2 + 3, b = o.s + o.w / 2 - 3
  return [1, -1].map(k => [fromWall(f, a, k * f.half), fromWall(f, b, k * f.half), fromWall(f, b, k * (f.half + PASSAGE)), fromWall(f, a, k * (f.half + PASSAGE))])
}

export type Clash =
  | { type: 'furniture'; id: string; other: string }
  | { type: 'wall'; id: string; wall: string }
  | { type: 'door'; id: string; opening: string }
  | { type: 'passage'; id: string; opening: string }
  | { type: 'ceiling'; id: string }

const share = (a: string, b: string) => furnitureKind(a).shares?.includes(b) || furnitureKind(b).shares?.includes(a)

export function clashesOf(floor: Floor, item: Furniture, ignoreFurniture = false, slack = SLACK): Clash[] {
  const out: Clash[] = []
  const me = footprint(item)
  if (item.z + item.h > floor.height + 0.01) out.push({ type: 'ceiling', id: item.id })
  if (!ignoreFurniture) for (const o of floor.furniture) {
    if (o.id === item.id || share(o.kind, item.kind)) continue
    if (Math.min(o.z + o.h, item.z + item.h) - Math.max(o.z, item.z) <= slack) continue
    if (overlapDepth(me, footprint(o)) > slack) out.push({ type: 'furniture', id: item.id, other: o.id })
  }
  for (const w of floor.walls) {
    if (item.z >= (w.height ?? floor.height)) continue
    const quad = wallQuad(floor, w.id)
    if (quad && overlapDepth(me, quad) > slack) out.push({ type: 'wall', id: item.id, wall: w.id })
  }
  for (const o of floor.openings) {
    if (item.z >= o.sill + o.h) continue
    const sweep = doorSweep(floor, o)
    if (sweep && overlapDepth(me, sweep) > slack) out.push({ type: 'door', id: item.id, opening: o.id })
    else if (passages(floor, o).some(p => overlapDepth(me, p) > slack)) out.push({ type: 'passage', id: item.id, opening: o.id })
  }
  return out
}

export function allClashes(floor: Floor): Clash[] {
  const seen = new Set<string>()
  return floor.furniture.flatMap(f => clashesOf(floor, f)).filter(c => {
    if (c.type !== 'furniture') return true
    const key = [c.id, c.other].sort().join()
    return !seen.has(key) && seen.add(key)
  })
}

export interface Size { w: number; d: number; h: number }
export interface FitReport {
  /** wall: with the back on a wall. open: only away from the walls. moved: only without the present furniture. no: never. */
  result: 'wall' | 'open' | 'moved' | 'no'
  spot: { x: number; y: number; rot: number } | null
  tooTall: boolean
  /** It covers a window at the best place. */
  coversWindow: boolean
  /** The longest side of the room, and the longest free part of a wall for this depth. */
  longestWall: number
  /** It cannot stand up from a lying position, because its diagonal is higher than the ceiling. */
  cannotTilt: boolean
  /** Widest door of the room that lets it through. False when no door does. Null when the room has no door. */
  throughDoor: boolean | null
}

function search(floor: Floor, face: Face, item: Furniture, ignore: boolean): { x: number; y: number; rot: number; wall: boolean; window: boolean } | null {
  const ok = (x: number, y: number, rot: number) => {
    const f = { ...item, x, y, rot }
    return faceContains(face, f) && !clashesOf(floor, f, ignore, EXACT).length
  }
  const windows = floor.openings.filter(o => o.kind === 'window' && o.sill < item.z + item.h)
  let covering: { x: number; y: number; rot: number; wall: boolean; window: boolean } | null = null
  for (const e of face.edges) {
    const l = dist(e.a, e.b), u = unit(sub(e.b, e.a))
    if (l < item.w - EXACT) continue
    // The room is on the clockwise side of the edge.
    const inward = { x: -u.y, y: u.x }
    const rot = (Math.atan2(u.y, u.x) * 180) / Math.PI
    const slots: number[] = []
    const room = Math.max(0, l - item.w)
    for (let t = 0; t < room; t += 5) slots.push(t)
    slots.push(room)
    for (const t of slots) {
      const c = add(e.a, add(mul(u, t + item.w / 2), mul(inward, item.d / 2)))
      if (!ok(c.x, c.y, rot)) continue
      const spot = { x: c.x, y: c.y, rot: Math.round(rot * 100) / 100, wall: true }
      const window = windows.some(o => {
        if (o.wall !== e.wall) return false
        const w = floor.walls.find(v => v.id === e.wall)!, f = frameOf(w)
        const mid = dot(sub(c, f.a), f.u)
        return Math.abs(mid - o.s) < (item.w + o.w) / 2
      })
      if (!window) return { ...spot, window }
      covering ??= { ...spot, window }
    }
  }
  if (covering) return covering
  const xs = face.poly.map(p => p.x), ys = face.poly.map(p => p.y)
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const step = Math.max(5, Math.max(x1 - x0, y1 - y0) / 60)
  for (const rot of [0, 90, 45]) for (let x = x0; x <= x1; x += step) for (let y = y0; y <= y1; y += step) {
    if (ok(x, y, rot)) return { x, y, rot, wall: false, window: false }
  }
  return null
}

/** Looks for a place for a piece of furniture in a room. */
export function fitInRoom(floor: Floor, face: Face, size: Size, ignoreId = ''): FitReport {
  const area: Floor = { ...floor, furniture: floor.furniture.filter(f => f.id !== ignoreId) }
  const item: Furniture = { id: '?', kind: '?', name: '', x: 0, y: 0, z: 0, rot: 0, ...size, color: 0, photos: [], note: '' }
  const tooTall = size.h > floor.height
  const doors = floor.openings.filter(o => o.kind !== 'window' && face.walls.includes(o.wall))
  const [thin, mid] = [size.w, size.d, size.h].sort((a, b) => a - b)
  const report: FitReport = {
    result: 'no', spot: null, tooTall, coversWindow: false,
    longestWall: Math.max(0, ...face.edges.map(e => dist(e.a, e.b))),
    cannotTilt: !tooTall && size.h > size.d && Math.hypot(size.h, size.d) > floor.height,
    throughDoor: doors.length ? doors.some(o => thin <= o.w && mid <= o.h) : null,
  }
  if (tooTall) return report
  const now = search(area, face, item, false)
  const found = now ?? search(area, face, item, true)
  if (!found) return report
  report.result = now ? (now.wall ? 'wall' : 'open') : 'moved'
  report.spot = { x: found.x, y: found.y, rot: found.rot }
  report.coversWindow = found.window
  return report
}
