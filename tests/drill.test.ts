import { describe, expect, it } from 'vitest'
import { checkDrill, elevation, wallElements } from '../src/core/drill.ts'
import type { Floor, InWall, Point, Route, Spot } from '../src/core/types.ts'
import { newFloor } from '../src/core/types.ts'
import { removeWall } from '../src/core/edit.ts'
import { box, floorOf, wall } from './helpers.ts'

const at = (o: Partial<InWall> = {}): InWall => ({ wall: 'n', s: 100, z: 30, side: 'R', depth: 5, ...o })
const route = (points: Spot[], o: Partial<Route> = {}): Route => ({ id: 'r', kind: 'cold', name: '', diameter: 2, circuit: null, points, source: { how: 'measured', note: '' }, photos: [], ...o })
const point = (o: Partial<Point> = {}): Point => ({ id: 'p', kind: 'socket', name: '', layer: 'conduit', at: at(), w: 8, h: 12, circuit: null, source: { how: 'measured', note: '' }, photos: [], ...o })
const drill = (f: Floor, s: number, z: number, o = {}, w = 'n') => checkDrill({ floors: [f] }, f, f.walls.find(x => x.id === w)!, { side: 'R', s, z, depth: 4, bitMm: 8, ...o })

describe('distance from a drill point to a route', () => {
  it('goes from the edge of the drill to the edge of the pipe', () => {
    const f = box(); f.routes = [route([at({ z: 0 }), at({ z: 200 })])]
    const r = drill(f, 120, 100)
    // 20 to the centre, less 1 for the pipe and 0.4 for the drill.
    expect(r.findings[0].clearance).toBeCloseTo(18.6)
    expect(r.findings[0].dx).toBeCloseTo(-20); expect(r.findings[0].dz).toBeCloseTo(0)
    expect(r.level).toBe('near')
  })
  it('rounds down and never says more than the truth', () => {
    const f = box(); f.routes = [route([at({ z: 0 }), at({ z: 200 })])]
    expect(drill(f, 121.49, 100).findings[0].clearance).toBe(20)
    expect(drill(f, 120.09, 100).findings[0].clearance).toBe(18.6)
  })
  it('measures to the end of a route and to a slanted route', () => {
    const f = box(); f.routes = [route([at({ s: 100, z: 0 }), at({ s: 100, z: 100 })], { diameter: 0.2 })]
    expect(drill(f, 130, 140, { bitMm: 0 }).findings[0].clearance).toBe(49.9)
    f.routes = [route([at({ s: 0, z: 0 }), at({ s: 200, z: 200 })], { diameter: 0.2 })]
    expect(drill(f, 100, 120, { bitMm: 0 }).findings[0].clearance).toBe(14)
  })
  it('mirrors left and right for the other side, but not the distance', () => {
    const f = box(); f.routes = [route([at({ z: 0 }), at({ z: 200 })])]
    const r = drill(f, 120, 100, { side: 'L' })
    expect(r.findings[0].dx).toBeCloseTo(20); expect(r.findings[0].clearance).toBeCloseTo(18.6)
  })
  it('counts a route that has only one point', () => {
    const f = box(); f.routes = [route([at({ z: 50 })])]
    expect(drill(f, 100, 50).level).toBe('hit')
  })
})

describe('warning level', () => {
  it('uses the margin of the source', () => {
    const f = box()
    const level = (how: 'measured' | 'photo' | 'project' | 'guess', s: number) => { f.routes = [route([at({ z: 0 }), at({ z: 200 })], { source: { how, note: '' } })]; return drill(f, s, 100).level }
    expect(level('measured', 110)).toBe('near'); expect(level('project', 110)).toBe('close')
    expect(level('project', 125)).toBe('near'); expect(level('guess', 125)).toBe('close')
    expect(level('measured', 101)).toBe('hit')
  })
  it('does not become weaker because the pipe is deep', () => {
    const f = box(); f.routes = [route([at({ z: 0, depth: 9 }), at({ z: 200, depth: 9 })])]
    const r = drill(f, 100, 100, { depth: 2 })
    expect(r.level).toBe('hit'); expect(r.findings[0].depth).toBe(8); expect(r.findings[0].reaches).toBe(false)
    expect(drill(f, 100, 100, { depth: 5 }).findings[0].reaches).toBe(true)
  })
  it('gives the depth from the side of the drill', () => {
    const f = box(); f.routes = [route([at({ z: 0, depth: 3 }), at({ z: 200, depth: 3 })])]
    expect(drill(f, 100, 100).findings[0].depth).toBe(2)
    expect(drill(f, 100, 100, { side: 'L' }).findings[0].depth).toBe(6)
  })
  it('says when the depth is not known', () => {
    const f = box(); f.routes = [route([at({ z: 0, depth: null }), at({ z: 200, depth: null })])]
    const r = drill(f, 100, 100)
    expect(r.level).toBe('hit'); expect(r.findings[0].depth).toBeNull(); expect(r.findings[0].reaches).toBeNull()
  })
  it('gives none when nothing is recorded', () => {
    expect(drill(box(), 100, 100).level).toBe('none')
  })
})

