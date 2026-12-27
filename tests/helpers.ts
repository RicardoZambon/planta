import type { Floor, Vec, Wall } from '../src/core/types.ts'
import { newFloor } from '../src/core/types.ts'

export const wall = (id: string, ax: number, ay: number, bx: number, by: number, thickness = 10): Wall =>
  ({ id, a: { x: ax, y: ay }, b: { x: bx, y: by }, thickness, height: null, photos: [], note: '' })
export const floorOf = (...walls: Wall[]): Floor => ({ ...newFloor('Test'), walls })
/** A room of 400 x 300 on the centre lines, walls of 10 cm. Inside it has 390 x 290. */
export const box = () => floorOf(wall('n', 0, 0, 400, 0), wall('e', 400, 0, 400, 300), wall('s', 400, 300, 0, 300), wall('w', 0, 300, 0, 0))
export const near = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y) < 1e-6
