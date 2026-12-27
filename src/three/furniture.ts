import * as THREE from 'three'
import type { Furniture, Home, Place } from '../core/types'
import { childPlaces, layoutFront, thingsAt } from '../core/places'

/** Local axes: x goes along the front, y goes up, z goes to the front. The origin is the centre of the footprint, on the floor. */
export const WOODS = ['#d9b98a', '#9db7d6', '#eef1ef', '#5f8fb5', '#86ad80', '#cf8a78', '#a99bc4']
const cache = new Map<string, THREE.MeshLambertMaterial>()
export function paint(color: string): THREE.MeshLambertMaterial {
  let m = cache.get(color)
  if (!m) { m = new THREE.MeshLambertMaterial({ color }); cache.set(color, m) }
  return m
}
const unitBox = new THREE.BoxGeometry(1, 1, 1)
const unitEdges = new THREE.EdgesGeometry(unitBox)
const pencil = new THREE.LineBasicMaterial({ color: '#3a4a44', transparent: true, opacity: 0.45 })
export const shared = new Set<unknown>([unitBox, unitEdges])

/** A box from corner to corner, with thin pencil lines. */
export function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: string, lines = true): THREE.Mesh {
  const m = new THREE.Mesh(unitBox, paint(color))
  m.scale.set(Math.max(0.1, x1 - x0), Math.max(0.1, y1 - y0), Math.max(0.1, z1 - z0))
  m.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)
  if (lines) m.add(new THREE.LineSegments(unitEdges, pencil))
  return m
}
function round(r: number, y0: number, y1: number, color: string, x = 0, z = 0, rx = 1, rz = 1): THREE.Mesh {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, y1 - y0, 28), paint(color))
  m.position.set(x, (y0 + y1) / 2, z); m.scale.set(rx, 1, rz)
  return m
}
function legs(g: THREE.Group, w: number, d: number, h: number, color: string, t = 5) {
  for (const x of [-1, 1]) for (const z of [-1, 1]) g.add(box((x * w) / 2 - (x > 0 ? t : 0), (x * w) / 2 + (x < 0 ? t : 0), 0, h, (z * d) / 2 - (z > 0 ? t : 0), (z * d) / 2 + (z < 0 ? t : 0), color, false))
}

export interface Built {
  group: THREE.Group
  /** Opens the front of a place. 0 is closed and 1 is open. */
  movers: Map<string, (t: number) => void>
  /** The object that holds the things of a place. */
  holders: Map<string, THREE.Object3D>
}

const GOODS = ['#c9543a', '#e0a92e', '#4f86a8', '#7a9a57', '#a06a9b', '#8c7a64']
const hash = (s: string) => [...s].reduce((n, c) => (n * 31 + c.charCodeAt(0)) >>> 0, 7)