describe('elements outside of the wall', () => {
  it('finds a pipe in the floor below the wall', () => {
    const f = box(); f.routes = [route([{ x: 50, y: 0, z: -5 }, { x: 350, y: 0, z: -5 }])]
    const r = drill(f, 200, 10)
    expect(r.findings[0].clearance).toBeCloseTo(13.6)
  })
  it('cuts a pipe that crosses under the wall to the part near it', () => {
    const f = box(); f.routes = [route([{ x: 200, y: -300, z: -5 }, { x: 200, y: 300, z: -5 }])]
    expect(drill(f, 200, 5).findings[0].clearance).toBeCloseTo(8.6)
    expect(drill(f, 260, 5).findings).toHaveLength(0)
    f.routes = [route([{ x: 0, y: 150, z: -5 }, { x: 400, y: 150, z: -5 }])]
    expect(drill(f, 200, 5).findings).toHaveLength(0)
  })
  it('finds a pipe in the next wall, near the corner', () => {
    const f = box(); f.routes = [route([at({ wall: 'e', s: 3, z: 0 }), at({ wall: 'e', s: 3, z: 200 })])]
    // The pipe is at x = 400, y = 3. The drill is at x = 390.
    expect(drill(f, 390, 100).findings[0].clearance).toBeCloseTo(8.6)
  })
  it('adds the half thickness when the depth in the next wall is not known', () => {
    const f = box(); f.routes = [route([at({ wall: 'e', s: 3, z: 0, depth: null }), at({ wall: 'e', s: 3, z: 200, depth: null })])]
    expect(drill(f, 390, 100).findings[0].clearance).toBeCloseTo(3.6)
  })
  it('looks behind the wall when the drill goes through it', () => {
    const f = floorOf(wall('n', 0, 0, 400, 0), wall('b', 200, 0, 200, -300))
    f.routes = [route([at({ wall: 'b', s: 25, z: 0 }), at({ wall: 'b', s: 25, z: 200 })])]
    expect(drill(f, 200, 100, { depth: 8 }).findings).toHaveLength(0)
    expect(drill(f, 200, 100, { depth: 35 }).level).toBe('hit')
    // From the other side the pipe is behind the person.
    expect(drill(f, 200, 100, { depth: 35, side: 'L' }).findings).toHaveLength(0)
  })
  it('sees routes of the floor below', () => {
    const f = box(); const low = { ...newFloor('Low', -1), height: 250, slab: 20 }
    low.routes = [route([{ x: 0, y: 0, z: 260 }, { x: 400, y: 0, z: 260 }])]
    const home = { floors: [f, low] }
    expect(elevation(home, low)).toBe(-270); expect(elevation(home, f)).toBe(0)
    // 260 above the low floor is 10 below this floor.
    const r = checkDrill(home, f, f.walls[0], { side: 'R', s: 200, z: 5, depth: 4, bitMm: 0 })
    expect(r.findings[0].clearance).toBeCloseTo(14)
  })
  it('sees a pipe in a wall that continues this wall', () => {
    const f = floorOf(wall('n', 0, 0, 200, 0), wall('m', 200, 0, 400, 0, 15))
    f.routes = [route([at({ wall: 'm', s: 5, z: 0, depth: null }), at({ wall: 'm', s: 5, z: 200, depth: null })])]
    expect(drill(f, 195, 100).findings[0].clearance).toBeCloseTo(8.6)
  })
})

describe('boxes', () => {
  it('measures to the edge of a box', () => {
    const f = box(); f.points = [point({ at: at({ s: 100, z: 30 }) })]
    expect(drill(f, 114.4, 30, { }).findings[0].clearance).toBeCloseTo(10)
    expect(drill(f, 100, 60).findings[0].dz).toBeCloseTo(-24)
    expect(drill(f, 101, 31).level).toBe('hit')
  })
  it('warns above a socket that has no conduit', () => {
    const f = box(); f.points = [point()]
    const r = drill(f, 105, 180)
    expect(r.unrecorded).toHaveLength(1); expect(r.level).toBe('close')
    f.routes = [route([at({ z: 36 }), at({ z: 260 })], { kind: 'conduit' })]
    expect(drill(f, 105, 180).unrecorded).toHaveLength(0)
    f.routes = [route([at({ z: 36 }), at({ z: 260 })], { kind: 'cold' })]
    expect(drill(f, 105, 180).unrecorded).toHaveLength(1)
    expect(drill(f, 160, 180).unrecorded).toHaveLength(0)
  })
  it('shows a box from the other side of the wall', () => {
    const f = box(); f.points = [point({ at: at({ depth: 0 }) })]
    const a = drill(f, 100, 30), b = drill(f, 100, 30, { side: 'L' })
    expect(a.findings[0].depth).toBe(0); expect(b.findings[0].depth).toBe(4); expect(b.level).toBe('hit')
  })
})

