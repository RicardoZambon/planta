import { describe, expect, it } from 'vitest'
import { demoHome } from '../src/core/demo.ts'
import { checkDrill, elevation } from '../src/core/drill.ts'
import { moveWall, removeFurniture, removeWall, splitWall } from '../src/core/edit.ts'
import { exportHome, importHome, readHome } from '../src/core/file.ts'
import { join, settle } from '../src/core/join.ts'
import type { Home, Route } from '../src/core/types.ts'
import { inWall } from '../src/core/types.ts'
import { frameOf, toWall } from '../src/core/walls.ts'
import { dice, randomHome, randomRoute, trace } from './invented.ts'

const copy = <T>(x: T): T => JSON.parse(JSON.stringify(x)) as T
const who = { me: 'Ana', they: 'Rui' }
function three(mine: (h: Home) => void, theirs: (h: Home) => void) {
  const base = copy(demoHome('pt')), m = copy(base), t = copy(base)
  mine(m); theirs(t)
  const { home, clashes } = join(base, m, t, who)
  // Whatever comes out must open again.
  expect(readHome(copy(home))).toEqual(home)
  return { base, m, t, home, clashes }
}
const thing = (h: Home, i = 0) => h.things[i]

describe('changes that do not touch each other', () => {
  it('takes both', () => {
    const r = three(h => { thing(h).name = 'A'; h.things.push({ ...thing(h, 3), id: 'mine' }) }, h => { thing(h).note = 'B'; thing(h, 1).qty = 7; h.things = h.things.filter(x => x.id !== h.things[5].id) })
    expect(r.clashes).toEqual([]); expect(thing(r.home)).toMatchObject({ name: 'A', note: 'B' }); expect(thing(r.home, 1).qty).toBe(7)
    expect(r.home.things.some(x => x.id === 'mine')).toBe(true); expect(r.home.things.some(x => x.id === r.base.things[5].id)).toBe(false)
  })
  it('takes one side when the other did nothing, and does nothing for equal changes', () => {
    const r = three(h => { h.name = 'X'; thing(h).tags.push('q') }, () => {}); expect(r.home).toEqual(r.m); expect(r.clashes).toEqual([])
    const s = three(h => { h.name = 'X' }, h => { h.name = 'X' }); expect(s.clashes).toEqual([]); expect(s.home.name).toBe('X')
  })
  it('joins tags, photos, loans and services', () => {
    const r = three(h => { thing(h).tags = [...thing(h).tags, 'm']; h.care[0].log.push({ id: 'z1', date: '2026-01-01', task: null, text: 'm', files: ['f1'] }) }, h => { thing(h).tags = [...thing(h).tags, 't']; h.care[0].log.push({ id: 'z2', date: '2026-01-02', task: null, text: 't', files: [] }) })
    expect(r.clashes).toEqual([]); expect(thing(r.home).tags).toEqual(expect.arrayContaining(['m', 't'])); expect(r.home.care[0].log.map(s => s.id)).toEqual(expect.arrayContaining(['z1', 'z2']))
  })
  it('joins a new wall and a new pipe in an old wall', () => {
    const r = three(h => { h.floors[0].walls.push({ ...h.floors[0].walls[0], id: 'new', a: { x: 900, y: 900 }, b: { x: 990, y: 900 } }) }, h => { h.floors[0].routes.push({ ...copy(h.floors[0].routes[0]), id: 'pipe' }) })
    expect(r.clashes).toEqual([]); expect(r.home.floors[0].walls.some(w => w.id === 'new')).toBe(true); expect(r.home.floors[0].routes.some(w => w.id === 'pipe')).toBe(true)
  })
})

