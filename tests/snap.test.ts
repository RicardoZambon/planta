import { expect, it } from 'vitest'
import { snapAlong, snapFurniture, snapPoint, snapRoomCorner } from '../src/core/snap.ts'
import { findFaces } from '../src/core/rooms.ts'
import { box } from './helpers.ts'

it('prefers a wall end, then a straight line, then the grid', () => {
  const f = box()
  expect(snapPoint(f, { x: 396, y: 5 }, 10, 5).p).toEqual({ x: 400, y: 0 })
  expect(snapPoint(f, { x: 203, y: 3 }, 10, 5)).toMatchObject({ kind: 'wall', p: { x: expect.closeTo(203), y: 0 } })
  expect(snapPoint(f, { x: 623, y: 702 }, 10, 5).p).toEqual({ x: 625, y: 700 })
  expect(snapPoint(f, { x: 622, y: 296 }, 10, 5).p).toEqual({ x: 620, y: 300 })
})
it('keeps a right angle and stops at a wall', () => {
  const f = box()
  expect(snapPoint(f, { x: 103, y: 200 }, 10, 5, { x: 100, y: 0 }).p).toEqual({ x: 100, y: 200 })
  expect(snapPoint(f, { x: 103, y: 294 }, 10, 5, { x: 100, y: 0 }).p).toEqual({ x: 100, y: 300 })
})
it('puts a room corner on a wall face', () => {
  expect(snapRoomCorner(box(), { x: 408, y: -8 }, 10, 5).p).toEqual({ x: 405, y: -5 })
})
it('puts furniture with its back on the wall and into the corner', () => {
  const faces = findFaces(box().walls)
  expect(snapFurniture(faces, { w: 100, d: 40, rot: 0 }, { x: 60, y: 40 }, 25, 5)).toEqual({ x: 55, y: 25, rot: 0, wall: true })
  const east = snapFurniture(faces, { w: 100, d: 40, rot: 0 }, { x: 370, y: 150 }, 25, 5)
  expect(east).toMatchObject({ x: 375, rot: 90 })
  expect(snapFurniture(faces, { w: 100, d: 40, rot: 30 }, { x: 202, y: 151 }, 25, 5)).toEqual({ x: 200, y: 150, rot: 30, wall: false })
})
it('rounds the distance from the nearest corner', () => {
  expect(snapAlong(98, 7.5, 400, 5)).toBe(97.5); expect(snapAlong(5, 7.5, 400, 5, 80)).toBe(47.5); expect(snapAlong(399, 7.5, 400, 5, 80)).toBe(360)
})
