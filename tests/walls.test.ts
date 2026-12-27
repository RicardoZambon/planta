import { describe, expect, it } from 'vitest'
import { faceSpans, frameOf, fromWall, sToView, solidParts, toWall, wallOutline } from '../src/core/walls.ts'
import { findFaces, namedFaces } from '../src/core/rooms.ts'
import { addRoomRect, addWall, moveNode, moveWall, removeWall, routeStep, setEdgeLength, setThickness, splitWall } from '../src/core/edit.ts'
import { resolveSpot } from '../src/core/walls.ts'
import type { Floor, InWall, Opening } from '../src/core/types.ts'
import { box, floorOf, near, wall } from './helpers.ts'

const door = (o: Partial<Opening> = {}): Opening => ({ id: 'd', wall: 'n', kind: 'door', s: 100, w: 80, h: 210, sill: 0, hinge: 'a', swing: 'R', sliding: false, ...o })
const spot = (o: Partial<InWall> = {}): InWall => ({ wall: 'n', s: 100, z: 30, side: 'R', depth: 5, ...o })

describe('wall frame', () => {
  it('puts L on the left hand', () => {
    const f = frameOf(wall('x', 0, 0, 100, 0))
    expect(fromWall(f, 10, 5)).toEqual({ x: 10, y: -5 })
    expect(toWall(f, { x: 10, y: -5 })).toEqual({ s: 10, q: 5 })
  })
  it('is not mirrored: the right hand of the viewer is to the right on the screen', () => {
    // The wall runs east. A person south of it (side R) looks north, so east is on the right.
    expect(sToView('R', 80)).toBeGreaterThan(sToView('R', 20))
    // A person north of it (side L) looks south, so west is on the right.
    expect(sToView('L', 20)).toBeGreaterThan(sToView('L', 80))
  })
})

describe('wall joints', () => {
  it('mitres a corner', () => {
    const f = box()
    const o = wallOutline(f, f.walls[0])
    expect(o.R[0]).toBeCloseTo(5); expect(o.R[1]).toBeCloseTo(395)
    expect(o.L[0]).toBeCloseTo(-5); expect(o.L[1]).toBeCloseTo(405)
  })
  it('uses the thickness of the other wall', () => {
    const f = floorOf(wall('a', 0, 0, 300, 0, 10), wall('b', 0, 0, 0, 300, 20))
    expect(wallOutline(f, f.walls[0]).R[0]).toBeCloseTo(10)
    expect(wallOutline(f, f.walls[1]).L[0]).toBeCloseTo(5)
  })
  it('stops a T joint at the face of the other wall', () => {
    const f = floorOf(wall('a', 0, 0, 400, 0, 20), wall('b', 200, 0, 200, 300))
    const o = wallOutline(f, f.walls[1])
    expect(o.L[0]).toBeCloseTo(10); expect(o.R[0]).toBeCloseTo(10)
  })
  it('splits the face at a T joint, only on that side', () => {
    const f = floorOf(...box().walls, wall('t', 200, 0, 200, 300))
    const spans = faceSpans(f, f.walls[0], 'R')
    expect(spans.map(s => [s.from, s.to].map(Math.round))).toEqual([[5, 195], [205, 395]])
    expect(faceSpans(f, f.walls[0], 'L')).toHaveLength(1)
  })
  it('keeps walls at an angle on their lines', () => {
    const f = floorOf(wall('a', 0, 0, 300, 0), wall('b', 0, 0, 200, 200))
    // The corner is where both inner faces cross: s = 5 / tan(22.5 degrees).
    expect(wallOutline(f, f.walls[0]).R[0]).toBeCloseTo(5 / Math.tan(Math.PI / 8))
  })
})

describe('openings', () => {
  it('cuts a door and a window out of the wall', () => {
    const f = box()
    f.openings = [door(), door({ id: 'w', kind: 'window', s: 300, w: 100, h: 100, sill: 100 })]
    const parts = solidParts(f, f.walls[0])
    const solid = (s: number, z: number) => parts.some(p => s > p.s0 && s < p.s1 && z > p.z0 && z < p.z1)
    expect(solid(100, 100)).toBe(false); expect(solid(100, 220)).toBe(true); expect(solid(50, 100)).toBe(true)
    expect(solid(300, 150)).toBe(false); expect(solid(300, 50)).toBe(true); expect(solid(300, 230)).toBe(true)
    const area = parts.reduce((n, p) => n + (p.s1 - p.s0) * (p.z1 - p.z0), 0)
    expect(area).toBeCloseTo(410 * 260 - 80 * 210 - 100 * 100)
  })
})

