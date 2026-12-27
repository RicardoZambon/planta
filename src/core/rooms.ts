import type { Floor, Room, Side, Vec, Wall } from './types'
import { add, cross, dist, dot, innerPoint, lineCross, mul, nearestOnSegment, pointInPolygon, signedArea, sub, unit } from './geometry'
import { JOIN } from './walls'

export interface FaceEdge {
  wall: string
  /** The side of the wall that looks into the room. */
  side: Side
  a: Vec
  b: Vec
}
export interface Face {
  /** The inside outline, from wall face to wall face. */
  poly: Vec[]
  edges: FaceEdge[]
  holes: Vec[][]
  /** Free floor area in cm². */
  area: number
  label: Vec
  walls: string[]
}

interface Half { from: number; to: number; wall: Wall; angle: number; twin: Half; done: boolean }

/** Finds the closed spaces between the walls. */
export function findFaces(walls: Wall[]): Face[] {
  const nodes: Vec[] = []
  const nodeAt = (p: Vec) => {
    const i = nodes.findIndex(n => dist(n, p) <= JOIN)
    if (i >= 0) return i
    nodes.push({ x: p.x, y: p.y })
    return nodes.length - 1
  }
  const real = walls.filter(w => dist(w.a, w.b) > JOIN)
  for (const w of real) { nodeAt(w.a); nodeAt(w.b) }

  const pieces = new Map<string, { a: number; b: number; wall: Wall }>()
  for (const w of real) {
    const d = sub(w.b, w.a)
    const cuts: { t: number; n: number }[] = [{ t: 0, n: nodeAt(w.a) }, { t: 1, n: nodeAt(w.b) }]
    for (const v of real) {
      if (v === w) continue
      for (const p of [v.a, v.b]) {
        const near = nearestOnSegment(p, w.a, w.b)
        if (near.d <= JOIN) cuts.push({ t: near.t, n: nodeAt(p) })
      }
      const e = sub(v.b, v.a), k = cross(d, e)
      if (Math.abs(k) < 1e-6) continue
      const t = cross(sub(v.a, w.a), e) / k, r = cross(sub(v.a, w.a), d) / k
      if (t > 0 && t < 1 && r > 0 && r < 1) cuts.push({ t, n: nodeAt(add(w.a, mul(d, t))) })
    }
    cuts.sort((p, q) => p.t - q.t)
    for (let i = 0; i + 1 < cuts.length; i++) {
      const a = cuts[i].n, b = cuts[i + 1].n
      if (a === b) continue
      const key = a < b ? `${a}-${b}` : `${b}-${a}`
      const old = pieces.get(key)
      if (!old || old.wall.thickness < w.thickness) pieces.set(key, { a, b, wall: w })
    }
  }

  // Loose ends do not close a room. They only take floor area.
  let edges = [...pieces.values()]
  const loose: typeof edges = []
  for (;;) {
    const degree = new Map<number, number>()
    for (const e of edges) for (const n of [e.a, e.b]) degree.set(n, (degree.get(n) ?? 0) + 1)
    const keep = edges.filter(e => degree.get(e.a)! > 1 && degree.get(e.b)! > 1)
    if (keep.length === edges.length) break
    loose.push(...edges.filter(e => !keep.includes(e)))
    edges = keep
  }

  const out = new Map<number, Half[]>()
  const halves: Half[] = []
  for (const e of edges) {
    const make = (from: number, to: number) => {
      const d = sub(nodes[to], nodes[from])
      return { from, to, wall: e.wall, angle: Math.atan2(d.y, d.x), done: false } as Half
    }
    const h = make(e.a, e.b), g = make(e.b, e.a)
    h.twin = g; g.twin = h
    for (const x of [h, g]) { halves.push(x); out.set(x.from, [...(out.get(x.from) ?? []), x]) }
  }
  for (const list of out.values()) list.sort((a, b) => a.angle - b.angle)

  const inner: Face[] = []
  const outer: Vec[][] = []
  for (const start of halves) {
    if (start.done) continue
    const loop: Half[] = []
    let h = start
    while (!h.done) {
      h.done = true
      loop.push(h)
      const list = out.get(h.to)!
      // The first edge anticlockwise from the way back keeps the space on the clockwise hand.
      h = list[(list.indexOf(h.twin) - 1 + list.length) % list.length]
    }
    const axis = loop.map(x => nodes[x.from])
    const area = signedArea(axis)
    const { poly, edges: faceEdges } = offset(loop, nodes)
    if (area > 1) {
      inner.push({ poly, edges: faceEdges, holes: [], area: Math.max(0, signedArea(poly)), label: { x: 0, y: 0 }, walls: [...new Set(loop.map(x => x.wall.id))] })
    } else outer.push(poly)
  }

  for (const hole of outer) {
    const host = inner.filter(f => f.area > Math.abs(signedArea(hole)) && hole.every(p => pointInPolygon(p, f.poly))).sort((a, b) => a.area - b.area)[0]
    host?.holes.push(hole)
  }
  for (const f of inner) {
    for (const h of f.holes) f.area -= Math.abs(signedArea(h))
    for (const e of loose) {
      const a = nodes[e.a], b = nodes[e.b]
      const mid = mul(add(a, b), 0.5)
      if (!pointInPolygon(mid, f.poly) || f.holes.some(h => pointInPolygon(mid, h))) continue
      // Count only the part of the loose wall that is inside the room.
      let inside = 0
      const steps = Math.max(1, Math.round(dist(a, b)))
      for (let i = 0; i < steps; i++) if (pointInPolygon(add(a, mul(sub(b, a), (i + 0.5) / steps)), f.poly)) inside++
      f.area -= (inside / steps) * dist(a, b) * e.wall.thickness
    }
    f.area = Math.max(0, f.area)
    f.label = innerPoint(f.poly, f.holes)
  }
  return inner.filter(f => f.area > 100)
}

