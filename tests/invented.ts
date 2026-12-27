import { elevation } from '../src/core/drill.ts'
import type { Floor, Home, How, Point, Route, Side, Spot, Vec3, Wall } from '../src/core/types.ts'
import { inWall, newFloor, newHome } from '../src/core/types.ts'
import { frameOf, resolveSpot, toWall } from '../src/core/walls.ts'
import { wall } from './helpers.ts'

/** Numbers that look random and are the same in every run. A failed case shows its seed. */
export function dice(seed: number) {
  let a = seed * 2654435761
  const next = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296 }
  const num = (lo: number, hi: number) => lo + next() * (hi - lo)
  return { num, whole: (lo: number, hi: number) => Math.floor(num(lo, hi + 1)), pick: <T>(l: readonly T[]) => l[Math.floor(next() * l.length)], yes: (p = 0.5) => next() < p }
}
export type Dice = ReturnType<typeof dice>
export const HOWS: How[] = ['measured', 'photo', 'project', 'guess']

export function randomHome(d: Dice): Home {
  const home = newHome('', 'g')
  const f = home.floors[0], turn = d.pick([0, 0, 0.3, 0.8, 1.2]), W = d.num(200, 500), D = d.num(150, 400)
  const at = (x: number, y: number) => ({ x: x * Math.cos(turn) - y * Math.sin(turn), y: x * Math.sin(turn) + y * Math.cos(turn) })
  const [a, b, c, e] = [at(0, 0), at(W, 0), at(W, D), at(0, D)]
  const w = (id: string, p: { x: number; y: number }, q: { x: number; y: number }): Wall => { const [m, n] = d.yes() ? [p, q] : [q, p]; return wall(id, m.x, m.y, n.x, n.y, d.pick([8, 10, 15, 25])) }
  f.walls = [w('n', a, b), w('e', b, c), w('s', c, e), w('w', e, a)]
  if (d.yes()) { const x = d.num(W * 0.3, W * 0.7); f.walls.push(w('m', at(x, 0), at(x, D))) }
  if (d.yes(0.4)) { const up = newFloor('u', 1); up.walls = [w('n2', a, b), w('e2', b, c)]; home.floors.push(up) }
  for (const fl of home.floors) {
    for (let i = d.whole(0, 3); i >= 0; i--) fl.routes.push(randomRoute(d, fl, `r${fl.level}${i}`, W, D, at))
    for (let i = d.whole(0, 2); i > 0; i--) fl.points.push(randomPoint(d, fl, `p${fl.level}${i}`, W, D, at))
  }
  return home
}
export function randomSpot(d: Dice, f: Floor, W: number, D: number, at: (x: number, y: number) => { x: number; y: number }): Spot {
  if (d.yes(0.75)) { const w = d.pick(f.walls); return { wall: w.id, s: d.num(0, frameOf(w).length), z: d.num(0, f.height), side: d.pick(['L', 'R'] as Side[]), depth: d.yes(0.3) ? null : d.num(0, w.thickness) } }
  return { ...at(d.num(-10, W + 10), d.num(-10, D + 10)), z: d.pick([-5, f.height + 5, d.num(0, f.height)]) }
}
export function randomRoute(d: Dice, f: Floor, id: string, W: number, D: number, at: (x: number, y: number) => { x: number; y: number }): Route {
  const points = [randomSpot(d, f, W, D, at)]
  for (let i = d.whole(0, 4); i > 0; i--) {
    const last = points.at(-1)!
    // Most pipes go straight along one wall.
    if (inWall(last) && d.yes(0.7)) points.push(d.yes() ? { ...last, z: d.num(0, f.height) } : { ...last, s: d.num(0, frameOf(f.walls.find(w => w.id === last.wall)!).length) })
    else points.push(randomSpot(d, f, W, D, at))
  }
  return { id, kind: d.pick(['cold', 'gas', 'conduit', 'sewage']), name: '', diameter: d.num(1, 11), circuit: null, points, source: { how: d.pick(HOWS), note: '' }, photos: [] }
}
export function randomPoint(d: Dice, f: Floor, id: string, W: number, D: number, at: (x: number, y: number) => { x: number; y: number }): Point {
  return { id, kind: 'socket', name: '', layer: 'conduit', at: randomSpot(d, f, W, D, at), w: 8, h: 12, circuit: null, source: { how: d.pick(HOWS), note: '' }, photos: [] }
}

/** Places on the centre line of a route, close to each other. This does not use the code of the check. */
export function trace(f: Floor, r: Route, base: number): Vec3[] {
  const p = r.points.map(q => resolveSpot(f, q)!)
  if (p.length === 1) return [{ x: p[0].x, y: p[0].y, z: p[0].z + base }]
  return p.slice(1).flatMap((b, i) => {
    const a = p[i], n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)))
    return Array.from({ length: n + 1 }, (_, k) => ({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n, z: a.z + ((b.z - a.z) * k) / n + base }))
  })
}
/** A hole near a recorded pipe. Holes at free places would almost never meet one. */
export function aimed(d: Dice, home: Home, f: Floor, r?: { fl: Floor; r: Route }) {
  const hole = drillAt(d, f), fl = r?.fl ?? d.pick(home.floors), route = r?.r ?? d.pick(fl.routes)
  const c = d.pick(trace(fl, route, elevation(home, fl) - elevation(home, f)))
  const near = [...f.walls].sort((a, b) => Math.abs(toWall(frameOf(a), c).q) - Math.abs(toWall(frameOf(b), c).q)).find(w => { const t = toWall(frameOf(w), c); return t.s >= 0 && t.s <= frameOf(w).length })
  if (!near || c.z < 0 || c.z > f.height || d.yes(0.2)) return hole
  return { w: near, input: { ...hole.input, s: toWall(frameOf(near), c).s + d.num(-9, 9), z: c.z + d.num(-9, 9) } }
}
export const RANK = { none: 0, near: 1, close: 2, hit: 3 }
export const drillAt = (d: Dice, f: Floor) => { const w = d.pick(f.walls); return { w, input: { side: d.pick(['L', 'R'] as Side[]), s: d.num(0, frameOf(w).length), z: d.num(0, f.height), depth: d.num(1, 30), bitMm: d.pick([4, 6, 8, 10, 25]) } } }
