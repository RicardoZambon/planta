import type { Floor, Home, How, PointKind, RouteKind, Side, Source, Wall } from './types'
import { inWall } from './types'
import { clipByValue, dot, nearestOnSegment } from './geometry'
import { depthToQ, cornerSpans, frameOf, openingsOf, qToDepth, resolveSpot, spanAt, toWall, wallHeight, wallOutline, type Span } from './walls'

/**
 * How far a record can be from the truth, in cm.
 * These numbers are a choice of this app. They do not come from a norm.
 */
export const MARGIN: Record<How, number> = { measured: 3, photo: 6, project: 15, guess: 30 }
/** Elements up to this distance are listed. */
export const LIST_REACH = 50
/** Boxes go about this deep into the wall. */
const BOX_DEPTH = 6
/** A route that ends this near to a box goes into it. */
const FEED = 5

/** What the drill check reads. Versions that wait for a choice count too. */
export type Plan = Pick<Home, 'floors'> & Partial<Pick<Home, 'clashes'>>

/** The height of a floor above the ground floor. */
export function elevation(home: Pick<Home, 'floors'>, floor: Floor): number {
  const sorted = [...home.floors].sort((a, b) => a.level - b.level)
  const at = new Map<string, number>()
  let z = 0
  sorted.forEach((f, i) => {
    at.set(f.id, z)
    // A level that is not on the plan still takes space. It counts as high as the floor below it.
    z += (f.height + f.slab) * Math.max(1, (sorted[i + 1]?.level ?? 0) - f.level)
  })
  const zero = sorted.find(f => f.level >= 0) ?? sorted[0]
  return (at.get(floor.id) ?? 0) - (at.get(zero.id) ?? 0)
}

interface SZ { s: number; z: number }
interface SZQ extends SZ { q: number; [k: string]: number }

/** A hidden element, seen in the frame of one wall. */
export interface WallElement {
  type: 'route' | 'point'
  id: string
  floor: string
  layer: RouteKind
  pointKind: PointKind | null
  name: string
  circuit: string | null
  source: Source
  /** Pieces of a route, on the centre line. */
  lines: [SZQ, SZQ][]
  /** The outline of a point. */
  box: { s0: number; s1: number; z0: number; z1: number } | null
  /** Half of the diameter. 0 for a point. */
  radius: number
  /** Extra uncertainty along the wall, from an unknown depth in another wall. */
  extra: number
  /** Where it is across the wall. Null when the depth is not known. */
  q: [number, number] | null
  /** False when it is only near the wall: in the floor, the ceiling or another wall. */
  inside: boolean
  /** Pipes and wires that end at this point, in any wall. */
  feeds: { layer: RouteKind; circuit: string | null }[]
  /** The person whose version this is, when two versions wait for a choice. */
  aside?: string
}

/**
 * Everything recorded in a wall or close to it. The wall view and the drill check both use this.
 * A long drill comes out on the other side. `drill` adds the space that it reaches there.
 */
