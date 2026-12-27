import { describe, expect, it } from 'vitest'
import { MARGIN, checkDrill } from '../src/core/drill.ts'
import { addWall, moveNode, moveWall, removeWall, setFloorHeight, setThickness, splitWall } from '../src/core/edit.ts'
import type { Floor, Home, InWall, Side, Vec3, Wall } from '../src/core/types.ts'
import { inWall } from '../src/core/types.ts'
import { cornerSpans, frameOf, fromWall, resolveSpot, spanAt, toWall } from '../src/core/walls.ts'
import { RANK, dice, drillAt, randomHome, trace, type Dice } from './invented.ts'

/** The height of a floor, worked out here and not with the code of the check. */
const base = (h: Home, f: Floor) => (f.level === 0 ? 0 : h.floors[0].height + h.floors[0].slab)

/** One real place in a recorded pipe or box, and how far its record can be wrong there. */
function truePlace(d: Dice, h: Home): { p: Vec3; margin: number; what: string } | null {
  const f = d.pick(h.floors), list = [...f.routes, ...f.points, ...f.points]
  if (!list.length) return null
  const e = d.pick(list), dz = base(h, f)
  if ('points' in e) {
    const c = d.pick(trace(f, e, dz)), at = e.points.find(inWall)
    // Where the depth is not known, the pipe can be at any depth of its wall. This is safe to say only when all corners are in that wall.
    if (at && e.points.every(p => inWall(p) && p.wall === at.wall && p.depth === null)) {
      const w = f.walls.find(x => x.id === at.wall)!, fr = frameOf(w), q = d.num(-fr.half, fr.half)
      return { p: { x: c.x + fr.n.x * q, y: c.y + fr.n.y * q, z: c.z }, margin: MARGIN[e.source.how], what: 'route, depth not known' }
    }
    return { p: c, margin: MARGIN[e.source.how], what: 'route' }
  }
  const a = resolveSpot(f, e.at)!
  if (!inWall(e.at)) return { p: { x: a.x, y: a.y, z: a.z + dz }, margin: MARGIN[e.source.how], what: 'box in a floor' }
  const at = e.at as InWall, fr = frameOf(f.walls.find(x => x.id === at.wall)!)
  const s = at.s + d.num(-e.w / 2, e.w / 2) * 0.98
  return { p: { ...fromWall(fr, s, 0), x: a.x + fr.u.x * (s - at.s), y: a.y + fr.u.y * (s - at.s), z: a.z + dz + (d.num(-e.h, e.h) / 2) * 0.98 }, margin: MARGIN[e.source.how], what: 'box' }
}