describe('the place of the drill', () => {
  it('knows openings, corners and the end of the wall', () => {
    const f = box()
    f.openings = [{ id: 'o', wall: 'n', kind: 'door', s: 200, w: 80, h: 210, sill: 0, hinge: 'a', swing: 'R', sliding: false }]
    expect(drill(f, 200, 100).opening).toBe('door'); expect(drill(f, 200, 230).opening).toBeNull()
    expect(drill(f, 2, 100).outside).toBe(true); expect(drill(f, 2, 100, { side: 'L' }).outside).toBe(false)
    const span = drill(f, 100, 100).span!
    expect([span.from, span.to].map(Math.round)).toEqual([5, 395])
    expect(drill(f, 100, 100, { depth: 10 }).throughWall).toBe(true)
  })
  it('lists the same elements as the wall view', () => {
    const f = box(); f.routes = [route([at(), at({ z: 90 })])]; f.points = [point()]
    expect(wallElements({ floors: [f] }, f, f.walls[0]).map(e => e.id)).toEqual(['r', 'p'])
  })
})

describe('what the review found', () => {
  it('uses the shallowest part of a route that goes across the wall, in both directions', () => {
    const across: Spot[] = [{ x: 100, y: -100, z: 100 }, { x: 100, y: 100, z: 100 }]
    for (const points of [across, [...across].reverse()]) for (const side of ['L', 'R']) {
      const f = box(); f.routes = [route(points)]
      const g = drill(f, 100, 100, { side }).findings[0]
      expect(g.depth).toBe(0); expect(g.reaches).toBe(true)
    }
  })
  it('uses the shallowest depth near the hole when the depth changes', () => {
    const f = box(); f.routes = [route([at({ z: 0, depth: 9 }), at({ z: 100, depth: 9 }), at({ z: 100, depth: 1 }), at({ z: 200, depth: 1 })])]
    expect(drill(f, 100, 100).findings[0].depth).toBe(0)
    expect(drill(f, 100, 50).findings[0].depth).toBe(8)
    f.routes = [route([at({ z: 0, depth: 9 }), at({ z: 200, depth: 9 }), at({ s: 101, z: 200, depth: 1 }), at({ s: 101, z: 0, depth: 1 })])]
    expect(drill(f, 100, 100).findings[0].depth).toBe(0)
  })
  it('keeps an unknown depth unknown after the wall goes away', () => {
    const f = box(); f.routes = [route([at({ z: 0, depth: null }), at({ z: 200, depth: null })])]
    const n = f.walls.find(w => w.id === 'n')!, before = drill(f, 100, 100).findings[0]
    removeWall(f, 'n'); f.walls.push(n)
    const after = drill(f, 100, 100).findings[0]
    expect(before.depth).toBeNull(); expect(after.depth).toBeNull(); expect(after.reaches).toBeNull()
    expect(after.clearance).toBeLessThanOrEqual(before.clearance)
  })
  it('still warns when an unrelated conduit only passes near a box', () => {
    const f = box(); f.points = [point()]
    f.routes = [route([at({ s: 20, z: 45 }), at({ s: 300, z: 45 })], { kind: 'conduit' })]
    expect(drill(f, 100, 150).unrecorded).toHaveLength(1)
  })
  it('names every circuit that comes into a box', () => {
    const f = box(); f.points = [point({ kind: 'box4x4', circuit: 'c1' })]
    f.routes = [route([at({ z: 30 }), at({ z: 200 })], { id: 'a', kind: 'conduit', circuit: 'c1' }), route([at({ z: 30 }), at({ s: 250, z: 30 })], { id: 'b', kind: 'conduit', circuit: 'c2' })]
    expect(drill(f, 100, 30).findings.find(x => x.element.id === 'p')!.circuits).toEqual(['c1', 'c2'])
  })
  it('keeps the height of an upper floor when the one below it is removed', () => {
    const g = newFloor('g', 0), one = newFloor('1', 1), two = newFloor('2', 2)
    expect(elevation({ floors: [g, two] }, two)).toBe(elevation({ floors: [g, one, two] }, two))
  })
})