export function wallElements(home: Plan, floor: Floor, wall: Wall, drill?: { side: Side; depth: number }): WallElement[] {
  const f = frameOf(wall)
  const out1 = drill ? Math.max(0, drill.depth - wall.thickness) : 0
  const beyondL = drill?.side === 'R' ? out1 : 0, beyondR = drill?.side === 'L' ? out1 : 0
  const base = elevation(home, floor)
  const out: WallElement[] = []
  const normal = (fl: Floor, id: string) => { const w = fl.walls.find(v => v.id === id); return w ? frameOf(w) : null }

  const waiting = (home.clashes ?? []).flatMap(c => {
    // The floor can be gone in the kept version. Then the pipes are checked at the height of this floor.
    const of = home.floors.find(x => x.id === c.floor) ?? floor
    return c.hidden.routes.length + c.hidden.points.length ? [{ fl: { ...of, walls: c.hidden.walls, routes: c.hidden.routes, points: c.hidden.points }, dz: elevation(home, of) - base, aside: { aside: c.by } }] : []
  })
  const all = [...home.floors.map(x => ({ fl: x, dz: elevation(home, x) - base, aside: {} })), ...waiting]
  /** All corners of all routes. A route that this wall does not see can still go into a box that it sees. */
  const corners = all.flatMap(({ fl, dz }) => fl.routes.flatMap(r => r.points.flatMap(p => { const at = resolveSpot(fl, p); return at ? [{ r, x: at.x, y: at.y, z: at.z + dz, spread: at.spread }] : [] })))
  for (const { fl, dz, aside } of all) {
    for (const r of fl.routes) {
      const radius = r.diameter / 2
      const margin = MARGIN[r.source.how]
      const pts = r.points.map(p => {
        const at = resolveSpot(fl, p)
        if (!at) return null
        const n = inWall(p) ? normal(fl, p.wall)!.n : null
        const c = toWall(f, at)
        const v: SZQ = { s: c.s, q: c.q, z: at.z + dz }
        return { v, es: at.spread * (n ? Math.abs(dot(n, f.u)) : 1), eq: at.spread * (n ? Math.abs(dot(n, f.n)) : 1), own: fl === floor && inWall(p) && p.wall === wall.id, open: at.spread > 0 }
      }).filter(p => p !== null)
      const lines: [SZQ, SZQ][] = []
      let extra = 0, known = true, inside = false
      let q0 = Infinity, q1 = -Infinity
      // A route with only one point still counts.
      const pairs = pts.length === 1 ? [[pts[0], pts[0]]] : pts.slice(1).map((p, i) => [pts[i], p])
      for (const [a, b] of pairs) {
        const own = a.own && b.own
        const eq = Math.max(a.eq, b.eq)
        const reach = f.half + radius + eq + margin
        const part = own ? ([a.v, b.v] as [SZQ, SZQ]) : clipByValue(a.v, b.v, a.v.q, b.v.q, -reach - beyondR, reach + beyondL)
        if (!part) continue
        lines.push(part)
        if (!own) extra = Math.max(extra, a.es, b.es)
        if (a.open || b.open) known = false
        q0 = Math.min(q0, part[0].q, part[1].q); q1 = Math.max(q1, part[0].q, part[1].q)
        if (own || Math.min(Math.abs(part[0].q), Math.abs(part[1].q)) <= f.half + eq || part[0].q * part[1].q < 0) inside = true
      }
      if (lines.length) out.push({ type: 'route', id: r.id, floor: fl.id, layer: r.kind, pointKind: null, name: r.name, circuit: r.circuit, source: r.source, lines, box: null, radius, extra, q: known ? [q0, q1] : null, inside, feeds: [], ...aside })
    }
    for (const p of fl.points) {
      const at = resolveSpot(fl, p.at)
      if (!at) continue
      const c = toWall(f, at), z = at.z + dz
      const own = fl === floor && inWall(p.at) && p.at.wall === wall.id
      const host = inWall(p.at) ? normal(fl, p.at.wall) : null
      let hw = p.w / 2, hq = 0, hz = p.h / 2
      if (!host) { hw = hq = Math.max(p.w, p.h) / 2; hz = BOX_DEPTH }
      else if (!own) {
        const along = Math.abs(dot(host.u, f.u)), across = Math.abs(dot(host.n, f.u))
        hw = (along * p.w) / 2 + across * (BOX_DEPTH + at.spread)
        hq = (across * p.w) / 2 + along * (BOX_DEPTH + at.spread)
      }
      const g = host ?? { a: at, u: { x: 1, y: 0 }, n: { x: 0, y: 1 }, length: 0, half: BOX_DEPTH }, c0 = toWall(g, at)
      const wide = host ? p.w / 2 : hw
      const feeds = corners.filter(k => { const t = toWall(g, k); return Math.abs(t.s - c0.s) <= wide + FEED && Math.abs(k.z - z) <= hz + FEED && Math.abs(t.q - c0.q) <= 2 * g.half + at.spread + k.spread }).map(k => ({ layer: k.r.kind, circuit: k.r.circuit }))
      const margin = MARGIN[p.source.how]
      if (!own && (c.q - hq > f.half + margin + beyondL || c.q + hq < -f.half - margin - beyondR)) continue
      let q: [number, number] | null = null
      if (own && inWall(p.at) && p.at.depth !== null) {
        const front = depthToQ(f.half, p.at.side, 0), back = depthToQ(f.half, p.at.side, Math.max(p.at.depth, Math.min(BOX_DEPTH, wall.thickness)))
        q = [Math.min(front, back), Math.max(front, back)]
      } else if (!own) q = [c.q - hq, c.q + hq]
      out.push({
        type: 'point', id: p.id, floor: fl.id, layer: p.layer, pointKind: p.kind, name: p.name, circuit: p.circuit, source: p.source,
        lines: [], box: { s0: c.s - hw, s1: c.s + hw, z0: z - hz, z1: z + hz }, radius: 0, extra: 0, q, inside: own || Math.abs(c.q) - hq <= f.half, feeds, ...aside,
      })
    }
  }
  return out
}

