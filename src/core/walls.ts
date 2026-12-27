import type { Floor, Free, Opening, Side, Spot, Vec, Vec3, Wall } from './types'
import { inWall } from './types'
import { add, cross, dist, dot, len, lineCross, mul, nearestOnSegment, sub, subtractIntervals, unit } from './geometry'

/** Two ends join when they are at most this far apart (cm). */
export const JOIN = 1

/**
 * The frame of a wall. `s` runs from a to b on the centre line.
 * `q` is the distance from the centre line, positive to the side L.
 * L is on the left hand of a person who walks from a to b.
 */
export interface Frame { a: Vec; u: Vec; n: Vec; length: number; half: number }

export function frameOf(w: Wall): Frame {
  const d = sub(w.b, w.a)
  const u = unit(d)
  return { a: w.a, u, n: { x: u.y, y: -u.x }, length: len(d), half: w.thickness / 2 }
}
export const fromWall = (f: Frame, s: number, q: number): Vec => add(f.a, add(mul(f.u, s), mul(f.n, q)))
export function toWall(f: Frame, p: Vec): { s: number; q: number } {
  const d = sub(p, f.a)
  return { s: dot(d, f.u), q: dot(d, f.n) }
}
export const wallHeight = (floor: Floor, w: Wall) => w.height ?? floor.height
export const other = (side: Side): Side => (side === 'L' ? 'R' : 'L')
export const sideOf = (w: Wall, p: Vec): Side => (toWall(frameOf(w), p).q >= 0 ? 'L' : 'R')

/** The place across the wall of a depth measured from one side. */
export const depthToQ = (half: number, side: Side, depth: number) => (side === 'L' ? half - depth : depth - half)
export const qToDepth = (half: number, side: Side, q: number) => (side === 'L' ? half - q : q + half)

/**
 * A person looks at one side of the wall. Screen x grows to their right.
 * Seen from R, x follows s. Seen from L, x runs against s.
 */
export const sToView = (side: Side, s: number) => (side === 'R' ? s : -s)
export const viewToS = (side: Side, x: number) => (side === 'R' ? x : -x)

export interface Resolved extends Vec3 {
  /** Extra uncertainty in cm, because the depth in the wall is not known. */
  spread: number
}

/** The position on the plan, with z above this floor. Null when its wall does not exist. */
export function resolveSpot(floor: Floor, spot: Spot): Resolved | null {
  if (!inWall(spot)) return { x: spot.x, y: spot.y, z: spot.z, spread: spot.spread ?? 0 }
  const w = floor.walls.find(v => v.id === spot.wall)
  if (!w) return null
  const f = frameOf(w)
  const q = spot.depth === null ? 0 : depthToQ(f.half, spot.side, spot.depth)
  return { ...fromWall(f, spot.s, q), z: spot.z, spread: spot.depth === null ? f.half : 0 }
}

export function toFree(floor: Floor, spot: Spot): Free | null {
  const r = resolveSpot(floor, spot)
  return r && { x: r.x, y: r.y, z: r.z, ...(r.spread ? { spread: r.spread } : {}) }
}

export interface Outline {
  /** Plan polygon of the wall, with mitred corners. */
  poly: Vec[]
  /** Where each face starts and ends, as s. */
  L: [number, number]
  R: [number, number]
}

interface Arm { o: Vec; base: Vec; half: number; through: boolean; self: boolean }

function armsAt(walls: Wall[], w: Wall, p: Vec): Arm[] {
  const arms: Arm[] = []
  for (const v of walls) {
    const half = v.thickness / 2
    if (v.id === w.id) {
      const atA = dist(v.a, p) <= dist(v.b, p)
      arms.push({ o: unit(atA ? sub(v.b, v.a) : sub(v.a, v.b)), base: p, half, through: false, self: true })
    } else if (dist(v.a, v.b) < JOIN) continue
    else if (dist(v.a, p) <= JOIN) arms.push({ o: unit(sub(v.b, v.a)), base: v.a, half, through: false, self: false })
    else if (dist(v.b, p) <= JOIN) arms.push({ o: unit(sub(v.a, v.b)), base: v.b, half, through: false, self: false })
    else if (nearestOnSegment(p, v.a, v.b).d <= JOIN) {
      const u = unit(sub(v.b, v.a))
      arms.push({ o: u, base: v.a, half, through: true, self: false }, { o: mul(u, -1), base: v.a, half, through: true, self: false })
    }
  }
  return arms
}