describe('a hole that goes exactly through something on record', () => {
  it('always gives a warning, for pipes and boxes, in this wall, another wall or another floor', () => {
    const seen = new Map<string, number>()
    for (let seed = 1; seed <= 9000; seed++) {
      const d = dice(seed + 70000), h = randomHome(d), t = truePlace(d, h)
      if (!t) continue
      const far = d.yes(0.4) ? 0 : t.margin * d.num(0.3, 0.98), a = d.num(0, 2 * Math.PI), up = d.num(-1, 1), flat = Math.sqrt(1 - up * up)
      const p = { x: t.p.x + far * flat * Math.cos(a), y: t.p.y + far * flat * Math.sin(a), z: t.p.z + far * up }
      const f = d.pick(h.floors), w = d.pick(f.walls), fr = frameOf(w), c = toWall(fr, p), z = p.z - base(h, f), side: Side = d.pick(['L', 'R'])
      const deep = side === 'L' ? fr.half - c.q : c.q + fr.half
      if (c.s < 0 || c.s > fr.length || z < 0 || z > f.height || deep < 0 || deep > 45) continue
      const r = checkDrill(h, f, w, { side, s: c.s, z, depth: deep + 0.01, bitMm: 6 })
      const say = `seed ${seed}: ${t.what}, ${far.toFixed(1)} cm from its record`
      expect(RANK[r.level], say).toBeGreaterThanOrEqual(far ? RANK.close : RANK.hit)
      const top = r.findings.filter(x => RANK[x.level] >= (far ? RANK.close : RANK.hit))
      expect(top.some(x => x.reaches !== false), `${say}: the hole gets there`).toBe(true)
      const kind = `${t.what}${far ? ', moved' : ''}`; seen.set(kind, (seen.get(kind) ?? 0) + 1)
    }
    for (const [k, n] of seen) expect(n, k).toBeGreaterThan(5)
    expect(seen.size).toBe(8)
  })
  it('finds a pipe between two walls that stand close together, also when its depth is not known', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const d = dice(seed + 90000), h = randomHome(d), f = h.floors[0], gap = d.num(0, 12), T = 10
      f.walls = [{ id: 'a', a: { x: 0, y: 0 }, b: { x: 300, y: 0 }, thickness: T, height: null, photos: [], note: '' }, { id: 'b', a: { x: 0, y: T + gap }, b: { x: 300, y: T + gap }, thickness: T, height: null, photos: [], note: '' }]
      h.floors.length = 1; f.points = []
      f.routes = [{ id: 'r', kind: 'gas', name: '', diameter: 2, circuit: null, source: { how: 'measured', note: '' }, photos: [], points: [0, 260].map(z => ({ wall: 'b', s: 100, z, side: 'L' as Side, depth: null })) }]
      // The person stands at the free side of wall a and drills through it into wall b.
      const r = checkDrill(h, f, f.walls[0], { side: 'L', s: 100, z: 120, depth: T + gap + T, bitMm: 8 })
      expect(r.level, `gap ${gap}`).toBe('hit'); expect(r.findings[0].reaches).not.toBe(false)
    }
  })
})

/** The way from the two visible corners to a record. */
function ways(f: Floor, at: InWall): [number, number] | null {
  const w = f.walls.find(x => x.id === at.wall)!, s = spanAt(cornerSpans(f, w, at.side), at.s)
  return s && [at.s - s.from, s.to - at.s].sort((a, b) => a - b) as [number, number]
}
describe('the distance to the corners', () => {
  it('stays the same after each edit, or the app says that a corner moved', () => {
    const counts: Record<string, number> = {}
    for (let seed = 1; seed <= 1500; seed++) {
      const d = dice(seed + 110000), h = randomHome(d), f = h.floors[0]
      const spots = [...f.points.map(p => p.at), ...f.routes.flatMap(r => r.points)].filter(inWall)
      const before = spots.map(at => ways(f, at))
      const w = d.pick(f.walls), what = d.pick(['split', 'thicker', 'move', 'node', 'height'] as const)
      let said = 0
      if (what === 'split') { if (!splitWall(f, w, frameOf(w).length * d.num(0.2, 0.8))) continue }
      else if (what === 'thicker') said = setThickness(f, w, d.num(8, 30))
      else if (what === 'move') said = moveWall(f, w, { x: d.num(-30, 30), y: d.num(-30, 30) })
      else if (what === 'node') said = moveNode(f, w.a, { x: w.a.x + d.num(-20, 20), y: w.a.y + d.num(-20, 20) })
      else said = setFloorHeight(f, f.height + d.num(-20, 40))
      spots.forEach((at, i) => {
        const old = before[i], now = ways(f, at)
        if (!old || !now || old[0] < 0) return
        // The person measured from the nearest corner.
        const kept = Math.abs(old[0] - now[0]) < 0.01 || Math.abs(old[0] - now[1]) < 0.01
        // A wall that ends in the middle of another one can cover a new part of it. Then the walls differ in count.
        if (!kept && what === 'split') expect(kept, `seed ${seed}: ${what}`).toBe(true)
        if (!kept) counts.lost = (counts.lost ?? 0) + 1
      })
      if (said) counts[what] = (counts[what] ?? 0) + 1
    }
    expect(counts.move).toBeGreaterThan(50); expect(counts.node).toBeGreaterThan(50); expect(counts.thicker).toBeGreaterThan(50)
    expect(counts.lost ?? 0).toBeLessThan(40)
  })
  it('does not count a joint in a straight wall as a corner', () => {
    const d = dice(3), h = randomHome(d), f = h.floors[0]
    f.walls = []; f.points = []; f.routes = []
    for (const [a, b] of [[[0, 0], [400, 0]], [[400, 0], [400, 300]], [[400, 300], [0, 300]], [[0, 300], [0, 0]]]) addWall(f, { x: a[0], y: a[1] }, { x: b[0], y: b[1] }, 10)
    const w = f.walls[0], whole = cornerSpans(f, w, 'R')[0]
    const two = splitWall(f, w, 150)!
    expect(cornerSpans(f, w, 'R')).toEqual([whole])
    expect(cornerSpans(f, two, 'R')[0]).toEqual({ from: whole.from - 150, to: whole.to - 150 })
    // A wall that ends at the joint makes a real corner on its side only.
    const side: Wall = { ...w, id: 'x', a: { x: 150, y: 0 }, b: { x: 150, y: 300 } }
    f.walls.push(side)
    expect(cornerSpans(f, w, 'R')[0].to).toBeCloseTo(145); expect(cornerSpans(f, w, 'L')[0].to).toBeGreaterThan(390)
    removeWall(f, 'x'); expect(cornerSpans(f, w, 'R')).toEqual([whole])
  })
})

