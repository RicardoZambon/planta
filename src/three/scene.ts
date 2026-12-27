import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { Floor, Home, Parent, RouteKind, Side, Vec } from '../core/types'
import { inWall } from '../core/types'
import { layerOf } from '../core/catalog'
import { elevation } from '../core/drill'
import { nearestOnSegment } from '../core/geometry'
import { indexPlaces, pathOf } from '../core/places'
import { faceContains, namedFaces } from '../core/rooms'
import { frameOf, fromWall, openingsOf, resolveSpot, solidParts, toWall, wallHeight, wallOutline } from '../core/walls'
import { box, buildFurniture, paint, shared, type Built } from './furniture'

export type WallMode = 'solid' | 'faded' | 'low'
export interface Options {
  floorId: string
  walls: WallMode
  ceiling: boolean
  allFloors: boolean
  furniture: boolean
  layers: Record<RouteKind, boolean>
  circuit: string | null
  selected: string | null
}
export interface Hit { type: 'wall' | 'furniture' | 'route' | 'point' | 'opening'; id: string; at?: { s: number; z: number; side: Side } }

const LOW = 110
/** Plan x is world x, plan y is world z, and height is world y. */
const v3 = (p: { x: number; y: number; z: number }) => new THREE.Vector3(p.x, p.z, p.y)

function prism(poly: Vec[], z0: number, z1: number): THREE.BufferGeometry {
  const pos: number[] = []
  const push = (...ps: [Vec, number][]) => { for (const [p, z] of ps) pos.push(p.x, z, p.y) }
  const n = poly.length
  for (let i = 1; i + 1 < n; i++) { push([poly[0], z1], [poly[i + 1], z1], [poly[i], z1]); push([poly[0], z0], [poly[i], z0], [poly[i + 1], z0]) }
  for (let i = 0; i < n; i++) { const a = poly[i], b = poly[(i + 1) % n]; push([a, z0], [a, z1], [b, z1]); push([a, z0], [b, z1], [b, z0]) }
  const g = new THREE.BufferGeometry()
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3))
  g.computeVertexNormals()
  return g
}

