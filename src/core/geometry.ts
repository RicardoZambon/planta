import type { Vec, Vec3 } from './types'

export const EPS = 1e-6
export const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y })
export const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y })
export const mul = (a: Vec, k: number): Vec => ({ x: a.x * k, y: a.y * k })
export const dot = (a: Vec, b: Vec) => a.x * b.x + a.y * b.y
export const cross = (a: Vec, b: Vec) => a.x * b.y - a.y * b.x
export const len = (a: Vec) => Math.hypot(a.x, a.y)
export const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y)
export const unit = (a: Vec): Vec => { const l = len(a); return l < EPS ? { x: 1, y: 0 } : { x: a.x / l, y: a.y / l } }
export const lerp = (a: Vec, b: Vec, t: number): Vec => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })
export const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi)

/** The nearest point of the segment ab to p. t goes from 0 at a to 1 at b. */
export function nearestOnSegment(p: Vec, a: Vec, b: Vec): { t: number; at: Vec; d: number } {
  const ab = sub(b, a)
  const l2 = dot(ab, ab)
  const t = l2 < EPS * EPS ? 0 : clamp(dot(sub(p, a), ab) / l2, 0, 1)
  const at = lerp(a, b, t)
  return { t, at, d: dist(p, at) }
}

/** The crossing of two endless lines, or null when they are parallel. */
export function lineCross(p: Vec, d: Vec, q: Vec, e: Vec): Vec | null {
  const k = cross(d, e)
  if (Math.abs(k) < 1e-9 * Math.max(1, len(d) * len(e))) return null
  return add(p, mul(d, cross(sub(q, p), e) / k))
}

/** Positive when the points turn clockwise on the screen (y grows down). */
export function signedArea(poly: Vec[]): number {
  let s = 0
  for (let i = 0; i < poly.length; i++) s += cross(poly[i], poly[(i + 1) % poly.length])
  return s / 2
}

export function pointInPolygon(p: Vec, poly: Vec[]): boolean {
  let inside = false
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j]
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside
  }
  return inside
}

export function distToPolygonEdge(p: Vec, poly: Vec[]): number {
  let d = Infinity
  for (let i = 0; i < poly.length; i++) d = Math.min(d, nearestOnSegment(p, poly[i], poly[(i + 1) % poly.length]).d)
  return d
}

/** A point well inside the polygon, for a label. */
export function innerPoint(poly: Vec[], holes: Vec[][] = []): Vec {
  const xs = poly.map(p => p.x), ys = poly.map(p => p.y)
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  const score = (p: Vec) => {
    const inside = pointInPolygon(p, poly) && !holes.some(h => pointInPolygon(p, h))
    const d = Math.min(distToPolygonEdge(p, poly), ...holes.map(h => distToPolygonEdge(p, h)))
    return inside ? d : -d
  }
  let best = { x: (x0 + x1) / 2, y: (y0 + y1) / 2 }
  let bestScore = score(best)
  let step = Math.max(x1 - x0, y1 - y0) / 12
  for (let i = 0; i <= 12; i++) for (let j = 0; j <= 12; j++) {
    const p = { x: x0 + ((x1 - x0) * i) / 12, y: y0 + ((y1 - y0) * j) / 12 }
    const s = score(p)
    if (s > bestScore + 1) { best = p; bestScore = s }
  }
  while (step > 1) {
    let moved = false
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const p = { x: best.x + dx * step, y: best.y + dy * step }
      const s = score(p)
      if (s > bestScore + 0.01) { best = p; bestScore = s; moved = true }
    }
    if (!moved) step /= 2
  }
  return best
}

/** Corners of a turned rectangle. Order: back left, back right, front right, front left. */
export function rectCorners(c: Vec, w: number, d: number, rot: number): Vec[] {
  const r = (rot * Math.PI) / 180, cos = Math.cos(r), sin = Math.sin(r)
  return [[-w / 2, -d / 2], [w / 2, -d / 2], [w / 2, d / 2], [-w / 2, d / 2]]
    .map(([x, y]) => ({ x: c.x + x * cos - y * sin, y: c.y + x * sin + y * cos }))
}

/** How deep two convex polygons overlap. 0 or less means that they do not. */
export function overlapDepth(p: Vec[], q: Vec[]): number {
  let depth = Infinity
  for (const poly of [p, q]) for (let i = 0; i < poly.length; i++) {
    const e = unit(sub(poly[(i + 1) % poly.length], poly[i]))
    const n = { x: -e.y, y: e.x }
    const a = p.map(v => dot(v, n)), b = q.map(v => dot(v, n))
    depth = Math.min(depth, Math.min(Math.max(...a), Math.max(...b)) - Math.max(Math.min(...a), Math.min(...b)))
  }
  return depth
}

/** The part of the 3D segment pq where lo <= f <= hi. f is linear, with values fp and fq at the ends. */
export function clipByValue<T extends Record<string, number>>(p: T, q: T, fp: number, fq: number, lo: number, hi: number): [T, T] | null {
  if ((fp < lo && fq < lo) || (fp > hi && fq > hi)) return null
  let t0 = 0, t1 = 1
  const d = fq - fp
  if (Math.abs(d) > 1e-9) {
    const a = (lo - fp) / d, b = (hi - fp) / d
    t0 = Math.max(0, Math.min(a, b)); t1 = Math.min(1, Math.max(a, b))
    if (t0 > t1) return null
  }
  const at = (t: number) => Object.fromEntries(Object.keys(p).map(k => [k, p[k] + (q[k] - p[k]) * t])) as T
  return [at(t0), at(t1)]
}

export const dist3 = (a: Vec3, b: Vec3) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z)

/** Removes parts from an interval and returns what is left. */
export function subtractIntervals(from: [number, number], cuts: [number, number][]): [number, number][] {
  const out: [number, number][] = []
  let at = from[0]
  for (const [a, b] of [...cuts].sort((p, q) => p[0] - q[0])) {
    if (b <= at) continue
    if (a >= from[1]) break
    if (a > at) out.push([at, a])
    at = Math.max(at, b)
  }
  if (at < from[1]) out.push([at, from[1]])
  return out
}
