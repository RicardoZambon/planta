import { describe, expect, it } from 'vitest'
import { MARGIN, checkDrill, elevation, type DrillReport } from '../src/core/drill.ts'
import { moveWall, removeWall, setThickness, splitWall } from '../src/core/edit.ts'
import { exportHome, importHome } from '../src/core/file.ts'
import type { Side } from '../src/core/types.ts'
import { inWall, newFloor } from '../src/core/types.ts'
import { frameOf, fromWall, toWall } from '../src/core/walls.ts'
import { wall } from './helpers.ts'
import { RANK, aimed, dice, randomHome, randomRoute, trace } from './invented.ts'

describe('the drill check on invented homes', () => {
  it('warns whenever a pipe can be in the hole, also when the record is wrong by its margin', () => {
    let hits = 0, shifted = 0
    for (let seed = 1; seed <= 1500; seed++) {
      const d = dice(seed), home = randomHome(d), f = home.floors[0]
      for (let k = 0; k < 6; k++) {
        const fl = d.pick(home.floors), r = d.pick(fl.routes), spots = trace(fl, r, elevation(home, fl) - elevation(home, f))
        const { w, input } = aimed(d, home, f, { fl, r }), fr = frameOf(w)
        const bit = input.bitMm / 20, sign = input.side === 'L' ? 1 : -1, start = sign * fr.half
        /** Free space between the hole and the pipe, when the pipe is moved by (x, y, z). */
        const free = (x: number, y: number, z: number) => Math.min(...spots.map(c => {
          const t = toWall(fr, { x: c.x + x, y: c.y + y }), deep = (start - t.q) * sign
          return Math.hypot(t.s - input.s, c.z + z - input.z, Math.max(0, -deep, deep - input.depth)) - r.diameter / 2 - bit
        }))
        const level = RANK[checkDrill(home, f, w, input).level]
        if (free(0, 0, 0) < -0.01) { hits++; expect(level, `seed ${seed}, hole ${k}: goes into the pipe`).toBe(RANK.hit) }
        const m = MARGIN[r.source.how] * d.num(0.5, 0.999), h = d.num(0, 2 * Math.PI), up = d.num(-1, 1), flat = Math.sqrt(1 - up * up)
        if (free(m * flat * Math.cos(h), m * flat * Math.sin(h), m * up) < -0.01) { shifted++; expect(level, `seed ${seed}, hole ${k}: the pipe is ${m} cm away from its record`).toBeGreaterThanOrEqual(RANK.close) }
      }
    }
    // The test is worth nothing when it rarely hits.
    expect(hits).toBeGreaterThan(500); expect(shifted).toBeGreaterThan(500)
  })
  it('never says that a pipe is farther than it is, and never that the hole ends before it', () => {
    let n = 0
    for (let seed = 1; seed <= 1500; seed++) {
      const d = dice(seed + 5000), home = randomHome(d), f = home.floors[0], { w, input } = aimed(d, home, f), fr = frameOf(w)
      for (const g of checkDrill(home, f, w, input).findings) {
        if (g.element.type !== 'route') continue
        const fl = home.floors.find(x => x.id === g.element.floor)!, r = fl.routes.find(x => x.id === g.element.id)!
        const inBody = trace(fl, r, elevation(home, fl) - elevation(home, f)).map(c => ({ ...toWall(fr, c), z: c.z })).filter(t => Math.abs(t.q) <= fr.half)
        if (!inBody.length) continue
        const plane = (t: { s: number; z: number }) => Math.hypot(t.s - input.s, t.z - input.z) - r.diameter / 2 - input.bitMm / 20
        expect(g.clearance, `seed ${seed}`).toBeLessThanOrEqual(Math.max(0, Math.min(...inBody.map(plane))) + 0.01); n++
        const touching = inBody.filter(t => plane(t) < 0)
        if (g.depth !== null && touching.length) {
          const true_ = Math.max(0, Math.min(...touching.map(t => (input.side === 'L' ? fr.half - t.q : t.q + fr.half))) - r.diameter / 2)
          expect(g.depth, `seed ${seed}: depth`).toBeLessThanOrEqual(true_ + 0.01)
        }
      }
    }
    expect(n).toBeGreaterThan(500)
  })
  it('never gets calmer when a record is added or less sure', () => {
    for (let seed = 1; seed <= 1200; seed++) {
      const d = dice(seed + 9000), home = randomHome(d), f = home.floors[0], { w, input } = aimed(d, home, f)
      const level = () => RANK[checkDrill(home, f, w, input).level], before = level()
      for (const e of [...f.routes, ...f.points]) e.source.how = 'guess'
      const unsure = level(); expect(unsure, `seed ${seed}: less sure`).toBeGreaterThanOrEqual(before)
      // A conduit can end the warning about a box without one, so it is not used here.
      const more = { ...randomRoute(d, f, 'more', 300, 300, (x, y) => ({ x, y })), kind: 'gas' as const }
      f.routes.push(more); expect(level(), `seed ${seed}: one more`).toBeGreaterThanOrEqual(unsure)
    }
  })
  it('gives the same answer for a wall that was drawn the other way', () => {
    for (let seed = 1; seed <= 800; seed++) {
      const d = dice(seed + 20000), home = randomHome(d), f = home.floors[0], { w, input } = aimed(d, home, f), l = frameOf(w).length
      const short = (r: DrillReport) => r.findings.map(x => [x.element.id, x.level, Math.round(x.clearance * 5), Math.round(x.dx), Math.round(x.dz)]).sort()
      const before = checkDrill(home, f, w, input), flip = (s: Side): Side => (s === 'L' ? 'R' : 'L')
      ;[w.a, w.b] = [w.b, w.a]
      for (const s of [...f.points.map(p => p.at), ...f.routes.flatMap(r => r.points)]) if (inWall(s) && s.wall === w.id) { s.s = l - s.s; s.side = flip(s.side) }
      const after = checkDrill(home, f, w, { ...input, side: flip(input.side), s: l - input.s })
      expect(after.level, `seed ${seed}`).toBe(before.level); expect(short(after).length).toBe(short(before).length)
    }
  })
  it('keeps warning at the same place after edits, and after export and import', async () => {
    let n = 0
    for (let seed = 1; seed <= 600; seed++) {
      const d = dice(seed + 30000), home = randomHome(d); let h = home
      const f = home.floors[0], { w, input } = aimed(d, home, f), fr = frameOf(w), before = checkDrill(home, f, w, input)
      if (before.level !== 'hit') continue
      const hole = fromWall(fr, input.s, 0), what = d.pick(['split', 'remove', 'file'] as const)
      const other = d.pick(f.walls.filter(x => x !== w))
      if (what === 'split') splitWall(f, w, input.s > fr.length / 2 ? fr.length * 0.3 : fr.length * 0.7)
      else if (what === 'remove') { if (before.findings.some(x => x.level === 'hit' && x.element.type === 'route')) removeWall(f, other.id); else continue }
      else h = importHome((await exportHome(home, async () => null)).parts.join('')).home
      const now = h.floors[0].walls.map(x => ({ x, t: toWall(frameOf(x), hole) })).filter(o => Math.abs(o.t.q) < 1e-6 && o.t.s >= -1e-6 && o.t.s <= frameOf(o.x).length + 1e-6).map(o => o).find(o => Math.abs(frameOf(o.x).u.x * fr.u.x + frameOf(o.x).u.y * fr.u.y) > 0.99)!
      const same = frameOf(now.x).u.x * fr.u.x + frameOf(now.x).u.y * fr.u.y > 0
      const after = checkDrill(h, h.floors[0], now.x, { ...input, s: now.t.s, side: same ? input.side : input.side === 'L' ? 'R' : 'L' })
      expect(after.level, `seed ${seed}: ${what}`).toBe('hit'); n++
    }
    expect(n).toBeGreaterThan(60)
  })
  it('moves records with their wall, and keeps corner distances when a wall gets thicker', () => {
    for (let seed = 1; seed <= 400; seed++) {
      const d = dice(seed + 40000), f = newFloor('x'), T = d.pick([10, 15])
      f.walls = [wall('n', 0, 0, 400, 0, T), wall('e', 400, 0, 400, 300, T), wall('s', 400, 300, 0, 300, T), wall('w', 0, 300, 0, 0, T)]
      const s = d.num(30, 370), z = d.num(20, 240), side = 'R' as const
      f.routes = [{ id: 'r', kind: 'gas', name: '', diameter: 2, circuit: null, source: { how: 'measured', note: '' }, photos: [], points: [{ wall: 'n', s, z: 0, side, depth: 4 }, { wall: 'n', s, z: 260, side, depth: 4 }] }]
      const ask = (left: number) => { const r = checkDrill({ floors: [f] }, f, f.walls[0], { side, s: 100, z, depth: 5, bitMm: 8 }); return checkDrill({ floors: [f] }, f, f.walls[0], { side, s: r.span!.from + left, z, depth: 5, bitMm: 8 }).level }
      const left = s - T / 2, nearLeft = left < 200 - T / 2
      expect(ask(left), `seed ${seed}`).toBe('hit')
      if (d.yes()) { moveWall(f, f.walls[0], { x: 0, y: d.num(-40, 40) }); expect(ask(left), `seed ${seed}: moved`).toBe('hit') }
      if (nearLeft) { setThickness(f, f.walls[3], d.num(8, 40)); expect(ask(left), `seed ${seed}: thicker`).toBe('hit') }
    }
  })
})
