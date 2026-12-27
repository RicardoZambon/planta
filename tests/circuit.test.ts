import { expect, it } from 'vitest'
import type { Point, Route } from '../src/core/types.ts'
import { joinCircuit } from '../src/core/edit.ts'
import { box } from './helpers.ts'

it('gives the circuit of a conduit only to the free electrical points that it touches', () => {
  const f = box()
  const at = (s: number) => ({ wall: 'n', s, z: 30, side: 'L' as const, depth: null })
  const point = (id: string, s: number, layer: Point['layer'], circuit: string | null): Point =>
    ({ id, kind: 'socket', name: '', layer, at: at(s), w: 7, h: 12, circuit, source: { how: 'guess', note: '' }, photos: [] })
  f.points.push(point('free', 100, 'conduit', null), point('taken', 200, 'conduit', 'old'), point('water', 100, 'cold', null), point('far', 300, 'conduit', null), { ...point('panel', 100, 'conduit', null), kind: 'panel' })
  const r: Route = { id: 'r', kind: 'conduit', name: '', diameter: 2.5, circuit: 'new', points: [at(100), at(200)], source: { how: 'guess', note: '' }, photos: [] }
  joinCircuit(f, r)
  expect(f.points.map(p => p.circuit)).toEqual(['new', 'old', null, null, null])
})