describe('rooms', () => {
  it('measures the free area, from face to face', () => {
    const [f] = findFaces(box().walls)
    expect(f.area).toBeCloseTo(390 * 290)
    expect(f.edges).toHaveLength(4)
  })
  it('splits a room with a T wall', () => {
    const f = floorOf(...box().walls, wall('t', 200, 0, 200, 300))
    expect(findFaces(f.walls).map(x => Math.round(x.area))).toEqual([190 * 290, 190 * 290])
  })
  it('finds rooms when walls cross without a joint', () => {
    const f = floorOf(...box().walls, wall('t', 200, -50, 200, 350), wall('u', -50, 150, 450, 150))
    expect(findFaces(f.walls)).toHaveLength(4)
  })
  it('takes away a loose wall and a closed core', () => {
    const f = floorOf(...box().walls, wall('l', 0, 150, 105, 150))
    expect(findFaces(f.walls)[0].area).toBeCloseTo(390 * 290 - 100 * 10, 0)
    const g = floorOf(...box().walls, wall('1', 150, 100, 250, 100), wall('2', 250, 100, 250, 200), wall('3', 250, 200, 150, 200), wall('4', 150, 200, 150, 100))
    const big = findFaces(g.walls).sort((a, b) => b.area - a.area)[0]
    expect(big.area).toBeCloseTo(390 * 290 - 110 * 110)
  })
  it('works for an L shape and for either drawing direction', () => {
    const pts = [[0, 0], [400, 0], [400, 200], [200, 200], [200, 400], [0, 400]]
    const f = floorOf(...pts.map((p, i) => { const q = pts[(i + 1) % 6]; return i % 2 ? wall(`${i}`, q[0], q[1], p[0], p[1]) : wall(`${i}`, p[0], p[1], q[0], q[1]) }))
    const [r] = findFaces(f.walls)
    expect(r.area).toBeCloseTo(390 * 190 + 190 * 200)
  })
  it('returns nothing for an open shape', () => {
    expect(findFaces(box().walls.slice(0, 3))).toEqual([])
  })
})

describe('changes', () => {
  it('moves a corner with both walls, and keeps elements at their distance to the nearest corner', () => {
    const f = box()
    f.points.push({ id: 'p', kind: 'socket', name: '', layer: 'conduit', at: spot({ s: 300 }), w: 7, h: 12, circuit: null, source: { how: 'measured', note: '' }, photos: [] })
    const before = resolveSpot(f, f.points[0].at)!
    moveWall(f, f.walls[3], { x: -50, y: 0 })
    expect(f.walls[0].a.x).toBeCloseTo(-50); expect(f.walls[2].b.x).toBeCloseTo(-50)
    expect(near(resolveSpot(f, f.points[0].at)!, before)).toBe(true)
    moveNode(f, { x: 400, y: 0 }, { x: 450, y: 0 })
    expect(f.walls[1].a.x).toBe(450)
    expect(Math.abs(resolveSpot(f, f.points[0].at)!.x - before.x - 50)).toBeLessThan(2)
  })
  it('takes the walls of a T joint along', () => {
    const f = floorOf(...box().walls, wall('t', 200, 0, 200, 300))
    moveWall(f, f.walls[0], { x: 30, y: -40 })
    expect(f.walls[4].a).toEqual({ x: 200, y: -40 })
    expect(f.walls[4].b).toEqual({ x: 200, y: 300 })
  })
  it('gives a room side an exact inside length', () => {
    const f = box()
    const face = findFaces(f.walls)[0]
    const i = face.edges.findIndex(e => e.wall === 'n')
    expect(setEdgeLength(f, face.edges, i, 350)).toBe(0)
    expect(findFaces(f.walls)[0].area).toBeCloseTo(350 * 290)
    const again = findFaces(f.walls)[0]
    setEdgeLength(f, again.edges, again.edges.findIndex(e => e.wall === 'e'), 333.5, true)
    expect(findFaces(f.walls)[0].area).toBeCloseTo(350 * 333.5)
  })
  it('makes a room from inside measures and shares a wall with the next one', () => {
    const f = floorOf()
    addRoomRect(f, { x: 0, y: 0 }, { x: 300, y: 400 }, 15, 'A')
    addRoomRect(f, { x: 315, y: 0 }, { x: 515, y: 400 }, 15, 'B')
    expect(namedFaces(f).map(r => [r.room?.name, Math.round(r.area)]).sort()).toEqual([['A', 120000], ['B', 80000]])
    // Long outside walls become one wall: 2 long + 3 across.
    expect(f.walls).toHaveLength(5)
  })
  it('keeps elements in place when two walls become one', () => {
    const f = floorOf(wall('n', 100, 0, 0, 0))
    f.openings = [door({ s: 30, w: 20 })]
    f.routes = [{ id: 'r', kind: 'cold', name: '', diameter: 2, circuit: null, points: [spot({ s: 40, depth: 2 })], source: { how: 'measured', note: '' }, photos: [] }]
    const before = resolveSpot(f, f.routes[0].points[0])!
    addWall(f, { x: -200, y: 0 }, { x: 300, y: 0 }, 10)
    expect(f.walls).toHaveLength(1)
    expect(frameOf(f.walls[0]).length).toBeCloseTo(500)
    expect(near(resolveSpot(f, f.routes[0].points[0])!, before)).toBe(true)
    expect(fromWall(frameOf(f.walls[0]), f.openings[0].s, 0).x).toBeCloseTo(70)
  })
  it('splits a wall without moving elements', () => {
    const f = box()
    f.routes = [{ id: 'r', kind: 'cold', name: '', diameter: 2, circuit: null, points: [spot({ s: 300 })], source: { how: 'measured', note: '' }, photos: [] }]
    const before = resolveSpot(f, f.routes[0].points[0])!
    splitWall(f, f.walls[0], 200)
    expect(f.walls).toHaveLength(5)
    expect(near(resolveSpot(f, f.routes[0].points[0])!, before)).toBe(true)
  })
  it('keeps a pipe when its wall is removed', () => {
    const f = box()
    f.routes = [{ id: 'r', kind: 'cold', name: '', diameter: 2, circuit: null, points: [spot(), spot({ z: 90 })], source: { how: 'measured', note: '' }, photos: [] }]
    removeWall(f, 'n')
    expect(f.routes[0].points).toEqual([{ x: 100, y: 0, z: 30 }, { x: 100, y: 0, z: 90 }])
  })
  it('keeps the name of a room when its walls move', () => {
    const f = box()
    f.rooms = [{ id: 'r', name: 'Sala', at: { x: 20, y: 150 }, color: 0 }]
    moveWall(f, f.walls[3], { x: 100, y: 0 })
    expect(namedFaces(f)[0].room?.name).toBe('Sala')
  })
})