export class Scene3D {
  private renderer: THREE.WebGLRenderer
  private scene = new THREE.Scene()
  private camera = new THREE.PerspectiveCamera(50, 1, 5, 20000)
  private orbit: OrbitControls
  private world = new THREE.Group()
  private built = new Map<string, Built>()
  private home: Home | null = null
  private opt: Options | null = null
  private frame = 0
  private dirty = true
  private last = 0
  private flight: { p0: THREE.Vector3; p1: THREE.Vector3; t0: THREE.Vector3; t1: THREE.Vector3; t: number } | null = null
  /** How far each opened place is, from 0 to 1. */
  private opened = new Map<string, number>()
  private target: Parent | null = null
  private thing: string | null = null
  private label: THREE.Object3D | null = null
  private keys = new Set<string>()
  private yaw = 0
  private pitch = 0
  private look: { x: number; y: number } | null = null
  walking = false
  onPick: (h: Hit | null, twice: boolean) => void = () => {}
  private canvas: HTMLCanvasElement

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true })
    this.renderer.setPixelRatio(Math.min(2, devicePixelRatio))
    this.scene.background = new THREE.Color('#dfeae5')
    this.scene.add(new THREE.HemisphereLight('#ffffff', '#b9c7bf', 2.1))
    const sun = new THREE.DirectionalLight('#fff3d8', 1.5)
    sun.position.set(-500, 1000, 700)
    this.scene.add(sun, this.world)
    this.orbit = new OrbitControls(this.camera, canvas)
    this.orbit.enableDamping = true
    this.orbit.dampingFactor = 0.12
    this.orbit.maxPolarAngle = Math.PI * 0.495
    this.orbit.minDistance = 40; this.orbit.maxDistance = 6000
    this.orbit.addEventListener('change', () => { this.dirty = true })
    canvas.addEventListener('pointerdown', this.down)
    canvas.addEventListener('pointermove', this.moved)
    canvas.addEventListener('pointerup', this.up)
    canvas.addEventListener('dblclick', this.twice)
    this.frame = requestAnimationFrame(this.tick)
  }
  dispose() {
    cancelAnimationFrame(this.frame)
    this.orbit.dispose()
    this.clear(this.world)
    this.canvas.removeEventListener('pointerdown', this.down); this.canvas.removeEventListener('pointermove', this.moved)
    this.canvas.removeEventListener('pointerup', this.up); this.canvas.removeEventListener('dblclick', this.twice)
    this.renderer.dispose()
  }
  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false)
    this.camera.aspect = w / h
    this.camera.updateProjectionMatrix()
    this.dirty = true
  }
  private clear(g: THREE.Object3D) {
    g.traverse(o => {
      const m = o as THREE.Mesh
      if (m.geometry && !shared.has(m.geometry)) m.geometry.dispose()
      const mat = m.material as THREE.Material | undefined
      if (mat?.userData.own) { (mat as THREE.SpriteMaterial).map?.dispose(); mat.dispose() }
    })
    g.clear()
  }
  private get floor(): Floor | null { return this.home?.floors.find(f => f.id === this.opt?.floorId) ?? null }

  update(home: Home, opt: Options) {
    this.home = home; this.opt = { ...opt, layers: { ...opt.layers } }
    this.clear(this.world)
    this.label = null
    this.built.clear()
    for (const f of home.floors) if (f.id === opt.floorId || opt.allFloors) this.addFloor(home, f, opt)
    this.showTarget()
    this.dirty = true
  }

  private own<T extends THREE.Material>(m: T): T { m.userData.own = true; return m }

  private addFloor(home: Home, floor: Floor, opt: Options) {
    const g = new THREE.Group()
    g.position.y = elevation(home, floor)
    this.world.add(g)
    const faded = opt.walls === 'faded'
    const wallMat = this.own(new THREE.MeshLambertMaterial({ color: '#f4efe4', transparent: faded, opacity: faded ? 0.16 : 1, depthWrite: !faded, side: THREE.DoubleSide }))
    const chosen = this.own(new THREE.MeshLambertMaterial({ color: '#7fb8a5', transparent: faded, opacity: faded ? 0.4 : 1, depthWrite: !faded, side: THREE.DoubleSide }))
    const cap = this.own(new THREE.MeshLambertMaterial({ color: '#4d635c', transparent: faded, opacity: faded ? 0.5 : 1 }))
    const line = this.own(new THREE.LineBasicMaterial({ color: '#33473f', transparent: true, opacity: faded ? 0.35 : 0.55 }))

    for (const w of floor.walls) {
      const f = frameOf(w), o = wallOutline(floor, w)
      const parts = solidParts(floor, w)
      const s0 = Math.min(...parts.map(p => p.s0)), s1 = Math.max(...parts.map(p => p.s1))
      const top = opt.walls === 'low' ? Math.min(LOW, wallHeight(floor, w)) : wallHeight(floor, w)
      for (const p of parts) {
        const z1 = Math.min(p.z1, top)
        if (p.z0 >= z1) continue
        const first = p.s0 === s0, end = p.s1 === s1
        const poly: Vec[] = [
          fromWall(f, first ? o.L[0] : p.s0, f.half), fromWall(f, end ? o.L[1] : p.s1, f.half), ...(end && o.poly.includes(w.b) ? [w.b] : []),
          fromWall(f, end ? o.R[1] : p.s1, -f.half), fromWall(f, first ? o.R[0] : p.s0, -f.half), ...(first && o.poly.includes(w.a) ? [w.a] : []),
        ]
        const geo = prism(poly, p.z0, z1)
        const m = new THREE.Mesh(geo, w.id === opt.selected ? chosen : wallMat)
        m.userData.hit = { type: 'wall', id: w.id }
        m.add(new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), line))
        g.add(m)
        if (z1 === top) { const c = new THREE.Mesh(prism(poly, top, top + 0.6), cap); g.add(c) }
      }
      for (const h of openingsOf(floor, w)) this.addOpening(g, w, h, top)
    }
    for (const face of namedFaces(floor)) {
      const shape = new THREE.Shape(face.poly.map(p => new THREE.Vector2(p.x, p.y)))
      for (const h of face.holes) shape.holes.push(new THREE.Path(h.map(p => new THREE.Vector2(p.x, p.y))))
      const geo = new THREE.ShapeGeometry(shape)
      geo.rotateX(Math.PI / 2)
      const c = ['#efe2c6', '#e2ead8', '#d9e6ec', '#ece1d2', '#e6dfe8', '#dbeae4'][(face.room?.color ?? 0) % 6]
      const m = new THREE.Mesh(geo, this.own(new THREE.MeshLambertMaterial({ color: c, side: THREE.DoubleSide })))
      m.userData.hit = null
      g.add(m)
      if (opt.ceiling && opt.walls !== 'low') {
        const t = m.clone(); t.material = this.own(new THREE.MeshLambertMaterial({ color: '#fbfaf5', side: THREE.DoubleSide, transparent: faded, opacity: faded ? 0.25 : 1 }))
        t.position.y = floor.height; g.add(t)
      }
    }
    if (opt.furniture) for (const f of floor.furniture) {
      const b = buildFurniture(f, home)
      b.group.position.set(f.x, f.z, f.y)
      b.group.rotation.y = (-f.rot * Math.PI) / 180
      b.group.userData.hit = { type: 'furniture', id: f.id }
      if (f.id === opt.selected) {
        const s = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(f.w + 3, f.h + 3, f.d + 3)), this.own(new THREE.LineBasicMaterial({ color: '#0f7a62' })))
        s.position.y = f.h / 2; b.group.add(s)
      }
      this.built.set(f.id, b)
      g.add(b.group)
    }
    for (const r of floor.routes) {
      if (!opt.layers[r.kind]) continue
      const pts = r.points.map(p => resolveSpot(floor, p)).filter(p => p !== null).map(v3)
      if (!pts.length) continue
      const dim = opt.circuit !== null && r.circuit !== opt.circuit
      const mat = this.own(new THREE.MeshLambertMaterial({ color: r.id === opt.selected ? '#f6c722' : layerOf(r.kind).color, transparent: dim, opacity: dim ? 0.15 : 1 }))
      const rad = Math.max(1.1, r.diameter / 2), hit = { type: 'route', id: r.id }
      pts.forEach((p, i) => {
        const ball = new THREE.Mesh(new THREE.SphereGeometry(rad * 1.15, 12, 8), mat)
        ball.position.copy(p); ball.userData.hit = hit; g.add(ball)
        const q = pts[i + 1]
        if (!q || p.distanceTo(q) < 0.1) return
        const l = p.distanceTo(q)
        const tube = new THREE.Mesh(new THREE.CylinderGeometry(rad, rad, l, 10), mat)
        tube.position.copy(p).lerp(q, 0.5); tube.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), q.clone().sub(p).normalize())
        tube.userData.hit = hit; g.add(tube)
      })
      let best = 0, at = pts[0]
      for (let i = 1; i < pts.length; i++) { const l = pts[i].distanceTo(pts[i - 1]); if (l > best) { best = l; at = pts[i].clone().lerp(pts[i - 1], 0.5) } }
      if (!dim) { const s = this.tag(layerOf(r.kind).pt1, layerOf(r.kind).color, 13); s.position.copy(at); s.position.y += rad + 5; g.add(s) }
    }
    for (const p of floor.points) {
      if (!opt.layers[p.layer]) continue
      const at = resolveSpot(floor, p.at)
      if (!at) continue
      const c = p.id === opt.selected ? '#f6c722' : layerOf(p.layer).color
      const b = new THREE.Group()
      if (inWall(p.at)) {
        const wallId = p.at.wall, w = floor.walls.find(x => x.id === wallId)!, f = frameOf(w), k = p.at.side === 'L' ? 1 : -1
        const face = fromWall(f, p.at.s, k * f.half)
        b.position.set(face.x, p.at.z, face.y)
        b.rotation.y = Math.atan2(f.n.x * k, f.n.y * k)
        b.add(box(-p.w / 2, p.w / 2, -p.h / 2, p.h / 2, -4, 1, '#ffffff'), box(-p.w / 4, p.w / 4, -p.h / 4, p.h / 4, 1, 1.8, c, false))
      } else { b.position.copy(v3(at)); b.add(box(-p.w / 2, p.w / 2, -1.5, 1.5, -p.w / 2, p.w / 2, c)) }
      b.userData.hit = { type: 'point', id: p.id }
      g.add(b)
    }
  }

  private addOpening(g: THREE.Group, w: Floor['walls'][number], o: Floor['openings'][number], top: number) {
    const f = frameOf(w), c = fromWall(f, o.s, 0), k = o.swing === 'L' ? 1 : -1
    const b = new THREE.Group()
    b.position.set(c.x, 0, c.y)
    b.rotation.y = -Math.atan2(f.u.y, f.u.x)
    b.userData.hit = { type: 'opening', id: o.id }
    const z1 = Math.min(o.sill + o.h, top), x = o.w / 2
    if (o.sill >= top) return
    if (o.kind === 'door' && z1 > 0) {
      const leaf = new THREE.Group(), left = (o.hinge === 'a')
      // Local z is against the side L.
      const zs = -k * f.half
      if (o.sliding) { leaf.add(box(-x, 4, 0, z1, -1.5, 1.5, '#c99f68')); leaf.position.z = zs * 0.6 }
      else { leaf.position.set(left ? -x : x, 0, zs); leaf.add(left ? box(0, o.w, 0, z1, -1.8, 1.8, '#c99f68') : box(-o.w, 0, 0, z1, -1.8, 1.8, '#c99f68')); leaf.rotation.y = (left ? 1 : -1) * k * 1.25 }
      b.add(leaf)
    } else if (o.kind === 'window') {
      const glass = new THREE.Mesh(new THREE.BoxGeometry(o.w, z1 - o.sill, 1), this.own(new THREE.MeshLambertMaterial({ color: '#a8d2e2', transparent: true, opacity: 0.35, depthWrite: false })))
      glass.position.y = (o.sill + z1) / 2
      b.add(glass, box(-x, x, o.sill, o.sill + 3, -3, 3, '#ffffff', false), box(-1.5, 1.5, o.sill, z1, -2, 2, '#ffffff', false), box(-x, -x + 3, o.sill, z1, -3, 3, '#ffffff', false), box(x - 3, x, o.sill, z1, -3, 3, '#ffffff', false))
      if (top >= o.sill + o.h) b.add(box(-x, x, z1 - 3, z1, -3, 3, '#ffffff', false))
    }
    g.add(b)
  }

  private tag(text: string, color: string, size: number, wide = false): THREE.Sprite {
    const c = document.createElement('canvas'), g = c.getContext('2d')!
    const font = '600 40px Bahnschrift, "DIN Alternate", "Roboto Condensed", sans-serif'
    g.font = font
    const w = wide ? Math.ceil(g.measureText(text).width) + 40 : 64
    c.width = w; c.height = 64
    g.fillStyle = color; g.beginPath(); g.roundRect(3, 3, w - 6, 58, wide ? 6 : 29); g.fill()
    g.lineWidth = 4; g.strokeStyle = wide ? '#17302a' : '#fff'; g.stroke()
    g.font = font; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = wide ? '#17302a' : '#fff'; g.fillText(text, w / 2, 34)
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace
    const s = new THREE.Sprite(this.own(new THREE.SpriteMaterial({ map: t, depthTest: !wide, transparent: true })))
    s.scale.set((size * w) / 64, size, 1)
    if (wide) s.renderOrder = 10
    return s
  }

  // --- Going to a place ---

  overview() {
    const f = this.floor
    if (!f || !this.home) return
    this.setWalk(false)
    this.target = null; this.showTarget()
    const pts = f.walls.flatMap(w => [w.a, w.b])
    const xs = pts.length ? pts.map(p => p.x) : [0, 400], ys = pts.length ? pts.map(p => p.y) : [0, 300]
    const c = new THREE.Vector3((Math.min(...xs) + Math.max(...xs)) / 2, elevation(this.home, f), (Math.min(...ys) + Math.max(...ys)) / 2)
    const r = Math.max(Math.max(...xs) - Math.min(...xs), (Math.max(...ys) - Math.min(...ys)) * 1.1, 300) * Math.max(1, 1.25 / this.camera.aspect)
    this.fly(c.clone().add(new THREE.Vector3(-r * 0.28, r * 0.85, r * 0.75)), c)
  }
  above() {
    const f = this.floor
    if (!f) return
    this.overview()
    if (this.flight) { const d = this.flight.p1.distanceTo(this.flight.t1); this.flight.p1.copy(this.flight.t1).add(new THREE.Vector3(0, d, 1)) }
  }
  private fly(p: THREE.Vector3, t: THREE.Vector3) {
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches || this.last === 0
    this.flight = { p0: this.camera.position.clone(), p1: p, t0: this.orbit.target.clone(), t1: t, t: still ? 1 : 0 }
    this.dirty = true
  }
  /** Goes to a thing's place and opens the furniture. */
  flyTo(target: Parent, thing: string | null = null) {
    if (!this.home) return
    this.setWalk(false)
    this.target = target; this.thing = thing
    this.opened.clear()
    this.showTarget()
    const ix = indexPlaces(this.home), steps = pathOf(ix, target)
    const holder = steps.find(s => s.t === 'furniture')
    if (holder) {
      const { item: f, floor } = ix.furniture.get(holder.id)!
      const rot = (f.rot * Math.PI) / 180, front = { x: -Math.sin(rot), y: Math.cos(rot) }
      const base = elevation(this.home, floor) + f.z
      const spot = new THREE.Vector3()
      this.world.updateMatrixWorld(true)
      const inside = steps.at(-1)!.t === 'place' ? this.built.get(f.id)?.holders.get(steps.at(-1)!.id) : null
      if (inside) new THREE.Box3().setFromObject(inside).getCenter(spot)
      else spot.set(f.x, base + f.h * 0.55, f.y)
      const wish = Math.max(200, f.w * 1.5, f.h * 1.35) * Math.max(1, 0.85 / this.camera.aspect)
      spot.y = spot.y * 0.45 + (base + f.h * 0.5) * 0.55
      const p = new THREE.Vector3(f.x + front.x * (f.d / 2 + wish) + front.y * wish * 0.28, Math.max(spot.y + 85, base + f.h * 0.8 + 40), f.y + front.y * (f.d / 2 + wish) - front.x * wish * 0.28)
      this.fly(p, spot)
    } else {
      const r = ix.rooms.get(target.id)
      if (!r) return
      const c = v3({ ...r.room.at, z: elevation(this.home, r.floor) + 40 })
      this.fly(c.clone().add(new THREE.Vector3(-90, 380, 340)), c)
    }
  }
  /** The yellow label over the place, and the doors and drawers to open. */
  private showTarget() {
    this.dropLabel()
    if (!this.home || !this.target) { this.opened.clear(); return }
    const ix = indexPlaces(this.home), steps = pathOf(ix, this.target), last = steps.at(-1)
    if (!last) return
    const want = steps.filter(s => s.t === 'place' || s.t === 'furniture').map(s => s.id)
    for (const id of want) if (!this.opened.has(id)) this.opened.set(id, 0)
    this.applyOpen()
    const f = steps.find(s => s.t === 'furniture'), built = f ? this.built.get(f.id) : null
    const thing = this.home.things.find(t => t.id === this.thing)
    const s = this.tag(thing?.name ?? last.name, '#f6c722', 13, true)
    if (f && built) {
      // The label is inside the drawer in the scene, so it moves with it.
      const mesh = (thing && built.holders.get(thing.id)) as THREE.Mesh | undefined
      if (mesh) {
        mesh.material = paint('#f6c722')
        s.position.copy(mesh.position); s.position.y += mesh.scale.y / 2 + 14
        mesh.parent!.add(s)
      } else {
        const part = last.t === 'place' ? built.holders.get(last.id) : null
        if (part) {
          const b = new THREE.Box3()
          built.group.updateMatrixWorld(true)
          b.setFromObject(part).getCenter(s.position); s.position.y = b.max.y + 9
          part.worldToLocal(s.position)
          part.add(s)
        } else { s.position.set(0, ix.furniture.get(f.id)!.item.h + 16, 0); built.group.add(s) }
      }
    } else {
      s.position.copy(v3({ ...ix.rooms.get(last.id)?.room.at ?? { x: 0, y: 0 }, z: 120 }))
      const r = ix.rooms.get(last.id)
      if (r) s.position.y += elevation(this.home, r.floor)
      this.world.add(s)
    }
    this.label = s
  }
  private dropLabel() {
    if (!this.label) return
    this.label.removeFromParent(); this.clear(this.label); this.label = null
  }
  private applyOpen() {
    for (const b of this.built.values()) for (const [id, move] of b.movers) { const t = this.opened.get(id); if (t !== undefined) move(t * t * (3 - 2 * t)) }
  }
  forget() { this.target = null; this.thing = null; this.opened.clear(); this.dropLabel(); this.dirty = true }

  // --- Walking ---

  setWalk(on: boolean) {
    if (on === this.walking) return
    this.walking = on
    this.orbit.enabled = !on
    this.keys.clear()
    if (on && this.home) {
      const f = this.floor!
      const big = namedFaces(f).sort((a, b) => b.area - a.area)[0]
      const at = big?.label ?? { x: 0, y: 0 }
      this.flight = null
      this.camera.position.set(at.x, elevation(this.home, f) + Math.min(160, f.height - 20), at.y)
      this.yaw = 0; this.pitch = -0.08
      if (big) {
        // Starts near one end of the longest view through the room.
        const free = (k: number) => { const d = { x: -Math.sin((k * Math.PI) / 2), y: -Math.cos((k * Math.PI) / 2) }; let r = 0; while (r < 3000 && faceContains(big, { x: at.x + d.x * r, y: at.y + d.y * r })) r += 10; return { d, r } }
        const best = [0, 1, 2, 3].map(k => ({ k, front: free(k), back: free(k + 2) })).sort((a, b) => b.front.r + b.back.r - a.front.r - a.back.r)[0]
        const step = Math.max(0, best.back.r - 70)
        this.yaw = (best.k * Math.PI) / 2
        this.camera.position.x += best.back.d.x * step; this.camera.position.z += best.back.d.y * step
      }
      this.camera.fov = this.camera.aspect < 1 ? 84 : 68; this.camera.near = 3
    } else {
      this.camera.fov = 50; this.camera.near = 5
      const d = new THREE.Vector3(); this.camera.getWorldDirection(d)
      this.orbit.target.copy(this.camera.position).addScaledVector(d, 200)
    }
    this.camera.updateProjectionMatrix()
    this.dirty = true
  }
  key(k: string, on: boolean) { if (on) this.keys.add(k); else this.keys.delete(k) }
  /** Stops at walls, but goes through doors and gaps. */
  private step(dx: number, dy: number) {
    const f = this.floor!, R = 18
    const p = { x: this.camera.position.x + dx, y: this.camera.position.z + dy }
    for (const w of f.walls) {
      const fr = frameOf(w), c = toWall(fr, p)
      if (openingsOf(f, w).some(o => o.kind !== 'window' && Math.abs(c.s - o.s) < o.w / 2 - 8)) continue
      const n = nearestOnSegment(p, w.a, w.b), need = R + fr.half
      if (n.d >= need || n.d < 1e-6) continue
      const k = need / n.d
      p.x = n.at.x + (p.x - n.at.x) * k; p.y = n.at.y + (p.y - n.at.y) * k
    }
    this.camera.position.x = p.x; this.camera.position.z = p.y
  }

  // --- Pointer ---
  private from: { x: number; y: number } | null = null
  private down = (e: PointerEvent) => {
    this.from = { x: e.clientX, y: e.clientY }
    this.flight = null
    if (this.walking) { this.look = { x: e.clientX, y: e.clientY }; this.canvas.setPointerCapture(e.pointerId) }
  }
  private moved = (e: PointerEvent) => {
    if (!this.look) return
    this.yaw += (e.clientX - this.look.x) * 0.0042
    this.pitch = Math.min(1.3, Math.max(-1.3, this.pitch + (e.clientY - this.look.y) * 0.0042))
    this.look = { x: e.clientX, y: e.clientY }
    this.dirty = true
  }
  private up = (e: PointerEvent) => {
    this.look = null
    if (this.from && Math.hypot(e.clientX - this.from.x, e.clientY - this.from.y) < 6) this.onPick(this.pick(e), false)
    this.from = null
  }
  private twice = (e: MouseEvent) => this.onPick(this.pick(e), true)
  private pick(e: { clientX: number; clientY: number }): Hit | null {
    const r = this.canvas.getBoundingClientRect()
    const ray = new THREE.Raycaster()
    ray.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera)
    const hits = ray.intersectObject(this.world, true).filter(h => (h.object as THREE.Mesh).isMesh)
    // A faded wall lets the pointer through to what is behind it.
    let wall: Hit | null = null
    for (const h of hits) {
      let o: THREE.Object3D | null = h.object
      while (o && o.userData.hit === undefined) o = o.parent
      const hit = o?.userData.hit as Hit | null | undefined
      if (!hit) { if (hit === null) break; continue }
      if (hit.type !== 'wall') return { ...hit }
      const w = this.floor?.walls.find(x => x.id === hit.id)
      if (!w || wall) continue
      const c = toWall(frameOf(w), { x: h.point.x, y: h.point.z })
      wall = { ...hit, at: { s: c.s, z: h.point.y - elevation(this.home!, this.floor!), side: c.q >= 0 ? 'L' : 'R' } }
      if (this.opt?.walls !== 'faded') return wall
    }
    return wall
  }

  private tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick)
    const dt = Math.min(0.05, (now - this.last) / 1000)
    this.last = now
    if (this.flight) {
      const f = this.flight
      f.t = Math.min(1, f.t + dt / 0.9)
      const k = f.t * f.t * (3 - 2 * f.t)
      this.camera.position.lerpVectors(f.p0, f.p1, k); this.orbit.target.lerpVectors(f.t0, f.t1, k)
      if (f.t >= 1) this.flight = null
      this.dirty = true
    } else for (const [id, t] of this.opened) if (t < 1) { this.opened.set(id, Math.min(1, t + dt / 0.6)); this.applyOpen(); this.dirty = true }
    if (this.walking) {
      const k = (a: string, b: string) => (this.keys.has(a) || this.keys.has(b) ? 1 : 0)
      const ahead = k('w', 'arrowup') - k('s', 'arrowdown'), turn = k('e', 'arrowright') - k('q', 'arrowleft'), side = (this.keys.has('d') ? 1 : 0) - (this.keys.has('a') ? 1 : 0)
      if (turn) { this.yaw += turn * dt * 1.9; this.dirty = true }
      if (ahead || side) {
        const v = 170 * dt
        this.step((Math.sin(this.yaw) * ahead + Math.cos(this.yaw) * side) * v, (-Math.cos(this.yaw) * ahead + Math.sin(this.yaw) * side) * v)
        this.dirty = true
      }
      this.camera.rotation.set(0, 0, 0)
      this.camera.rotateY(-this.yaw); this.camera.rotateX(this.pitch)
    } else this.orbit.update()
    if (!this.dirty) return
    this.dirty = false
    this.renderer.render(this.scene, this.camera)
  }
}