/** The nearest place of an element to a point on the wall, and the distance to its edge. */
export function nearestOn(e: WallElement, s: number, z: number): { s: number; z: number; q: number | null; edge: number } {
  if (e.box) {
    const at = { s: Math.min(Math.max(s, e.box.s0), e.box.s1), z: Math.min(Math.max(z, e.box.z0), e.box.z1) }
    return { ...at, q: null, edge: Math.hypot(at.s - s, at.z - z) }
  }
  let best = { s: 0, z: 0, q: null as number | null, edge: Infinity }
  for (const [a, b] of e.lines) {
    const n = nearestOnSegment({ x: s, y: z }, { x: a.s, y: a.z }, { x: b.s, y: b.z })
    if (n.d - e.radius < best.edge) best = { s: n.at.x, z: n.at.y, q: e.q ? a.q + (b.q - a.q) * n.t : null, edge: n.d - e.radius }
  }
  return best
}

/** The recorded places across the wall, for all parts of an element within `reach` of a point. The nearest place is always in. */
function acrossNear(e: WallElement, s: number, z: number, reach: number): number[] {
  if (!e.q) return []
  if (e.box) return e.q
  const out: number[] = []
  for (const [a, b] of e.lines) {
    const ds = b.s - a.s, dz = b.z - a.z, l2 = ds * ds + dz * dz
    if (l2 < 1e-9) { if (Math.hypot(a.s - s, a.z - z) <= reach) out.push(a.q, b.q); continue }
    const mid = ((s - a.s) * ds + (z - a.z) * dz) / l2
    const off = Math.hypot(a.s + ds * mid - s, a.z + dz * mid - z)
    if (off > reach) continue
    const half = Math.sqrt((reach * reach - off * off) / l2)
    const t0 = Math.max(0, mid - half), t1 = Math.min(1, mid + half)
    if (t0 <= t1) out.push(a.q + (b.q - a.q) * t0, a.q + (b.q - a.q) * t1)
  }
  return out
}

export type Level = 'hit' | 'close' | 'near'
export interface Finding {
  element: WallElement
  level: Level
  /** Free distance between the edge of the drill and the edge of the element. It is rounded down, never under 0. */
  clearance: number
  margin: number
  /** The nearest place of the element. */
  at: SZ
  /** Horizontal and vertical way from the drill to the element. dx > 0 is to the right of a person who looks at the wall. */
  dx: number
  dz: number
  /** Depth from this side to the front of the element. Null when it is not known. */
  depth: number | null
  /** True when the drill gets to that depth, with the margin. Null when the depth is not known. */
  reaches: boolean | null
  /** Every circuit that can be in this element. A box can hold wires of many circuits. Null is a wire without a recorded circuit. */
  circuits: (string | null)[]
}
/** A box or a tap whose pipe or conduit is not recorded. */
export interface Unrecorded { element: WallElement; dx: number }