describe('the same thing changed twice', () => {
  it('keeps the shared version, shows the other one, and can still take it', () => {
    const r = three(h => { thing(h).name = 'Minha'; thing(h).qty = 9 }, h => { thing(h).name = 'Deles' })
    expect(thing(r.home)).toMatchObject({ name: 'Deles', qty: 9 }); expect(r.clashes).toMatchObject([{ group: 'things', by: 'Ana', fields: ['name'], other: { name: 'Minha', qty: 9 } }])
    const later = copy(r.home); thing(later).note = 'depois'; settle(later, r.clashes[0].id, 'other')
    expect(thing(later)).toMatchObject({ name: 'Minha', note: 'depois' }); expect(later.clashes).toEqual([])
    settle(r.home, r.clashes[0].id, 'keep'); expect(thing(r.home).name).toBe('Deles')
  })
  it('never mixes the place of one side with the turn of the other', () => {
    const f = (h: Home) => h.floors[0].furniture[0], r = three(h => { f(h).x += 50 }, h => { f(h).rot += 90 })
    expect(f(r.home)).toEqual(f(r.t)); expect(r.clashes[0].fields.sort()).toEqual(['rot', 'x'])
  })
  it('keeps what one side removed and the other changed', () => {
    const r = three(h => { h.things.shift() }, h => { thing(h).note = 'emprestei' })
    expect(thing(r.home).note).toBe('emprestei'); expect(r.clashes).toMatchObject([{ other: null, by: 'Ana' }])
    settle(r.home, r.clashes[0].id, 'other'); expect(r.home.things.some(x => x.id === r.base.things[0].id)).toBe(false)
  })
  it('brings furniture back when somebody put a thing in it', () => {
    const w = demoHome('pt').floors[0].furniture.find(f => f.kind === 'wardrobe') ?? demoHome('pt').floors[0].furniture[0]
    const id = copy(w).id
    const same = (h: Home) => h.floors[0].furniture.find(f => f.name === w.name)!
    const r = three(h => { removeFurniture(h, h.floors[0], same(h).id) }, h => { h.places.push({ id: 'p', kind: 'drawer', name: 'Nova', parent: { t: 'furniture', id: same(h).id }, col: 0, height: null, order: 99, photos: [] }); thing(h).at = { t: 'place', id: 'p' } })
    expect(id).toBeTruthy(); expect(same(r.home)).toBeTruthy(); expect(thing(r.home).at).toEqual({ t: 'place', id: 'p' }); expect(r.home.places.some(p => p.id === 'p')).toBe(true); expect(r.clashes.some(c => c.group === 'furniture' && c.other === null)).toBe(true)
  })
  it('keeps older questions until somebody answers them', () => {
    const first = three(h => { thing(h).name = 'M' }, h => { thing(h).name = 'T' }).home
    const a = copy(first), b = copy(first); a.name = 'n'; expect(join(first, a, b, who).home.clashes).toHaveLength(1)
    settle(a, a.clashes[0].id, 'other'); const done = join(first, a, b, who).home; expect(done.clashes).toEqual([]); expect(thing(done).name).toBe('M')
  })
  it('joins two copies that never met, without a loss', () => {
    const m = copy(demoHome('pt')), t = copy(m); thing(m).name = 'M'; m.things.push({ ...thing(m), id: 'only-m' }); t.things.push({ ...thing(t), id: 'only-t' })
    const { home, clashes } = join(null, m, t, who); expect(home.things.map(x => x.id)).toEqual(expect.arrayContaining(['only-m', 'only-t'])); expect(clashes).toHaveLength(1)
  })
})