/** The two corners of a wall end. `plus` is on the clockwise side of the direction into the wall. */
function endCorners(walls: Wall[], w: Wall, p: Vec): { plus: Vec; minus: Vec; through: boolean } {
  const arms = armsAt(walls, w, p)
  const me = arms.find(a => a.self)!
  const perp = { x: -me.o.y, y: me.o.x }
  const turn = (a: Arm) => {
    const t = Math.atan2(cross(me.o, a.o), dot(me.o, a.o))
    return t < 0 ? t + 2 * Math.PI : t
  }
  const rest = arms.filter(a => !a.self).map(a => ({ arm: a, t: turn(a) })).filter(r => r.t > 0.02 && r.t < 2 * Math.PI - 0.02)
  const corner = (sign: 1 | -1): Vec => {
    const plain = add(p, mul(perp, sign * me.half))
    if (!rest.length) return plain
    const next = rest.reduce((m, r) => ((sign === 1 ? r.t < m.t : r.t > m.t) ? r : m))
    const o = next.arm.o
    const face = add(next.arm.base, mul({ x: -o.y, y: o.x }, -sign * next.arm.half))
    const c = Math.abs(cross(me.o, o)) < 0.05 ? null : lineCross(plain, me.o, face, o)
    // A very sharp corner would give a long spike.
    return c && dist(c, p) <= 4 * Math.max(me.half, next.arm.half) ? c : plain
  }
  return { plus: corner(1), minus: corner(-1), through: rest.some(r => r.arm.through) }
}

export function wallOutline(floor: Pick<Floor, 'walls'>, w: Wall): Outline {
  const f = frameOf(w)
  const a = endCorners(floor.walls, w, w.a), b = endCorners(floor.walls, w, w.b)
  // Into the wall from a is +u, and its clockwise side is R. From b it is the reverse.
  const aR = a.plus, aL = a.minus, bL = b.plus, bR = b.minus
  const poly = [aL, bL, ...(b.through ? [] : [w.b]), bR, aR, ...(a.through ? [] : [w.a])]
  const s = (p: Vec) => toWall(f, p).s
  return { poly, L: [s(aL), s(bL)], R: [s(aR), s(bR)] }
}

/** The s interval that a polygon covers on the line q = level. */
function coveredOnLine(f: Frame, poly: Vec[], level: number): [number, number] | null {
  let lo = Infinity, hi = -Infinity
  const pts = poly.map(p => toWall(f, p))
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i], r = pts[(i + 1) % pts.length]
    if (p.q > level === r.q > level) continue
    const s = p.s + ((r.s - p.s) * (level - p.q)) / (r.q - p.q)
    lo = Math.min(lo, s); hi = Math.max(hi, s)
  }
  return lo < hi ? [lo, hi] : null
}

export interface Span { from: number; to: number }

/** The open parts of one side of a wall, between the walls that touch it. Measures start at these corners. */
export function faceSpans(floor: Pick<Floor, 'walls'>, w: Wall, side: Side): Span[] {
  const f = frameOf(w)
  const out = wallOutline(floor, w)[side]
  if (out[1] - out[0] < 0.1) return []
  const level = (side === 'L' ? 1 : -1) * (f.half + 0.05)
  const cuts: [number, number][] = []
  for (const v of floor.walls) {
    if (v.id === w.id) continue
    const c = coveredOnLine(f, wallOutline(floor, v).poly, level)
    if (c) cuts.push(c)
  }
  return subtractIntervals(out, cuts).filter(([a, b]) => b - a > 1).map(([from, to]) => ({ from, to }))
}

/**
 * The same parts, up to the corners that a person can see.
 * A wall can continue in another wall in one straight line. The joint is only on the plan, so no measure starts there.
 * The values can lie before the start or after the end of this wall.
 */