export interface DrillInput { side: Side; s: number; z: number; depth: number; bitMm: number }
export interface DrillReport {
  level: Level | 'none'
  findings: Finding[]
  unrecorded: Unrecorded[]
  opening: 'door' | 'window' | 'gap' | null
  outside: boolean
  throughWall: boolean
  span: Span | null
}

const down = (n: number) => Math.max(0, Math.floor(n * 10 + 1e-6) / 10)

/**
 * Lists what is recorded near a drill point.
 * The level does not use the depth, because a recorded depth is often wrong.
 * There is no "safe" result: the app only knows what somebody recorded.
 */
export function checkDrill(home: Plan, floor: Floor, wall: Wall, input: DrillInput): DrillReport {
  const f = frameOf(wall)
  const elements = wallElements(home, floor, wall, input)
  const bit = input.bitMm / 20
  const findings: Finding[] = []
  for (const element of elements) {
    const at = nearestOn(element, input.s, input.z)
    const clear = at.edge - bit - element.extra
    const margin = MARGIN[element.source.how]
    if (clear > Math.max(LIST_REACH, margin)) continue
    let depth: number | null = null
    if (element.q) {
      // A route can change its depth near the hole. The part nearest to the person counts.
      const reach = Math.max(bit + element.radius + element.extra + margin, at.edge + element.radius) + 1e-6
      const ds = acrossNear(element, input.s, input.z, reach).map(q => qToDepth(f.half, input.side, q))
      depth = down(Math.min(...ds) - element.radius)
    }
    findings.push({
      element, margin, clearance: down(clear),
      level: clear <= 0 ? 'hit' : clear <= margin ? 'close' : 'near',
      at: { s: at.s, z: at.z },
      dx: (at.s - input.s) * (input.side === 'R' ? 1 : -1), dz: at.z - input.z,
      depth, reaches: depth === null ? null : input.depth >= depth - margin,
      circuits: circuitsOf(element),
    })
  }
  const rank = { hit: 0, close: 1, near: 2 }
  findings.sort((a, b) => rank[a.level] - rank[b.level] || a.clearance - b.clearance)

  const unrecorded: Unrecorded[] = []
  for (const e of elements) {
    if (e.type !== 'point' || !e.box || !e.inside || e.pointKind === 'drain') continue
    const box = e.box
    // A route feeds a box only with an end or a corner at it. One that passes by does not.
    if (e.feeds.some(r => sameUse(r.layer, e.layer))) continue
    const reach = (box.s1 - box.s0) / 2 + 10 + MARGIN[e.source.how]
    const mid = (box.s0 + box.s1) / 2
    if (Math.abs(mid - input.s) <= reach + bit) unrecorded.push({ element: e, dx: (mid - input.s) * (input.side === 'R' ? 1 : -1) })
  }

  const outline = wallOutline(floor, wall)[input.side], span = spanAt(cornerSpans(floor, wall, input.side), input.s)
  // The wall can go on in the next one. Then the point is not outside.
  const from = Math.min(outline[0], span?.from ?? Infinity), to = Math.max(outline[1], span?.to ?? -Infinity)
  const opening = openingsOf(floor, wall).find(o => Math.abs(o.s - input.s) <= o.w / 2 && input.z >= o.sill && input.z <= o.sill + o.h)
  const top = findings[0]?.level
  return {
    level: top === 'hit' ? 'hit' : top === 'close' || unrecorded.length ? 'close' : top ?? 'none',
    findings, unrecorded, opening: opening?.kind ?? null,
    outside: input.s < from || input.s > to || input.z < 0 || input.z > wallHeight(floor, wall),
    throughWall: input.depth >= wall.thickness,
    span,
  }
}

const sameUse = (a: RouteKind, b: RouteKind) => a === b || (isWater(a) && isWater(b))
const isWater = (k: RouteKind) => k === 'cold' || k === 'hot'

function circuitsOf(e: WallElement): (string | null)[] {
  const joined = e.type === 'point' && e.layer === 'conduit' ? e.feeds.filter(r => r.layer === 'conduit').map(r => r.circuit) : []
  return [...new Set([...(e.circuit || !joined.length ? [e.circuit] : []), ...joined])]
}