export function buildFurniture(f: Furniture, home: Home): Built {
  const g = new THREE.Group()
  const out: Built = { group: g, movers: new Map(), holders: new Map([[f.id, g]]) }
  const { w, d, h } = f
  const c = WOODS[f.color % WOODS.length]
  const dark = '#' + new THREE.Color(c).multiplyScalar(0.72).getHexString()
  const x = w / 2, z = d / 2
  const tops = childPlaces(home, 'furniture', f.id)

  /** An open cabinet, with its places in the front. */
  const cabinet = (y0: number, y1: number, places: Place[], back = true) => {
    const t = Math.min(2, w / 12)
    g.add(box(-x, -x + t, y0, y1, -z, z, c), box(x - t, x, y0, y1, -z, z, c), box(-x + t, x - t, y0, y0 + t, -z, z, c), box(-x + t, x - t, y1 - t, y1, -z, z, c))
    if (back) g.add(box(-x + t, x - t, y0 + t, y1 - t, -z, -z + 1, dark, false))
    if (!places.length) {
      if (f.kind === 'shelf') { for (let i = 1; i < 5; i++) { const y = y0 + ((y1 - y0) * i) / 5; g.add(box(-x + t, x - t, y - 1, y + 1, -z + 1, z, c)) } return }
      const n = Math.max(1, Math.round(w / 55)), drawers = f.kind === 'drawers' || f.kind === 'nightstand'
      if (drawers) { const m = Math.max(2, Math.round((y1 - y0) / 22)); for (let i = 0; i < m; i++) g.add(box(-x + 1, x - 1, y0 + ((y1 - y0) * i) / m + 0.6, y0 + ((y1 - y0) * (i + 1)) / m - 0.6, z, z + 1.6, c)) }
      else for (let i = 0; i < n; i++) g.add(box(-x + (w * i) / n + 0.6, -x + (w * (i + 1)) / n - 0.6, y0 + 1, y1 - 1, z, z + 1.8, c))
      return
    }
    const ix0 = -x + t, iw = w - 2 * t, iy1 = y1 - t, ih = y1 - y0 - 2 * t
    for (const cell of layoutFront(places, ih)) {
      const a = ix0 + iw * cell.x0, b = ix0 + iw * cell.x1, top = iy1 - ih * cell.y0, low = iy1 - ih * cell.y1
      if (cell.x0 > 0) g.add(box(a - 0.8, a + 0.8, low, top, -z + 1, z - 0.5, c, false))
      place(g, cell.place, a + 0.8, b - 0.8, low + 0.4, top - 0.4, -z + 1.5, z)
    }
  }
  /** Draws one place and what is in it, in the given space. */
  const place = (into: THREE.Object3D, p: Place, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
    const part = new THREE.Group()
    into.add(part)
    out.holders.set(p.id, part)
    if (p.kind === 'drawer') {
      const hh = Math.max(3, (y1 - y0) * 0.75)
      part.add(box(x0, x1, y0, y1, z1 - 0.3, z1 + 1.5, c), box((x0 + x1) / 2 - Math.min(8, (x1 - x0) / 5), (x0 + x1) / 2 + Math.min(8, (x1 - x0) / 5), (y0 + y1) / 2 - 0.8, (y0 + y1) / 2 + 0.8, z1 + 1.5, z1 + 3.4, dark, false))
      part.add(box(x0 + 1, x1 - 1, y0, y0 + 0.8, z0, z1, dark, false), box(x0 + 1, x0 + 1.8, y0, y0 + hh, z0, z1, dark, false), box(x1 - 1.8, x1 - 1, y0, y0 + hh, z0, z1, dark, false), box(x0 + 1, x1 - 1, y0, y0 + hh, z0, z0 + 0.8, dark, false))
      const way = (z1 - z0) * 0.78
      out.movers.set(p.id, t => { part.position.z = way * t })
      fill(part, p.id, x0 + 3, x1 - 3, y0 + 1, y0 + hh, z0 + 2, z1 - 2)
    } else if (p.kind === 'door') {
      const hinge = new THREE.Group()
      hinge.position.set(x0, 0, z1)
      hinge.add(box(0, x1 - x0, y0, y1, -0.3, 1.5, c), box(x1 - x0 - 5, x1 - x0 - 3.6, (y0 + y1) / 2 - 7, (y0 + y1) / 2 + 7, 1.5, 3.2, dark, false))
      part.add(hinge)
      out.movers.set(p.id, t => { hinge.rotation.y = -t * 1.95 })
      fill(part, p.id, x0 + 2, x1 - 2, y0, y1, z0 + 2, z1 - 3)
    } else if (p.kind === 'box') {
      const m = '#c7a56f'
      part.add(box(x0, x1, y0, y0 + 0.6, z0, z1, m), box(x0, x0 + 0.6, y0, y1, z0, z1, m), box(x1 - 0.6, x1, y0, y1, z0, z1, m), box(x0, x1, y0, y1, z0, z0 + 0.6, m), box(x0, x1, y0, y1, z1 - 0.6, z1, m))
      const lid = new THREE.Group()
      lid.position.set(0, y1, z0)
      lid.add(box(x0, x1, 0, 0.7, 0, z1 - z0, '#d9bb88'))
      part.add(lid)
      out.movers.set(p.id, t => { lid.rotation.x = -t * 1.8 })
      fill(part, p.id, x0 + 1, x1 - 1, y0 + 0.8, y1 - 0.5, z0 + 1, z1 - 1)
    } else {
      part.add(box(x0, x1, y0, y0 + 1.5, z0, z1 - 1, c))
      fill(part, p.id, x0 + 2, x1 - 2, y0 + 1.5, y1, z0 + 2, z1 - 3)
    }
  }
  /** Puts the boxes and the things of a place next to each other. */
  const fill = (into: THREE.Object3D, id: string, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) => {
    const boxes = childPlaces(home, 'place', id), goods = thingsAt(home, 'place', id).slice(0, 12)
    const n = boxes.length + goods.length
    if (!n || x1 - x0 < 1) return
    const weights = [...boxes.map(() => 1.8), ...goods.map(() => 1)], total = weights.reduce((a, b) => a + b, 0)
    let at = x0
    weights.forEach((k, i) => {
      const step = ((x1 - x0) * k) / total, a = at + step * 0.08, b = at + step * 0.92
      at += step
      const room = y1 - y0
      if (i < boxes.length) { place(into, boxes[i], a, Math.min(b, a + 60), y0, y0 + Math.min(room * 0.85, 28), z0, Math.min(z1, z0 + 45)); return }
      const t = goods[i - boxes.length], s = hash(t.id)
      const gw = Math.min(b - a, 14 + (s % 9)), gh = Math.min(room * 0.8, 6 + (s % 13)), gd = Math.min(z1 - z0, 12 + (s % 14)), mid = (a + b) / 2, mz = (z0 + z1) / 2
      const m = box(mid - gw / 2, mid + gw / 2, y0, y0 + gh, mz - gd / 2, mz + gd / 2, GOODS[s % GOODS.length])
      into.add(m)
      out.holders.set(t.id, m)
    })
  }

  const white = '#f3f6f4', steel = '#c3ccc9', glass = '#bcd9e4'
  switch (f.kind) {
    case 'bedDouble': case 'bedSingle': {
      const m = Math.min(h, 55)
      g.add(box(-x, x, 5, m * 0.55, -z, z, '#cfae7f'), box(-x + 1, x - 1, m * 0.55, m, -z + 3, z - 1, '#f6f6f2'), box(-x, x, 0, m + 40, -z, -z + 4, '#cfae7f'), box(-x, x, m * 0.6, m + 1.5, -z + 62, z, c))
      const n = f.kind === 'bedDouble' ? 2 : 1, pw = (w - 16) / n - 4
      for (let i = 0; i < n; i++) { const a = -x + 8 + i * (pw + 8); g.add(box(a, a + pw, m, m + 10, -z + 12, -z + 48, '#ffffff')) }
      break
    }
    case 'sofa': { const a = Math.min(18, w * 0.12); g.add(box(-x, x, 8, h * 0.5, -z + d * 0.25, z, c), box(-x, x, 8, h, -z, -z + d * 0.27, c), box(-x, -x + a, 8, h * 0.7, -z, z, c), box(x - a, x, 8, h * 0.7, -z, z, c)); legs(g, w, d, 8, '#4c4438'); break }
    case 'table': g.add(box(-x, x, h - 3.5, h, -z, z, c)); legs(g, w - 6, d - 6, h - 3.5, dark); break
    case 'desk': case 'workbench': {
      g.add(box(-x, x, h - 4, h, -z, z, c)); legs(g, w - 4, d - 4, h - 4, dark)
      if (tops.length) for (const cell of layoutFront(tops, h - 12)) place(g, cell.place, -x + 7 + (w - 14) * cell.x0, -x + 7 + (w - 14) * cell.x1, h - 5 - (h - 12) * cell.y1, h - 5 - (h - 12) * cell.y0, -z + 4, z - 2)
      break
    }
    case 'chair': g.add(box(-x, x, h * 0.48, h * 0.52, -z, z, c), box(-x, x, h * 0.62, h, -z, -z + 3, c)); legs(g, w, d, h * 0.48, dark, 3.5); break
    case 'tv': cabinet(0, h, tops); g.add(box(-w * 0.36, w * 0.36, h + 6, h + 6 + w * 0.42, -4, -1, '#20302c'), box(-12, 12, h, h + 6, -6, 2, '#20302c', false)); break
    case 'fridge': g.add(box(-x, x, 2, h, -z, z - 5, white), box(-x, x, 2, h * 0.68, z - 4.5, z, white), box(-x, x, h * 0.69, h, z - 4.5, z, white), box(x - 7, x - 5, h * 0.3, h * 0.64, z, z + 3, steel, false), box(x - 7, x - 5, h * 0.72, h * 0.9, z, z + 3, steel, false)); break
    case 'stove': {
      g.add(box(-x, x, 3, h - 2, -z, z, white), box(-x, x, h - 2, h, -z, z, '#39443f'), box(-x + 6, x - 6, h * 0.25, h * 0.68, z, z + 1, '#39443f'), box(-x + 6, x - 6, h * 0.73, h * 0.76, z, z + 4, steel, false))
      for (const a of [-1, 1]) for (const b of [-1, 1]) g.add(round(Math.min(w, d) * 0.13, h, h + 2, '#78827e', a * w * 0.23, b * d * 0.2))
      break
    }
    case 'counter': cabinet(0, h - 3, tops); g.add(box(-x - 0.5, x + 0.5, h - 3, h, -z, z + 1.5, '#8f9a96')); break
    case 'kitchenSink': g.add(box(-x, x, 0, h - 6, -z, z, steel), box(-x, x, h - 6.5, h - 6, -z, z, '#8b9793', false), round(1.4, h - 6, h + 22, steel, 0, -z + 4), box(-1.2, 1.2, h + 20, h + 22.5, -z + 3, -z + 20, steel, false)); break
    case 'laundryTank': g.add(box(-x, x, h - 32, h, -z, z, white), box(-x + 4, x - 4, h - 0.2, h + 0.3, -z + 9, z - 4, '#aebbb6', false), box(-x * 0.4, x * 0.4, 0, h - 32, -z, 0, white), round(1.4, h, h + 18, steel, 0, -z + 4)); break
    case 'sink': g.add(box(-x, x, h - 14, h, -z, z, white), round(Math.min(w, d) * 0.36, h - 0.1, h + 0.3, '#aebbb6', 0, 2, 1.15, 0.9), round(6, 0, h - 14, white, 0, -z + 10), round(1.2, h, h + 14, steel, 0, -z + 5)); break
    case 'washer': { g.add(box(-x, x, 0, h, -z, z, white), box(-x + 2, x - 2, h - 12, h - 3, z, z + 0.8, '#dbe3e0')); const r = round(w * 0.3, 0, 3, glass); r.rotation.x = Math.PI / 2; r.position.set(0, h * 0.45, z + 1); g.add(r); break }
    case 'toilet': { const t = d * 0.3; g.add(box(-x, x, h * 0.5, h, -z, -z + t, white), round(w * 0.34, 0, h * 0.42, white, 0, t / 2, 1, 1.25), round(w * 0.47, h * 0.42, h * 0.53, white, 0, t / 2, 1, 1.35)); break }
    case 'shower': {
      g.add(box(-x, x, 0, 4, -z, z, '#e3ebe8'))
      const m = new THREE.MeshLambertMaterial({ color: glass, transparent: true, opacity: 0.28, depthWrite: false })
      for (const [a, b, e, k] of [[-x, x, z - 1, z]]) { const p = new THREE.Mesh(unitBox, m); p.scale.set(b - a, h - 4, k - e); p.position.set(0, (h + 4) / 2, (e + k) / 2); p.add(new THREE.LineSegments(unitEdges, pencil)); g.add(p) }
      break
    }
    case 'box': {
      g.add(box(-x, x, 0, 1.5, -z, z, c), box(-x, -x + 1.5, 0, h - 2, -z, z, c), box(x - 1.5, x, 0, h - 2, -z, z, c), box(-x, x, 0, h - 2, -z, -z + 1.5, c), box(-x, x, 0, h - 2, z - 1.5, z, c))
      const lid = new THREE.Group(); lid.position.set(0, h - 2, -z); lid.add(box(-x, x, 0, 2, 0, d, c)); g.add(lid)
      out.movers.set(f.id, t => { lid.rotation.x = -t * 1.8 })
      if (tops.length) for (const cell of layoutFront(tops, h - 4)) place(g, cell.place, -x + 2 + (w - 4) * cell.x0, -x + 2 + (w - 4) * cell.x1, 2 + (h - 5) * (1 - cell.y1), 2 + (h - 5) * (1 - cell.y0), -z + 2, z - 2)
      break
    }
    default: cabinet(f.z > 0 ? 0 : Math.min(6, h * 0.05), h, tops, true); if (f.z === 0) g.add(box(-x + 2, x - 2, 0, Math.min(6, h * 0.05), -z, z - 4, dark, false))
  }
  return out
}