export function cornerSpans(floor: Pick<Floor, 'walls'>, w: Wall, side: Side): Span[] {
  const f = frameOf(w), own = faceSpans(floor, w, side)
  if (!own.length) return own
  const more: Span[] = []
  const seen = new Set([w.id])
  for (let ends = [w.a, w.b]; ends.length;) {
    const next: Vec[] = []
    for (const v of floor.walls) {
      if (seen.has(v.id) || v.thickness !== w.thickness || !ends.some(p => dist(p, v.a) <= JOIN || dist(p, v.b) <= JOIN)) continue
      const g = frameOf(v), along = dot(f.u, g.u)
      if (Math.abs(cross(f.u, g.u)) > 0.02) continue
      seen.add(v.id); next.push(v.a, v.b)
      for (const s of faceSpans(floor, v, along > 0 ? side : other(side))) {
        const [from, to] = [s.from, s.to].map(x => toWall(f, fromWall(g, x, 0)).s).sort((a, b) => a - b)
        more.push({ from, to })
      }
    }
    ends = next
  }
  return own.map(o => {
    const r = { ...o }
    for (let grew = true; grew;) {
      grew = false
      for (const m of more) {
        if (Math.abs(m.from - r.to) < 1.5 && m.to > r.to + 0.01) { r.to = m.to; grew = true }
        if (Math.abs(m.to - r.from) < 1.5 && m.from < r.from - 0.01) { r.from = m.from; grew = true }
      }
    }
    return r
  })
}

export function spanAt(spans: Span[], s: number): Span | null {
  if (!spans.length) return null
  const gap = (v: Span) => Math.max(v.from - s, s - v.to, 0)
  return spans.reduce((m, v) => (gap(v) < gap(m) ? v : m))
}

export const openingsOf = (floor: Floor, w: Wall): Opening[] =>
  floor.openings.filter(o => o.wall === w.id).sort((a, b) => a.s - b.s)

/** Solid boxes of a wall after the openings are cut out: s from, s to, z from, z to. */
export function solidParts(floor: Floor, w: Wall): { s0: number; s1: number; z0: number; z1: number }[] {
  const o = wallOutline(floor, w)
  const s0 = Math.min(o.L[0], o.R[0], 0), s1 = Math.max(o.L[1], o.R[1], frameOf(w).length)
  const top = wallHeight(floor, w)
  const holes = openingsOf(floor, w).map(h => ({ a: Math.max(s0, h.s - h.w / 2), b: Math.min(s1, h.s + h.w / 2), lo: h.sill, hi: Math.min(top, h.sill + h.h) }))
    .filter(h => h.b > h.a)
  const cuts = [...new Set([s0, s1, ...holes.flatMap(h => [h.a, h.b])])].sort((a, b) => a - b)
  const parts: { s0: number; s1: number; z0: number; z1: number }[] = []
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i], b = cuts[i + 1]
    if (b - a < 0.01) continue
    const here = holes.filter(h => h.a < (a + b) / 2 && h.b > (a + b) / 2).map(h => [h.lo, h.hi] as [number, number])
    for (const [z0, z1] of subtractIntervals([0, top], here)) {
      const last = parts.at(-1)
      if (last && Math.abs(last.s1 - a) < 0.01 && last.z0 === z0 && last.z1 === z1) last.s1 = b
      else parts.push({ s0: a, s1: b, z0, z1 })
    }
  }
  return parts
}

/** The nearest wall to a plan point. */
export function wallNear(floor: Floor, p: Vec, reach: number): { wall: Wall; s: number; q: number; d: number } | null {
  let best: { wall: Wall; s: number; q: number; d: number } | null = null
  for (const w of floor.walls) {
    const f = frameOf(w), c = toWall(f, p)
    const along = Math.max(0, -c.s, c.s - f.length)
    const d = Math.hypot(along, Math.max(0, Math.abs(c.q) - f.half))
    if (d <= reach && (!best || d < best.d || (d === best.d && Math.abs(c.q) < Math.abs(best.q)))) best = { wall: w, s: Math.min(Math.max(c.s, 0), f.length), q: c.q, d }
  }
  return best
}

/** Doors and windows that a route crosses. A pipe cannot run there, so the record is wrong. */
export function crossedOpenings(floor: Floor, points: Spot[]): Opening[] {
  return floor.openings.filter(o => points.some((p, i) => {
    const q = points[i + 1]
    if (!q || !inWall(p) || !inWall(q) || p.wall !== o.wall || q.wall !== o.wall) return false
    // Keeps the part of the line that is inside the opening, one axis at a time.
    let from = 0, to = 1
    for (const [a, b, low, high] of [[p.s, q.s, o.s - o.w / 2, o.s + o.w / 2], [p.z, q.z, o.sill, o.sill + o.h]]) {
      if (Math.abs(b - a) < 1e-9) { if (a <= low || a >= high) return false; continue }
      const t = [(low - a) / (b - a), (high - a) / (b - a)].sort((x, y) => x - y)
      from = Math.max(from, t[0]); to = Math.min(to, t[1])
    }
    return to - from > 1e-6 || (from === 0 && to === 1)
  }))
}