function offset(loop: Half[], nodes: Vec[]): { poly: Vec[]; edges: FaceEdge[] } {
  const n = loop.length
  // The space is on the clockwise side of every half edge: normal (-u.y, u.x).
  const lines = loop.map(h => {
    const u = unit(sub(nodes[h.to], nodes[h.from]))
    const nrm = { x: -u.y, y: u.x }
    return { u, p: add(nodes[h.from], mul(nrm, h.wall.thickness / 2)), q: add(nodes[h.to], mul(nrm, h.wall.thickness / 2)), h }
  })
  const starts: Vec[] = [], ends: Vec[] = []
  for (let i = 0; i < n; i++) {
    const prev = lines[(i - 1 + n) % n], cur = lines[i]
    const c = Math.abs(cross(prev.u, cur.u)) < 0.02 ? null : lineCross(prev.p, prev.u, cur.p, cur.u)
    starts[i] = c ?? cur.p
    ends[(i - 1 + n) % n] = c ?? prev.q
  }
  const poly: Vec[] = [], edges: FaceEdge[] = []
  for (let i = 0; i < n; i++) {
    const w = lines[i].h.wall
    const same = dot(lines[i].u, sub(w.b, w.a)) > 0
    // Walking from a to b, the clockwise side is R.
    const side: Side = same ? 'R' : 'L'
    const last = edges.at(-1)
    if (last && last.wall === w.id && last.side === side && dist(last.b, starts[i]) < 0.01) last.b = ends[i]
    else edges.push({ wall: w.id, side, a: starts[i], b: ends[i] })
    for (const p of [starts[i], ends[i]]) if (!poly.length || dist(poly[poly.length - 1], p) > 0.01) poly.push(p)
  }
  if (poly.length > 1 && dist(poly[0], poly[poly.length - 1]) <= 0.01) poly.pop()
  const first = edges[0], tail = edges[edges.length - 1]
  if (edges.length > 1 && first.wall === tail.wall && first.side === tail.side && dist(tail.b, first.a) < 0.01) { first.a = tail.a; edges.pop() }
  return { poly, edges }
}

export interface NamedFace extends Face { room: Room | null; extra: Room[] }

export const faceContains = (f: Face, p: Vec) => pointInPolygon(p, f.poly) && !f.holes.some(h => pointInPolygon(p, h))

/** Joins the found spaces with the names that the user gave. */
export function namedFaces(floor: Floor): NamedFace[] {
  const left = [...floor.rooms]
  return findFaces(floor.walls).map(f => {
    const mine = left.filter(r => faceContains(f, r.at))
    for (const r of mine) left.splice(left.indexOf(r), 1)
    return { ...f, room: mine[0] ?? null, extra: mine.slice(1) }
  })
}

export function roomAt(faces: NamedFace[], p: Vec): NamedFace | null {
  return faces.find(f => faceContains(f, p)) ?? null
}