describe('route steps', () => {
  it('turns at the corner of two walls', () => {
    const f = box()
    const steps = routeStep(f, spot({ wall: 'n', s: 300, z: 40 }), spot({ wall: 'e', s: 100, z: 90 }))
    const at = steps.map(s => resolveSpot(f, s)!)
    expect(steps).toHaveLength(3)
    expect(near(at[0], { x: 400, y: 0 })).toBe(true); expect(near(at[1], { x: 400, y: 0 })).toBe(true)
    expect(at[0].z).toBe(40); expect(at[1].z).toBe(40); expect(at[2].z).toBe(90)
  })
  it('goes up in the wall before it goes through the ceiling', () => {
    const f = box()
    const steps = routeStep(f, spot({ z: 110 }), { x: 200, y: 150, z: 265 })
    expect(steps[0]).toMatchObject({ wall: 'n', s: 100, z: 265 })
    expect(routeStep(f, { x: 200, y: 150, z: 265 }, spot({ z: 110 }))[0]).toMatchObject({ wall: 'n', s: 100, z: 265 })
  })
})

describe('corners', () => {
  const pipe = (s: number) => ({ id: `r${s}`, kind: 'cold' as const, name: '', diameter: 2, circuit: null, source: { how: 'measured' as const, note: '' }, photos: [], points: [0, 200].map(z => ({ wall: 'n', s, z, side: 'R' as const, depth: 3 })) })
  const gaps = (f: Floor, s: number) => { const [v] = faceSpans(f, f.walls[0], 'R'); return [s - v.from, v.to - s] }
  it('keeps the distance to the nearest corner when a wall gets thicker', () => {
    const f = box(); f.routes = [pipe(55), pipe(350)]
    const at = (i: number) => (f.routes[i].points[0] as { s: number }).s
    const w = f.walls.find(x => x.id === 'w')!, left = Math.min(...gaps(f, at(0))), right = Math.min(...gaps(f, at(1)))
    expect(setThickness(f, w, 25)).toBe(2)
    expect(Math.min(...gaps(f, at(0)))).toBeCloseTo(left); expect(Math.min(...gaps(f, at(1)))).toBeCloseTo(right)
  })
  it('does not put a corner on the other end of its wall', () => {
    const f = box(), before = JSON.stringify(f)
    moveNode(f, { x: 400, y: 0 }, { x: 0, y: 0 })
    expect(JSON.stringify(f)).toBe(before)
  })
  it('measures from the true corner of slanted walls', () => {
    // Inside corner of a 45 degree joint, for walls of 10 cm: half * tan(67.5 degrees) from the centre lines.
    const f = floorOf(wall('n', 0, 0, 400, 0), wall('d', 0, 0, 300, 300))
    expect(faceSpans(f, f.walls[0], 'L').concat(faceSpans(f, f.walls[0], 'R')).some(v => Math.abs(v.from - 5 * Math.tan((67.5 * Math.PI) / 180)) < 0.06)).toBe(true)
  })
})