describe('pipes in a home that two people change', () => {
  const pipe = (h: Home) => h.floors[0].routes.find(r => r.points.every(inWall))!
  const wallOf = (h: Home, r: Route) => h.floors[0].walls.find(w => w.id === (r.points[0] as { wall: string }).wall)!
  it('asks about the whole floor when one side moved a wall and the other recorded a pipe', () => {
    const r = three(h => { const w = wallOf(h, pipe(h)); moveWall(h.floors[0], w, { x: 30, y: 30 }) }, h => { h.floors[0].routes.push({ ...copy(pipe(h)), id: 'new' }) })
    expect(r.clashes).toMatchObject([{ group: 'floors', by: 'Ana' }]); expect(r.home.floors[0].routes.some(x => x.id === 'new')).toBe(true)
    settle(r.home, r.clashes[0].id, 'other'); expect(r.home.floors[0].walls).toEqual(r.m.floors[0].walls)
  })
  it('survives a file and still warns about the version that waits', async () => {
    const r = three(h => { for (const p of pipe(h).points) if (inWall(p)) p.s += 25 }, h => { for (const p of pipe(h).points) if (inWall(p)) p.s -= 5 })
    const back = importHome((await exportHome(r.home, async () => null)).parts.join('')).home
    expect(back.clashes).toEqual(r.home.clashes)
    const w = wallOf(back, pipe(r.m)), at = pipe(r.m).points[0] as { s: number; z: number }
    const report = checkDrill(back, back.floors[0], w, { side: 'R', s: at.s, z: at.z, depth: 5, bitMm: 8 })
    expect(report.findings.find(f => f.element.aside === 'Ana')!.level).toBe('hit')
  })

  /** One person changes a floor without a connection. */
  function change(h: Home, seed: number) {
    const d = dice(seed), f = h.floors[0]
    for (let n = d.whole(1, 3); n > 0; n--) {
      const what = d.whole(0, 7), w = d.pick(f.walls), r = d.pick(f.routes)
      if (what === 0) moveWall(f, w, { x: d.num(-40, 40), y: d.num(-40, 40) })
      else if (what === 1 && f.walls.length > 3) removeWall(f, w.id)
      else if (what === 2) splitWall(f, w, frameOf(w).length * d.num(0.3, 0.7))
      else if (what === 3 && r) { r.diameter += 1; for (const p of r.points) p.z += d.num(-30, 30) }
      else if (what === 4 && r && f.routes.length > 1) f.routes = f.routes.filter(x => x !== r)
      else if (what === 5) f.slab += 5
      else f.routes.push(randomRoute(d, f, `x${seed}${n}`, 300, 300, (x, y) => ({ x, y })))
    }
  }
  it('is never silent about a pipe that one of them recorded', () => {
    let seen = 0
    for (let seed = 1; seed <= 1200; seed++) {
      const base = randomHome(dice(seed)), m = copy(base), t = copy(base), d = dice(seed + 7)
      change(m, seed + 100000); change(t, seed + 200000)
      const { home } = join(base, m, t, who)
      expect(readHome(copy(home)), `seed ${seed}`).toEqual(home)
      const f = home.floors[0]
      for (const [side, away] of [[m, t], [t, m]]) {
        const sf = side.floors[0]
        for (const r of sf.routes) {
          // The other person can remove or change a pipe that this one did not touch. Then only the new record counts.
          const text = (h: Home) => JSON.stringify(trace(h.floors[0], h.floors[0].routes.find(x => x.id === r.id)!, elevation(h, h.floors[0])).map(p => [p.x, p.y, p.z].map(n => Math.round(n * 10))))
          const was = base.floors[0].routes.some(x => x.id === r.id), there = away.floors[0].routes.some(x => x.id === r.id)
          if (was && text(side) === text(base) && !(there && text(away) === text(base))) continue
          for (const p of trace(sf, r, elevation(side, sf) - elevation(home, f)).filter(() => d.yes(0.05))) {
            const w = f.walls.find(x => { const c = toWall(frameOf(x), p); return Math.abs(c.q) < x.thickness / 2 && c.s > 0 && c.s < frameOf(x).length })
            if (!w) continue
            seen++
            const level = checkDrill(home, f, w, { side: 'R', s: toWall(frameOf(w), p).s, z: p.z, depth: 5, bitMm: 8 }).level
            expect(level, `seed ${seed}, route ${r.id}`).toBe('hit')
          }
        }
      }
    }
    expect(seen).toBeGreaterThan(1500)
  }, 30000)
  it('gives both people the same home, whoever joins first', () => {
    for (let seed = 1; seed <= 300; seed++) {
      const base = randomHome(dice(seed)), m = copy(base), t = copy(base)
      change(m, seed + 100000); change(t, seed + 200000)
      const one = join(base, m, t, who).home, again = join(t, one, t, who).home
      expect(again, `seed ${seed}`).toEqual(one); expect(join(m, m, one, who).home).toEqual(one); expect(join(one, one, one, who).clashes).toEqual([])
    }
  })
})

describe('a choice', () => {
  const floorClash = () => { const r = three(h => { h.floors[0].height += 10 }, h => { h.floors[0].height += 20 }); expect(r.clashes).toHaveLength(1); return r.home }
  it('of another floor keeps a pipe that somebody recorded later', () => {
    const h = floorClash(); h.floors[0].routes.push({ ...copy(h.floors[0].routes[0]), id: 'later' })
    expect(settle(h, h.clashes[0].id, 'other')).toEqual({ done: true, kept: 1 }); expect(h.floors[0].routes.some(x => x.id === 'later')).toBe(true); expect(h.clashes).toEqual([]); readHome(copy(h))
  })
  it('stays open when its floor is gone', () => {
    const r = three(h => { h.floors[0].routes[0].diameter = 7 }, h => { h.floors[0].routes[0].diameter = 9 }), h = r.home
    h.floors = h.floors.slice(1); expect(settle(h, h.clashes[0].id, 'other').done).toBe(false); expect(h.clashes).toHaveLength(1); expect(settle(h, h.clashes[0].id, 'keep').done).toBe(true)
  })
  it('of one person does not hide that the other wrote the same value again', () => {
    const base = three(h => { h.floors[0].routes[0].diameter = 7 }, h => { h.floors[0].routes[0].diameter = 8 }).home, m = copy(base), t = copy(base)
    settle(t, t.clashes[0].id, 'keep'); t.floors[0].routes[0].diameter = 9; m.floors[0].routes[0].diameter = 7
    const { home } = join(base, m, t, who); expect(home.floors[0].routes[0].diameter).toBe(9); expect(home.clashes).toHaveLength(1); expect((home.clashes[0].other as unknown as Route).diameter).toBe(7)
  })
})
