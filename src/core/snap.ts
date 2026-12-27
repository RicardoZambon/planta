import type { Floor, Furniture, Vec } from './types'
import { add, clamp, dist, dot, lineCross, mul, nearestOnSegment, sub, unit } from './geometry'
import type { Face } from './rooms'

export interface Snap { p: Vec; kind: 'end' | 'wall' | 'line' | 'grid' | 'free'; guides: [Vec, Vec][] }
const round = (v: number, g: number) => (g > 0 ? Math.round(v / g) * g : v)

/** Finds the best place for a wall end near the pointer. */
export function snapPoint(floor: Floor, p: Vec, reach: number, grid: number, from: Vec | null = null, skip: Vec[] = []): Snap {
  const ends = floor.walls.flatMap(w => [w.a, w.b]).filter(q => !skip.some(s => dist(s, q) < 1))
  const end = ends.filter(q => dist(q, p) <= reach && (!from || dist(q, from) > 1)).sort((a, b) => dist(a, p) - dist(b, p))[0]
  if (end) return { p: { ...end }, kind: 'end', guides: [] }

  if (from) {
    // Keep right angles and 45 degrees when the pointer is close to them.
    const d = sub(p, from), a = Math.atan2(d.y, d.x), step = Math.PI / 4
    const fixed = Math.round(a / step) * step
    if (Math.abs(a - fixed) < 0.1 || Math.abs(Math.sin(a - fixed)) * Math.hypot(d.x, d.y) < reach) {
      const u = { x: Math.round(Math.cos(fixed) * 1e9) / 1e9, y: Math.round(Math.sin(fixed) * 1e9) / 1e9 }
      const l = dot(d, u)
      let best: { l: number; guide: [Vec, Vec] } | null = null
      const offer = (at: Vec | null, guide: Vec) => {
        if (!at) return
        const m = dot(sub(at, from), u)
        if (m > 1 && Math.abs(m - l) <= reach && (!best || Math.abs(m - l) < Math.abs(best.l - l))) best = { l: m, guide: [guide, at] }
      }
      for (const w of floor.walls) {
        const at = lineCross(from, u, w.a, sub(w.b, w.a))
        if (at && nearestOnSegment(at, w.a, w.b).d < 1) offer(at, at)
      }
      if (!best) for (const q of ends) {
        offer(lineCross(from, u, q, { x: 1, y: 0 }), q)
        offer(lineCross(from, u, q, { x: 0, y: 1 }), q)
      }
      const hit = best as { l: number; guide: [Vec, Vec] } | null
      return { p: add(from, mul(u, hit ? hit.l : Math.max(0, round(l, grid)))), kind: 'line', guides: hit ? [hit.guide] : [] }
    }
  }
  let onWall: { at: Vec; d: number } | null = null
  for (const w of floor.walls) {
    if (skip.some(s => dist(s, w.a) < 1 || dist(s, w.b) < 1)) continue
    const n = nearestOnSegment(p, w.a, w.b)
    if (n.d <= Math.max(reach, w.thickness / 2) && (!onWall || n.d < onWall.d)) onWall = { at: n.at, d: n.d }
  }
  if (onWall) return { p: onWall.at, kind: 'wall', guides: [] }
  const guides: [Vec, Vec][] = []
  const align = (key: 'x' | 'y') => {
    const q = ends.filter(e => Math.abs(e[key] - p[key]) <= reach).sort((a, b) => Math.abs(a[key] - p[key]) - Math.abs(b[key] - p[key]))[0]
    return q ?? null
  }
  const qx = align('x'), qy = align('y')
  const at = { x: qx ? qx.x : round(p.x, grid), y: qy ? qy.y : round(p.y, grid) }
  if (qx) guides.push([qx, at])
  if (qy) guides.push([qy, at])
  return { p: at, kind: guides.length ? 'line' : grid ? 'grid' : 'free', guides }
}

/** Finds a corner of a new room. It uses the faces of the walls that are near. */
export function snapRoomCorner(floor: Floor, p: Vec, reach: number, grid: number): Snap {
  const guides: [Vec, Vec][] = []
  const at = { x: round(p.x, grid), y: round(p.y, grid) }
  for (const key of ['x', 'y'] as const) {
    const along = key === 'x' ? 'y' : 'x'
    let gap = reach
    for (const w of floor.walls) {
      if (Math.abs(w.a[key] - w.b[key]) > 0.1) continue
      for (const k of [-1, 1]) {
        const face = w.a[key] + (k * w.thickness) / 2
        if (Math.abs(face - p[key]) >= gap) continue
        gap = Math.abs(face - p[key]); at[key] = face
        guides[key === 'x' ? 0 : 1] = [{ [key]: face, [along]: w.a[along] } as unknown as Vec, { [key]: face, [along]: w.b[along] } as unknown as Vec]
      }
    }
  }
  const used = guides.filter(Boolean)
  return { p: at, kind: used.length ? 'line' : 'grid', guides: used }
}

/** Puts the back of a piece of furniture on the nearest wall face, and into the corner when it is close. */
export function snapFurniture(faces: Face[], item: Pick<Furniture, 'w' | 'd' | 'rot'>, p: Vec, reach: number, grid: number): { x: number; y: number; rot: number; wall: boolean } {
  let best: { x: number; y: number; rot: number; gap: number } | null = null
  for (const f of faces) for (const e of f.edges) {
    const l = dist(e.a, e.b), u = unit(sub(e.b, e.a)), inward = { x: -u.y, y: u.x }
    const d = sub(p, e.a)
    const off = dot(d, inward), t = dot(d, u)
    if (off < 0 || t < 0 || t > l) continue
    const gap = Math.abs(off - item.d / 2)
    if (off > item.d / 2 + reach || (best && gap >= best.gap)) continue
    let c = round(t, grid)
    if (l >= item.w) {
      c = clamp(c, item.w / 2, l - item.w / 2)
      if (c - item.w / 2 < 8) c = item.w / 2
      if (l - c - item.w / 2 < 8) c = l - item.w / 2
    }
    const at = add(e.a, add(mul(u, c), mul(inward, item.d / 2)))
    best = { ...at, rot: (Math.round((Math.atan2(u.y, u.x) * 180) / Math.PI * 100) / 100 + 360) % 360, gap }
  }
  if (best) return { x: best.x, y: best.y, rot: best.rot, wall: true }
  return { x: round(p.x, grid), y: round(p.y, grid), rot: item.rot, wall: false }
}

/** Free distances from a point of a wall to the corners, rounded to the grid from the nearest corner. */
export function snapAlong(s: number, from: number, to: number, grid: number, w = 0): number {
  const lo = from + w / 2, hi = to - w / 2
  if (hi <= lo) return (from + to) / 2
  const c = clamp(s, lo, hi)
  return clamp(c - from <= to - c ? lo + round(c - lo, grid) : hi - round(hi - c, grid), lo, hi)
}