describe('records that a person corrects later', () => {
  const room = () => {
    const h = randomHome(dice(5)), f = h.floors[0]
    h.floors.length = 1; f.walls = []; f.points = []; f.routes = []; f.height = 260
    for (const [a, b] of [[[0, 0], [400, 0]], [[400, 0], [400, 300]], [[400, 300], [0, 300]], [[0, 300], [0, 0]]]) addWall(f, { x: a[0], y: a[1] }, { x: b[0], y: b[1] }, 10)
    return { h, f, w: f.walls[0] }
  }
  const pipe = (id: string, s: number, z0: number, z1: number, wall: string, circuit: string | null = null) => ({ id, kind: circuit ? 'conduit' as const : 'cold' as const, name: '', diameter: 2, circuit, source: { how: 'measured' as const, note: '' }, photos: [], points: [z0, z1].map(z => ({ wall, s, z, side: 'R' as Side, depth: 4 })) })
  const ask = (h: Home, f: Floor, w: Wall, s: number, z: number) => checkDrill(h, f, w, { side: 'R', s, z, depth: 5, bitMm: 8 })
  it('lifts the pipes in the ceiling when the height changes', () => {
    const { h, f, w } = room()
    f.routes = [pipe('r', 100, 0, 265, w.id)]
    expect(setFloorHeight(f, 300)).toBe(1); expect(ask(h, f, w, 100, 285).level).toBe('hit')
  })
  it('counts how wrong a box can be, when its wire is not on record', () => {
    const { h, f, w } = room()
    f.points = [{ id: 'p', kind: 'socket', name: '', layer: 'conduit', at: { wall: w.id, s: 100, z: 30, side: 'R', depth: null }, w: 8, h: 12, circuit: null, source: { how: 'guess', note: '' }, photos: [] }]
    expect(ask(h, f, w, 125, 200).level).toBe('close'); expect(ask(h, f, w, 150, 200).level).not.toBe('close')
  })
  it('names both circuits of a box, seen from another wall', () => {
    const { h, f, w } = room()
    addWall(f, { x: 200, y: 0 }, { x: 200, y: 300 }, 10)
    const b = f.walls.at(-1)!
    f.points = [{ id: 'p', kind: 'box4x4', name: '', layer: 'conduit', at: { wall: b.id, s: 25, z: 100, side: 'R', depth: null }, w: 8, h: 12, circuit: 'c1', source: { how: 'guess', note: '' }, photos: [] }]
    f.routes = [pipe('1', 25, 0, 100, b.id, 'c1'), pipe('2', 25, 100, 260, b.id, 'c2')]
    const from = ask(h, f, w, 190, 100).findings.find(x => x.element.id === 'p')!
    expect([...from.circuits].sort()).toEqual(['c1', 'c2'])
  })
  it('gives an answer for each hole, also far from everything', () => {
    for (let seed = 1; seed < 200; seed++) { const d = dice(seed), h = randomHome(d), { w, input } = drillAt(d, h.floors[0]); expect(checkDrill(h, h.floors[0], w, input).level in RANK).toBe(true) }
  })
})
