<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import type { Floor, Furniture, InWall, Opening, Spot, Vec } from '../core/types'
import { inWall, uid } from '../core/types'
import { furnitureKind, layerOf, pointStyle } from '../core/catalog'
import { addRoomRect, addWall, joinCircuit, moveNode, moveWall, routeStep, setEdgeLength } from '../core/edit'
import { doorSweep } from '../core/fit'
import { dist, dot, mul, sub, unit, add } from '../core/geometry'
import { snapAlong, snapFurniture, snapPoint, snapRoomCorner, type Snap } from '../core/snap'
import { parseLength, parseSize } from '../core/units'
import { faceSpans, frameOf, fromWall, resolveSpot, spanAt, toWall, wallOutline } from '../core/walls'
import { roomAt } from '../core/rooms'
import { areaText, cancelPreview, clashes, cm, commit, edit, faces, finishRoute, floor, floorsSorted, name, photoUrl, preview, removeSelected, sameCopy, say, sayMoved, select, selected, setTool, tr, ui, wallFrom } from './app'
import { FILLS, ROOM_FILLS, planSymbol } from './symbols'
import NumField from './NumField.vue'
import Sign from './Sign.vue'
import Tape from './Tape.vue'
import Icon from './Icon.vue'
import ToolOptions from './ToolOptions.vue'

const svg = ref<SVGSVGElement>()
const size = reactive({ w: 800, h: 600 })
const cam = reactive({ x: 300, y: 250, k: 0.9 })
const view = computed(() => `translate(${size.w / 2 - cam.x * cam.k} ${size.h / 2 - cam.y * cam.k}) scale(${cam.k})`)
const toPlan = (e: { clientX: number; clientY: number }): Vec => {
  const r = svg.value!.getBoundingClientRect()
  return { x: cam.x + (e.clientX - r.left - size.w / 2) / cam.k, y: cam.y + (e.clientY - r.top - size.h / 2) / cam.k }
}
function fitView() {
  const pts = [...floor.value.walls.flatMap(w => [w.a, w.b]), ...floor.value.furniture]
  const im = floor.value.image
  if (im) pts.push({ x: im.x, y: im.y }, { x: im.x + im.w * im.cmPerPx, y: im.y + im.h * im.cmPerPx })
  if (!pts.length) { Object.assign(cam, { x: 300, y: 200, k: Math.min(size.w, size.h) / 800 }); return }
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y)
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys)
  cam.k = Math.min(4, Math.max(0.05, Math.min((size.w - 60) / (x1 - x0 + 40), (size.h - 110) / (y1 - y0 + 40))))
  cam.x = (x0 + x1) / 2; cam.y = (y0 + y1) / 2 + 12 / cam.k
}
let watcher: ResizeObserver
onMounted(() => {
  let first = true
  watcher = new ResizeObserver(() => {
    const r = svg.value!.getBoundingClientRect()
    if (!r.width) return
    size.w = r.width; size.h = r.height
    if (first) { first = false; fitView() }
  })
  watcher.observe(svg.value!)
  window.addEventListener('keydown', onKey)
})
onBeforeUnmount(() => { watcher.disconnect(); window.removeEventListener('keydown', onKey) })
watch(() => floor.value.id, () => { stopDraft(); fitView() })
watch(() => [ui.tool, ui.fresh], () => stopDraft())
/** On a phone the sheet covers the lower part. What was chosen goes to the part that stays free. */
watch(() => [ui.sel?.id, ui.sheet], async () => {
  if (!ui.phone || !ui.sheet || !ui.sel) return
  await nextTick()
  const s = selected.value, f = floor.value
  if (!s) return
  const spot = s.type === 'route' ? s.item.points[0] : s.type === 'point' ? s.item.at : null
  const w = s.type === 'wall' ? s.item : s.type === 'opening' ? f.walls.find(x => x.id === s.item.wall) : null
  const face = s.type === 'room' ? faces.value.find(x => x.room?.id === s.item.id) : null
  const p: Vec | null = spot ? resolveSpot(f, spot) : w ? { x: (w.a.x + w.b.x) / 2, y: (w.a.y + w.b.y) / 2 } : face ? face.label : s.type === 'furniture' ? s.item : null
  if (!p) return
  const box = face ? face.poly : w ? [w.a, w.b] : [p]
  const wide = Math.max(...box.map(q => q.x)) - Math.min(...box.map(q => q.x)), high = Math.max(...box.map(q => q.y)) - Math.min(...box.map(q => q.y))
  const free = size.h * 0.36
  cam.k = Math.min(cam.k, (size.w - 40) / Math.max(wide, 1), (free - 20) / Math.max(high, 1))
  cam.x = p.x; cam.y = p.y + (size.h / 2 - free / 2) / cam.k
})

// --- Drawing state ---
const cursor = ref<Vec | null>(null)
const start = ref<Vec | null>(null)
const measure = ref<[Vec, Vec] | null>(null)
const typed = ref('')
const dim = ref<{ face: number; edge: number; start: boolean } | null>(null)
const free = ref(false)
const grid = computed(() => (free.value ? 1 : cam.k > 1.6 ? 1 : 5))
const reach = computed(() => (free.value ? 0.01 : 12 / cam.k))
const snap = computed<Snap | null>(() => {
  if (!cursor.value) return null
  if (ui.tool === 'wall') return snapPoint(floor.value, cursor.value, reach.value, grid.value, start.value)
  if (ui.tool === 'room') return snapRoomCorner(floor.value, cursor.value, reach.value, grid.value)
  if (ui.tool === 'measure') { const s = snapRoomCorner(floor.value, cursor.value, reach.value, 1); return { ...s, guides: [] } }
  if (ui.tool === 'scale') return { p: cursor.value, kind: 'free', guides: [] }
  return null
})
function stopDraft() { start.value = null; typed.value = ''; measure.value = null; dim.value = null }

const ghostOpening = computed<Opening | null>(() => {
  if (ui.tool !== 'opening' || !cursor.value) return null
  const hit = wallFrom(cursor.value, 30 / cam.k)
  if (!hit) return null
  const [w, h, sill] = { door: [80, 210, 0], window: [120, 120, 100], gap: [90, 210, 0] }[ui.opening]
  const span = spanAt(faceSpans(floor.value, hit.wall, hit.side), hit.s)
  if (!span || span.to - span.from < 30) return null
  const width = Math.min(w, span.to - span.from - 2)
  return { id: '', wall: hit.wall.id, kind: ui.opening, s: snapAlong(hit.s, span.from, span.to, grid.value, width), w: width, h, sill, hinge: 'a', swing: hit.side, sliding: ui.opening === 'window' }
})
const ghostFurniture = computed<Furniture | null>(() => {
  if (ui.tool !== 'furniture' || !cursor.value) return null
  const k = furnitureKind(ui.furnitureKind)
  const at = snapFurniture(faces.value, { w: k.w, d: k.d, rot: 0 }, cursor.value, free.value ? 0 : 25, grid.value)
  return { id: '', kind: k.kind, name: name(k), x: at.x, y: at.y, rot: at.rot, z: k.z ?? 0, w: k.w, d: k.d, h: k.h, color: k.color, photos: [], note: '' }
})
/** The spot that a new point or a route gets under the pointer. */
function spotAt(p: Vec): Spot | null {
  if (ui.tool === 'route') {
    const near = floor.value.points.map(q => ({ at: q.at, r: resolveSpot(floor.value, q.at) })).filter(q => q.r && dist(q.r, p) < 14 / cam.k)
      .sort((a, b) => Math.abs(a.r!.z - ui.z) - Math.abs(b.r!.z - ui.z))[0]
    if (near) return { ...near.at }
  }
  if (ui.on !== 'wall') return { x: Math.round(p.x), y: Math.round(p.y), z: ui.on === 'floor' ? (ui.tool === 'route' ? -5 : 0) : floor.value.height + (ui.tool === 'route' ? 5 : 0) }
  const hit = wallFrom(p, 30 / cam.k)
  if (!hit) return null
  const span = spanAt(faceSpans(floor.value, hit.wall, hit.side), hit.s)
  const s = span && !free.value ? snapAlong(hit.s, span.from, span.to, grid.value) : hit.s
  return { wall: hit.wall.id, s, z: ui.z, side: hit.side, depth: ui.depth }
}
const ghostSpot = computed(() => {
  if ((ui.tool !== 'point' && ui.tool !== 'route') || !cursor.value) return null
  const s = spotAt(cursor.value)
  return s && resolveSpot(floor.value, s)
})
const lastSpot = computed(() => {
  const p = floor.value.routes.find(r => r.id === ui.routeId)?.points.at(-1)
  return p ? resolveSpot(floor.value, p) : null
})

function click(p: Vec) {
  const f = floor.value
  cursor.value = p
  if (ui.tool === 'wall') {
    const s = snap.value!
    if (!start.value) { start.value = s.p; return }
    finishWall(s.p, s.kind === 'end' || (s.kind === 'line' && f.walls.some(w => dist(w.a, s.p) < 1 || dist(w.b, s.p) < 1)))
  } else if (ui.tool === 'room') {
    if (!start.value) start.value = snap.value!.p
    else finishRoom(snap.value!.p)
  } else if (ui.tool === 'measure' || ui.tool === 'scale') {
    if (!start.value || measure.value) { start.value = snap.value!.p; measure.value = null } else measure.value = [start.value, snap.value!.p]
  } else if (ui.tool === 'opening' && ghostOpening.value) {
    const o = { ...ghostOpening.value, id: uid() }
    edit(() => f.openings.push(o)); setTool('select'); select('opening', o.id)
  } else if (ui.tool === 'furniture' && ghostFurniture.value) {
    const o = { ...ghostFurniture.value, id: uid() }
    edit(() => f.furniture.push(o)); setTool('select'); select('furniture', o.id)
  } else if (ui.tool === 'point') {
    const at = spotAt(p), k = pointStyle(ui.pointKind)
    if (!at) { say(tr('Toque perto de uma parede.', 'Tap near a wall.')); return }
    const o = { id: uid(), kind: k.kind, name: '', layer: k.layer, at, w: k.w, h: k.h, circuit: k.layer === 'conduit' ? ui.circuit : null, source: { how: ui.how, note: '' }, photos: [] }
    edit(() => f.points.push(o))
  } else if (ui.tool === 'route') {
    const at = spotAt(p)
    if (!at) { say(tr('Toque perto de uma parede, ou escolha piso ou teto.', 'Tap near a wall, or choose floor or ceiling.')); return }
    addToRoute(at)
  }
}
function addToRoute(at: Spot) {
  const f = floor.value
  edit(() => {
    let r = f.routes.find(x => x.id === ui.routeId)
    if (!r) {
      const id = uid(), l = layerOf(ui.routeKind)
      f.routes.push({ id, kind: ui.routeKind, name: '', diameter: l.diameter, circuit: ui.routeKind === 'conduit' ? ui.circuit : null, points: [], source: { how: ui.how, note: '' }, photos: [] })
      ui.routeId = id
      r = f.routes[f.routes.length - 1]
    }
    r.points.push(...routeStep(f, r.points.at(-1) ?? null, at).map(p => ({ ...p })))
    joinCircuit(f, r)
  })
}
function finishWall(end: Vec, closes: boolean) {
  if (dist(start.value!, end) < 2) { start.value = null; return }
  const from = start.value!
  edit(() => addWall(floor.value, from, end, ui.thickness))
  start.value = closes ? null : end
  typed.value = ''
}
function finishRoom(q: Vec) {
  const p = start.value!
  const n = floor.value.rooms.length + 1
  if (edit(() => addRoomRect(floor.value, p, q, ui.thickness, tr(`Cômodo ${n}`, `Room ${n}`)))) {
    const r = floor.value.rooms[floor.value.rooms.length - 1]
    setTool('select'); select('room', r.id)
  } else say(tr('O cômodo precisa ter pelo menos 20 cm de cada lado.', 'Each side of a room needs at least 20 cm.'))
  start.value = null; typed.value = ''
}
/** Uses the exact length or size that the user wrote. */
function useTyped() {
  if (ui.tool === 'room') {
    const s = parseSize(typed.value)
    if (!s) { say(tr('Escreva a largura e o comprimento, por exemplo 350 x 400.', 'Write width and length, for example 350 x 400.')); return }
    const p = start.value ?? (floor.value.walls.length ? null : { x: 0, y: 0 })
    if (!p) { say(tr('Toque no desenho, no canto onde o cômodo novo começa. Depois toque em Criar.', 'Tap the drawing at the corner where the new room starts. Then tap Create.')); return }
    const c = cursor.value
    start.value = p
    // A finger shows no direction. Then the room goes to a side that is still free.
    const ways = [[1, 1], [1, -1], [-1, 1], [-1, -1]], aimed = c && dist(c, p) > 5
    const [kx, ky] = aimed ? [c.x < p.x ? -1 : 1, c.y < p.y ? -1 : 1] : ways.find(([i, j]) => [0.1, 0.5, 0.9].every(a => [0.1, 0.5, 0.9].every(b => !roomAt(faces.value, { x: p.x + i * s[0] * a, y: p.y + j * s[1] * b })))) ?? ways[0]
    finishRoom({ x: p.x + kx * s[0], y: p.y + ky * s[1] })
    fitView()
  } else if (ui.tool === 'wall') {
    const l = parseLength(typed.value)
    if (!start.value || !snap.value || dist(start.value, snap.value.p) < 1) { say(tr('Toque no início da parede e aponte a direção.', 'Tap where the wall starts and point to its direction.')); return }
    if (!l || l < 2) { say(tr('Escreva um comprimento, por exemplo 350 ou 3,5 m.', 'Write a length, for example 350 or 3.5 m.')); return }
    const from = start.value
    finishWall(add(from, mul(unit(sub(snap.value.p, from)), l)), false)
  } else if (ui.tool === 'scale' && measure.value && floor.value.image) {
    const l = parseLength(typed.value)
    if (!l || l < 5) { say(tr('Escreva a distância real, por exemplo 3,2 m.', 'Write the real distance, for example 3.2 m.')); return }
    const [a, b] = measure.value, factor = l / dist(a, b)
    edit(() => {
      const im = floor.value.image!
      im.x = a.x + (im.x - a.x) * factor; im.y = a.y + (im.y - a.y) * factor; im.cmPerPx *= factor
    })
    setTool('select'); fitView()
    say(tr('Escala ajustada. Agora desenhe por cima.', 'Scale is set. Now draw on top of it.'))
  }
}

// --- Dragging ---
type Drag = { type: 'wall' | 'node' | 'furniture' | 'rotate' | 'opening' | 'point' | 'vertex' | 'image'; id: string; from: Vec; grab: Vec; index: number; records?: number; base: string; still: () => boolean; moved: boolean }
let drag: Drag | null = null
let pan: { x: number; y: number } | null = null
let press: { x: number; y: number; moved: boolean; hit: { type: string; id: string; index: number } | null } | null = null
const fingers = new Map<number, { x: number; y: number }>()
let pinch: { d: number; k: number; at: Vec } | null = null
const busy = ref(false)

const hitOf = (e: PointerEvent) => {
  const el = (e.target as Element).closest?.('[data-hit]')
  if (!el) return null
  const [type, id, index] = el.getAttribute('data-hit')!.split(':')
  return { type, id, index: Number(index ?? 0) }
}
function down(e: PointerEvent) {
  svg.value!.setPointerCapture(e.pointerId)
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (fingers.size === 2) {
    if (drag) cancelPreview()
    drag = null; press = null; pan = null
    const [a, b] = [...fingers.values()]
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: cam.k, at: toPlan({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }) }
    return
  }
  free.value = e.altKey
  const hit = hitOf(e), p = toPlan(e)
  press = { x: e.clientX, y: e.clientY, moved: false, hit }
  if (e.button === 1 || e.button === 2) { pan = { x: e.clientX, y: e.clientY }; press = null; return }
  if (ui.tool === 'room' && !start.value) { cursor.value = p; start.value = snap.value!.p; press.moved = false; roomPress = true; return }
  if (ui.tool !== 'select') { cursor.value = p; return }
  const touch = e.pointerType === 'touch'
  const chosen = hit && ui.sel && hit.id === ui.sel.id
  const can = hit && (['node', 'rotate', 'vertex'].includes(hit.type) || chosen || (!touch && ['furniture', 'opening', 'point'].includes(hit.type)))
  if (can && !['room', 'route', 'dim', 'name'].includes(hit.type)) drag = begin(hit, p)
  else pan = { x: e.clientX, y: e.clientY }
}
let roomPress = false
function begin(hit: { type: string; id: string; index: number }, p: Vec): Drag | null {
  const f = floor.value
  let from: Vec = p
  if (hit.type === 'node') { const w = f.walls.find(x => x.id === hit.id)!; from = { ...(hit.index ? w.b : w.a) } }
  if (hit.type === 'furniture' || hit.type === 'rotate') { const o = f.furniture.find(x => x.id === hit.id); if (!o) return null; from = { x: o.x, y: o.y } }
  if (hit.type === 'image') from = { x: f.image!.x, y: f.image!.y }
  return { type: hit.type as Drag['type'], id: hit.id, index: hit.index, from, grab: p, base: JSON.stringify(f), still: sameCopy(), moved: false }
}
function move(e: PointerEvent) {
  const p = toPlan(e)
  free.value = e.altKey
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (pinch && fingers.size >= 2) {
    const [a, b] = [...fingers.values()]
    const r = svg.value!.getBoundingClientRect()
    cam.k = Math.min(8, Math.max(0.05, (pinch.k * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d))
    cam.x = pinch.at.x - ((a.x + b.x) / 2 - r.left - size.w / 2) / cam.k; cam.y = pinch.at.y - ((a.y + b.y) / 2 - r.top - size.h / 2) / cam.k
    return
  }
  if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > (e.pointerType === 'touch' ? 9 : 4)) press.moved = true
  if (pan) {
    if (press && !press.moved) return
    cam.x -= (e.clientX - pan.x) / cam.k; cam.y -= (e.clientY - pan.y) / cam.k
    pan = { x: e.clientX, y: e.clientY }
    return
  }
  // Another device can change the home while the window has no focus. The floor of the press is old then.
  if (drag && !drag.still()) { drag = null; busy.value = false }
  if (drag && press?.moved) { drag.moved = true; busy.value = true; dragTo(drag, p); return }
  cursor.value = p
}
function dragTo(d: Drag, p: Vec) {
  preview(() => {
    const f = floor.value
    Object.assign(f, JSON.parse(d.base) as Floor)
    const by = sub(p, d.grab)
    if (d.type === 'wall') {
      const w = f.walls.find(x => x.id === d.id)!, n = frameOf(w).n, g = grid.value
      d.records = moveWall(f, w, mul(n, Math.round(dot(by, n) / g) * g))
    } else if (d.type === 'node') d.records = moveNode(f, d.from, snapPoint(f, p, reach.value, grid.value, null, [d.from]).p)
    else if (d.type === 'furniture') {
      const o = f.furniture.find(x => x.id === d.id)!
      const at = snapFurniture(faces.value, o, add(d.from, by), free.value ? -1e6 : 22, grid.value)
      o.x = at.x; o.y = at.y; o.rot = at.rot
    } else if (d.type === 'rotate') {
      const o = f.furniture.find(x => x.id === d.id)!, a = (Math.atan2(p.y - o.y, p.x - o.x) * 180) / Math.PI + 90
      o.rot = ((free.value ? Math.round(a) : Math.round(a / 15) * 15) + 360) % 360
    } else if (d.type === 'opening') {
      const o = f.openings.find(x => x.id === d.id)!, w = f.walls.find(x => x.id === o.wall)!
      const s = o.s + dot(by, frameOf(w).u), span = spanAt(faceSpans(f, w, o.swing), s)
      if (span) o.s = snapAlong(s, span.from, span.to, grid.value, Math.min(o.w, span.to - span.from))
    } else if (d.type === 'image') { f.image!.x = d.from.x + by.x; f.image!.y = d.from.y + by.y }
    else {
      const o = d.type === 'point' ? f.points.find(x => x.id === d.id)! : null
      const r = d.type === 'vertex' ? f.routes.find(x => x.id === d.id)! : null
      const at = o ? o.at : r!.points[d.index]
      let next: Spot = at
      if (inWall(at)) {
        const hit = o ? wallFrom(p, 40 / cam.k) : null
        const w = hit?.wall ?? f.walls.find(x => x.id === at.wall)!
        const side = hit?.side ?? at.side
        const s = toWall(frameOf(w), p).s, span = spanAt(faceSpans(f, w, side), s)
        next = { ...at, wall: w.id, side, s: span ? snapAlong(s, span.from, span.to, grid.value) : s }
      } else next = { ...at, x: Math.round(p.x / grid.value) * grid.value, y: Math.round(p.y / grid.value) * grid.value }
      if (o) o.at = next; else r!.points[d.index] = next
    }
  })
}
function up(e: PointerEvent) {
  fingers.delete(e.pointerId)
  if (pinch) { if (fingers.size < 2) pinch = null; press = null; return }
  busy.value = false
  if (drag?.moved) { commit(); sayMoved(drag.records ?? 0); drag = null; press = null; return }
  const p = toPlan(e), clicked = press && !press.moved, hit = press?.hit ?? null
  if (ui.tool === 'room' && roomPress) {
    roomPress = false
    cursor.value = p
    if (press?.moved) finishRoom(snap.value!.p)
    drag = null; pan = null; press = null
    return
  }
  drag = null; pan = null; press = null
  if (!clicked) return
  if (ui.tool !== 'select') { click(p); return }
  dim.value = null
  if (!hit) { ui.sel = null; ui.sheet = false; return }
  if (hit.type === 'dim') { dim.value = { face: Number(hit.id), edge: hit.index, start: false }; return }
  if (hit.type === 'name') {
    const id = uid(), n = floor.value.rooms.length + 1
    edit(() => floor.value.rooms.push({ id, name: tr(`Cômodo ${n}`, `Room ${n}`), at: { ...faces.value[Number(hit.id)].label }, color: n % 6 }))
    select('room', id)
    return
  }
  if (hit.type === 'node') { select('wall', hit.id); return }
  if (hit.type === 'vertex') { select('route', hit.id); return }
  if (hit.type === 'rotate') return
  select(hit.type as 'wall', hit.id)
}
function wheel(e: WheelEvent) {
  const p = toPlan(e), r = svg.value!.getBoundingClientRect()
  cam.k = Math.min(8, Math.max(0.05, cam.k * Math.exp(-e.deltaY * 0.0014)))
  cam.x = p.x - (e.clientX - r.left - size.w / 2) / cam.k; cam.y = p.y - (e.clientY - r.top - size.h / 2) / cam.k
}
const zoom = (f: number) => { cam.k = Math.min(8, Math.max(0.05, cam.k * f)) }

function onKey(e: KeyboardEvent) {
  if (ui.view !== 'plan' || ui.dialog || (e.target as Element).closest?.('input, select, textarea')) return
  if (e.key === 'Escape') {
    if (drag?.moved) { cancelPreview(); drag = null } else if (start.value || measure.value) stopDraft()
    else if (ui.routeId) finishRoute()
    else if (ui.tool !== 'select') setTool('select')
    else ui.sel = null
  } else if ((e.key === 'Delete' || e.key === 'Backspace') && ui.sel) removeSelected()
  else if (e.key === 'Enter' && ui.routeId) finishRoute()
  else if (ui.sel?.type === 'furniture' && e.key.startsWith('Arrow')) {
    const o = floor.value.furniture.find(x => x.id === ui.sel!.id), n = e.shiftKey ? 10 : 1
    if (o) edit(() => { o.x += e.key === 'ArrowRight' ? n : e.key === 'ArrowLeft' ? -n : 0; o.y += e.key === 'ArrowDown' ? n : e.key === 'ArrowUp' ? -n : 0 })
    e.preventDefault()
  } else if (ui.sel?.type === 'furniture' && e.key.toLowerCase() === 'r' && !e.ctrlKey && !e.metaKey) {
    const o = floor.value.furniture.find(x => x.id === ui.sel!.id)
    if (o) edit(() => { o.rot = (o.rot + 90) % 360 })
  } else if (/^[\d.,]$/.test(e.key) && (((ui.tool === 'wall' || ui.tool === 'room') && start.value) || (ui.tool === 'scale' && measure.value))) {
    const input = document.querySelector<HTMLInputElement>('#typed')
    if (input) { typed.value = e.key; input.focus(); e.preventDefault() }
  }
}

// --- What is on the drawing ---
const pathOf = (pts: Vec[]) => `M${pts.map(p => `${p.x} ${p.y}`).join('L')}Z`
const walls = computed(() => floor.value.walls.map(w => ({ w, d: pathOf(wallOutline(floor.value, w).poly), short: w.height !== null && w.height < 200 })))
const below = computed(() => {
  const i = floorsSorted.value.findIndex(f => f.id === floor.value.id)
  const f = floorsSorted.value[i - 1]
  return f ? f.walls.map(w => pathOf(wallOutline(f, w).poly)).join('') : ''
})
function openingShape(o: Opening) {
  const w = floor.value.walls.find(x => x.id === o.wall)
  if (!w) return null
  const f = frameOf(w), a = o.s - o.w / 2, b = o.s + o.w / 2, h = f.half + 0.6
  const at = (s: number, q: number) => { const p = fromWall(f, s, q); return `${p.x} ${p.y}` }
  const hole = `M${at(a, h)}L${at(b, h)}L${at(b, -h)}L${at(a, -h)}Z`
  let lines = `M${at(a, h)}L${at(a, -h)}M${at(b, h)}L${at(b, -h)}`
  let arc = ''
  if (o.kind === 'window') lines += `M${at(a, h)}L${at(b, h)}M${at(a, -h)}L${at(b, -h)}M${at(a, 1)}L${at(b, 1)}M${at(a, -1)}L${at(b, -1)}`
  else if (o.kind === 'gap') arc = `M${at(a, h)}L${at(b, h)}M${at(a, -h)}L${at(b, -h)}`
  else if (o.sliding) { const m = o.s, q = (o.swing === 'L' ? 1 : -1) * (h + 2); lines += `M${at(a, q)}L${at(m + 4, q)}M${at(m - 4, q * 0.7)}L${at(b, q * 0.7)}` }
  else {
    const s = doorSweep(floor.value, o)!
    lines += `M${s[0].x} ${s[0].y}L${s.at(-1)!.x} ${s.at(-1)!.y}`
    arc = `M${s.slice(1).map(p => `${p.x} ${p.y}`).join('L')}`
  }
  return { hole, lines, arc }
}
const openings = computed(() => floor.value.openings.map(o => ({ o, shape: openingShape(o) })).filter(x => x.shape))
const clashing = computed(() => new Set(clashes.value.flatMap(c => (c.type === 'furniture' ? [c.id, c.other] : [c.id]))))
const dims = computed(() => faces.value.flatMap((f, fi) => {
  if (!ui.dims) return []
  const seen: { u: Vec; l: number }[] = []
  return f.edges.flatMap((e, i) => {
    const l = dist(e.a, e.b), u = unit(sub(e.b, e.a))
    const wanted = ui.sel?.type === 'room' && ui.sel.id === f.room?.id
    if (l * cam.k < (wanted ? 62 : 110) || (!wanted && seen.some(s => Math.abs(s.l - l) < 0.05 && Math.abs(Math.abs(dot(s.u, u)) - 1) < 0.001))) return []
    seen.push({ u, l })
    const off = mul({ x: -u.y, y: u.x }, 13 / cam.k)
    return [{ key: `${fi}:${i}`, a: add(e.a, off), b: add(e.b, off), l }]
  })
}))
/** Moves a room name down when a lamp or drain sits in its place. */
const nameShift = (at: Vec) => (points.value.some(x => Math.abs(x.at.x - at.x) * cam.k < 45 && Math.abs(x.at.y - at.y) * cam.k < 26) ? 32 / cam.k : 0)
const dimEdge = computed(() => {
  const d = dim.value, f = d && faces.value[d.face], e = d && f?.edges[d.edge]
  return d && f && e ? { f, e, l: dist(e.a, e.b) } : null
})
function changeDim(v: number) {
  const d = dimEdge.value
  if (!d || !dim.value) return
  let ok: number | null = null
  edit(() => { ok = setEdgeLength(floor.value, d.f.edges, dim.value!.edge, v, dim.value!.start) })
  if (ok !== null) sayMoved(ok)
  else say(tr('Não consigo mudar esta medida. Mova a parede.', 'This measure cannot change. Move the wall.'))
}
const routes = computed(() => floor.value.routes.filter(r => ui.layers[r.kind]).map(r => {
  const pts = r.points.map(p => resolveSpot(floor.value, p)).filter(p => p !== null)
  let mid: Vec | null = pts[0] ?? null, best = 0
  const rises: Vec[] = []
  for (let i = 1; i < pts.length; i++) {
    const l = dist(pts[i - 1], pts[i])
    if (l > best) { best = l; mid = { x: (pts[i - 1].x + pts[i].x) / 2, y: (pts[i - 1].y + pts[i].y) / 2 } }
    if (l < 1 && Math.abs(pts[i].z - pts[i - 1].z) > 10) rises.push(pts[i])
  }
  return { r, pts, mid, rises, d: pts.length ? `M${pts.map(p => `${p.x} ${p.y}`).join('L')}` : '', style: layerOf(r.kind) }
}))
const points = computed(() => floor.value.points.filter(p => ui.layers[p.layer]).map(p => {
  const at = resolveSpot(floor.value, p.at)
  if (!at) return null
  let n: Vec = { x: 0, y: 0 }, rot = 0
  if (inWall(p.at)) {
    const wallId = (p.at as InWall).wall
    const w = floor.value.walls.find(x => x.id === wallId)!
    const f = frameOf(w), k = p.at.side === 'L' ? 1 : -1
    n = mul(f.n, k); const face = fromWall(f, p.at.s, k * f.half)
    rot = (Math.atan2(n.y, n.x) * 180) / Math.PI + 90
    return { p, at: face, n, rot }
  }
  return { p, at: at as Vec, n, rot }
}).filter(p => p !== null))
const faint = (c: string | null) => ui.circuit !== null && c !== ui.circuit
const u = computed(() => 1 / cam.k)
const roomName = (i: number) => faces.value[i].room?.name
const hint = computed(() => {
  if (ui.tool === 'room') return start.value ? tr('Toque no canto oposto, ou escreva a medida de dentro em cm: 350 x 400', 'Tap the opposite corner, or write the inside size in cm: 350 x 400') : floor.value.walls.length ? tr('Toque no canto onde o cômodo novo começa. Pode ser o canto de outro cômodo', 'Tap the corner where the new room starts. It can be the corner of another room') : tr('Escreva a medida de dentro em cm: 350 x 400. Ou toque em um canto', 'Write the inside size in cm: 350 x 400. Or tap a corner')
  if (ui.tool === 'wall') return start.value ? tr('Aponte a direção e toque, ou escreva o comprimento', 'Point and tap, or write the length') : tr('Toque onde a parede começa', 'Tap where the wall starts')
  if (ui.tool === 'opening') return tr('Toque na parede, do lado para onde a porta abre', 'Tap the wall, on the side where the door opens')
  if (ui.tool === 'furniture') return tr('Toque para colocar. Perto da parede, o móvel encosta sozinho', 'Tap to place it. Near a wall it lines up by itself')
  if (ui.tool === 'measure') return measure.value ? tr('Toque para medir de novo', 'Tap to measure again') : tr('Toque nos dois pontos', 'Tap the two points')
  if (ui.tool === 'scale') return measure.value ? tr('Escreva a distância real entre os pontos', 'Write the real distance between the points') : tr('Toque em dois pontos da imagem com distância conhecida', 'Tap two points of the picture with a known distance')
  if (ui.tool === 'point') return tr('Toque na parede, do lado do cômodo', 'Tap the wall, on the side of the room')
  if (ui.tool === 'route') return ui.routeId ? tr('Continue tocando. O trajeto dobra sozinho nos cantos', 'Keep tapping. The route turns at the corners by itself') : tr('Toque onde o trajeto começa. Ele gruda nas tomadas e registros', 'Tap where the route starts. It sticks to sockets and valves')
  return ''
})
</script>

<template>
  <div class="plan">
    <svg ref="svg" tabindex="0" role="application" :aria-label="tr('Planta baixa', 'Floor plan')" :class="[ui.tool, { busy }]" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @pointerleave="cursor = null" @wheel.prevent="wheel" @contextmenu.prevent>
      <defs>
        <pattern id="g1" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="#d8e5df" :stroke-width="u" /></pattern>
        <pattern id="g2" width="100" height="100" patternUnits="userSpaceOnUse"><path d="M100 0H0V100" fill="none" stroke="#c3d5cc" :stroke-width="u" /></pattern>
        <pattern id="hatch" width="9" height="9" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0V9" stroke="#a93a22" stroke-width="2.5" /></pattern>
      </defs>
      <g :transform="view">
        <rect :x="cam.x - size.w * u / 2" :y="cam.y - size.h * u / 2" :width="size.w * u" :height="size.h * u" fill="var(--film)" />
        <template v-if="floor.image?.visible && photoUrl(floor.image.photo)">
          <image :href="photoUrl(floor.image.photo)" :x="floor.image.x" :y="floor.image.y" :width="floor.image.w * floor.image.cmPerPx" :height="floor.image.h * floor.image.cmPerPx" :opacity="floor.image.opacity" preserveAspectRatio="none" :data-hit="ui.sel?.type === 'image' ? 'image:image' : undefined" />
        </template>
        <g pointer-events="none">
          <rect v-if="cam.k > 0.7" :x="cam.x - size.w * u / 2" :y="cam.y - size.h * u / 2" :width="size.w * u" :height="size.h * u" fill="url(#g1)" />
          <rect :x="cam.x - size.w * u / 2" :y="cam.y - size.h * u / 2" :width="size.w * u" :height="size.h * u" fill="url(#g2)" />
          <path :d="below" fill="none" stroke="#9fb5ab" :stroke-width="u" :stroke-dasharray="`${4 * u} ${4 * u}`" />
        </g>

        <path v-for="(f, i) in faces" :key="'f' + i" :d="pathOf(f.poly) + f.holes.map(pathOf).join('')" fill-rule="evenodd" :fill="ROOM_FILLS[(f.room?.color ?? 0) % 6]" :fill-opacity="floor.image?.visible ? 0.25 : 1" :data-hit="f.room ? `room:${f.room.id}` : undefined"
          :stroke="f.room && ui.sel?.id === f.room.id ? 'var(--green)' : 'none'" :stroke-width="6 * u" />

        <g v-if="ui.furniture">
          <g v-for="o in floor.furniture" :key="o.id" :transform="`translate(${o.x} ${o.y}) rotate(${o.rot})`" :data-hit="`furniture:${o.id}`" class="furn" :class="{ high: o.z > 100 }">
            <path :d="planSymbol(o.kind, o.w, o.d).body" :fill="FILLS[o.color % FILLS.length]" :fill-opacity="o.z > 100 ? 0.45 : 0.95" stroke="#4b4334" :stroke-width="1.4 * u" :stroke-dasharray="o.z > 100 ? `${5 * u} ${3 * u}` : undefined" />
            <path :d="planSymbol(o.kind, o.w, o.d).soft" fill="none" stroke="#7b705a" :stroke-width="0.9 * u" />
            <path v-if="clashing.has(o.id)" :d="planSymbol(o.kind, o.w, o.d).body" fill="url(#hatch)" stroke="var(--brick)" :stroke-width="2 * u" />
          </g>
        </g>

        <path v-for="x in walls" :key="'s' + x.w.id" :d="x.d" fill="none" stroke="var(--ink)" :stroke-width="2.6 * u" stroke-linejoin="round" pointer-events="none" />
        <path v-for="x in walls" :key="'w' + x.w.id" :d="x.d" :fill="ui.sel?.id === x.w.id ? 'var(--green)' : x.short ? '#a9bdb5' : '#5c736c'" :fill-opacity="floor.image?.visible ? 0.75 : 1" :data-hit="`wall:${x.w.id}`" class="wall" stroke="transparent" :stroke-width="10 * u" />

        <g v-for="x in openings" :key="x.o.id" :data-hit="`opening:${x.o.id}`" class="opening">
          <path :d="x.shape!.hole" :fill="ui.sel?.id === x.o.id ? 'var(--green2)' : '#fff'" stroke="transparent" :stroke-width="10 * u" />
          <path :d="x.shape!.lines" fill="none" :stroke="ui.sel?.id === x.o.id ? 'var(--green)' : 'var(--ink)'" :stroke-width="1.8 * u" />
          <path :d="x.shape!.arc" fill="none" stroke="#5c736c" :stroke-width="u" :stroke-dasharray="`${4 * u} ${3 * u}`" />
        </g>

        <g v-for="x in routes" :key="x.r.id" :opacity="faint(x.r.circuit) ? 0.18 : 1">
          <path :d="x.d" fill="none" stroke="#fff" stroke-opacity=".75" :stroke-width="Math.max(x.r.diameter * 0.7, 3 * u) + 3 * u" stroke-linejoin="round" pointer-events="none" />
          <path v-if="ui.sel?.id === x.r.id || ui.routeId === x.r.id" :d="x.d" fill="none" stroke="var(--tape)" :stroke-width="Math.max(x.r.diameter * 0.7, 3 * u) + 7 * u" stroke-linejoin="round" />
          <path :d="x.d" fill="none" :stroke="x.style.color" :stroke-width="Math.max(x.r.diameter * 0.6, 2.4 * u)" :stroke-dasharray="x.style.dash.split(' ').filter(Boolean).map(n => Number(n) * u).join(' ')" stroke-linejoin="round" :stroke-opacity="x.r.source.how === 'guess' ? 0.6 : 1" />
          <circle v-for="(p, i) in x.rises" :key="i" :cx="p.x" :cy="p.y" :r="4.5 * u" fill="#fff" :stroke="x.style.color" :stroke-width="2 * u" />
          <path :d="x.d" fill="none" stroke="transparent" :stroke-width="14 * u" :data-hit="`route:${x.r.id}`" class="pick" />
          <g v-if="x.mid && cam.k > 0.45" :transform="`translate(${x.mid.x} ${x.mid.y}) scale(${u * 0.85})`" :data-hit="`route:${x.r.id}`" class="pick"><Sign :layer="x.r.kind" /></g>
        </g>
        <g v-for="x in points" :key="x.p.id" :opacity="faint(x.p.circuit) ? 0.18 : 1" :transform="`translate(${x.at.x + x.n.x * 11 * u} ${x.at.y + x.n.y * 11 * u}) scale(${u * (cam.k < 0.5 ? 0.6 : 0.85)})`" :data-hit="`point:${x.p.id}`" class="pick">
          <circle r="15" fill="transparent" /><g :transform="`rotate(${x.p.kind === 'socket' || x.p.kind === 'switch' ? x.rot : 0})`"><Sign :layer="x.p.layer" :point="x.p.kind" :on="ui.sel?.id === x.p.id" /></g>
        </g>

        <Tape v-for="d in dims" :key="d.key" :a="d.a" :b="d.b" :k="cam.k" :text="cm(d.l)" thin :data-hit="ui.tool === 'select' ? `dim:${d.key}` : undefined" class="dim" />

        <g v-for="(f, i) in faces" :key="'n' + i" :transform="`translate(${f.label.x} ${f.label.y + nameShift(f.label)}) scale(${u})`" :data-hit="f.room ? `room:${f.room.id}` : `name:${i}`" class="name">
          <template v-if="Math.sqrt(f.area) * cam.k > 60">
            <text text-anchor="middle" y="-3" class="halo" font-size="16" font-weight="600">{{ roomName(i) || tr('+ dar nome', '+ add name') }}</text>
            <text text-anchor="middle" y="15" class="halo" font-size="14">{{ areaText(f.area) }}</text>
          </template>
        </g>

        <template v-for="w in floor.walls" :key="'h' + w.id">
          <g v-if="ui.sel?.id === w.id">
            <circle v-for="(p, i) in [w.a, w.b]" :key="i" :cx="p.x" :cy="p.y" :r="8 * u" fill="var(--tape)" stroke="var(--ink)" :stroke-width="1.5 * u" :data-hit="`node:${w.id}:${i}`" class="grab" />
          </g>
        </template>
        <template v-for="o in floor.furniture" :key="'r' + o.id">
          <g v-if="ui.sel?.id === o.id" :transform="`translate(${o.x} ${o.y}) rotate(${o.rot})`">
            <rect :x="-o.w / 2" :y="-o.d / 2" :width="o.w" :height="o.d" fill="none" stroke="var(--green)" :stroke-width="2.5 * u" pointer-events="none" />
            <path :d="`M0 ${-o.d / 2}V${-o.d / 2 - 24 * u}`" stroke="var(--green)" :stroke-width="1.5 * u" />
            <circle :cy="-o.d / 2 - 26 * u" :r="8 * u" fill="var(--tape)" stroke="var(--ink)" :stroke-width="1.5 * u" :data-hit="`rotate:${o.id}`" class="grab" />
          </g>
        </template>
        <template v-for="x in routes" :key="'v' + x.r.id">
          <template v-if="ui.sel?.id === x.r.id"><circle v-for="(p, i) in x.pts" :key="i" :cx="p.x" :cy="p.y" :r="6 * u" fill="var(--tape)" stroke="var(--ink)" :stroke-width="1.5 * u" :data-hit="`vertex:${x.r.id}:${i}`" class="grab" /></template>
        </template>

        <g pointer-events="none">
          <path v-for="(q, i) in snap?.guides ?? []" :key="i" :d="`M${q[0].x} ${q[0].y}L${q[1].x} ${q[1].y}`" stroke="var(--brick)" :stroke-width="u" :stroke-dasharray="`${5 * u} ${4 * u}`" />
          <template v-if="start && snap && ui.tool === 'wall'">
            <path :d="`M${start.x} ${start.y}L${snap.p.x} ${snap.p.y}`" stroke="var(--green)" stroke-opacity=".5" :stroke-width="ui.thickness" />
            <Tape v-if="dist(start, snap.p) > 1" :a="start" :b="snap.p" :k="cam.k" :text="cm(dist(start, snap.p))" />
          </template>
          <template v-if="start && snap && ui.tool === 'room'">
            <rect :x="Math.min(start.x, snap.p.x) - ui.thickness / 2" :y="Math.min(start.y, snap.p.y) - ui.thickness / 2" :width="Math.abs(start.x - snap.p.x) + ui.thickness" :height="Math.abs(start.y - snap.p.y) + ui.thickness" fill="#fff" fill-opacity=".6" stroke="var(--green)" stroke-opacity=".6" :stroke-width="ui.thickness" />
            <template v-if="Math.abs(start.x - snap.p.x) > 5 && Math.abs(start.y - snap.p.y) > 5">
              <Tape :a="{ x: start.x, y: snap.p.y }" :b="snap.p" :k="cam.k" :text="cm(Math.abs(start.x - snap.p.x))" /><Tape :a="{ x: snap.p.x, y: start.y }" :b="snap.p" :k="cam.k" :text="cm(Math.abs(start.y - snap.p.y))" />
            </template>
          </template>
          <Tape v-if="(ui.tool === 'measure' || ui.tool === 'scale') && start && (measure || snap)" :a="start" :b="measure ? measure[1] : snap!.p" :k="cam.k" :text="ui.tool === 'scale' ? '?' : cm(dist(start, measure ? measure[1] : snap!.p))" />
          <template v-if="ghostOpening"><path :d="openingShape(ghostOpening)!.hole" fill="var(--tape)" /><path :d="openingShape(ghostOpening)!.lines + openingShape(ghostOpening)!.arc" fill="none" stroke="var(--ink)" :stroke-width="2 * u" /></template>
          <g v-if="ghostFurniture" :transform="`translate(${ghostFurniture.x} ${ghostFurniture.y}) rotate(${ghostFurniture.rot})`" opacity=".8">
            <path :d="planSymbol(ghostFurniture.kind, ghostFurniture.w, ghostFurniture.d).body" fill="var(--tape)" stroke="var(--ink)" :stroke-width="1.5 * u" /><path :d="planSymbol(ghostFurniture.kind, ghostFurniture.w, ghostFurniture.d).soft" fill="none" stroke="var(--ink)" :stroke-width="u" />
          </g>
          <template v-if="ghostSpot">
            <path v-if="lastSpot && ui.tool === 'route'" :d="`M${lastSpot.x} ${lastSpot.y}L${ghostSpot.x} ${ghostSpot.y}`" :stroke="layerOf(ui.routeKind).color" :stroke-width="2 * u" :stroke-dasharray="`${3 * u} ${4 * u}`" />
            <circle :cx="ghostSpot.x" :cy="ghostSpot.y" :r="7 * u" fill="var(--tape)" stroke="var(--ink)" :stroke-width="1.5 * u" />
          </template>
          <circle v-if="snap && !ghostSpot" :cx="snap.p.x" :cy="snap.p.y" :r="(snap.kind === 'end' ? 7 : 4) * u" :fill="snap.kind === 'end' ? 'var(--tape)' : 'var(--green)'" stroke="#fff" :stroke-width="1.5 * u" />
        </g>
      </g>
    </svg>

    <div v-if="dimEdge" class="pop">
      <NumField :key="`${dim!.face}:${dim!.edge}`" focus :label="tr('Medida de dentro', 'Inside measure')" :value="dimEdge.l" :min="1" @enter="dim = null" @change="changeDim" />
      <label class="check"><input v-model="dim!.start" type="checkbox" /><span>{{ tr('Se a parede errada se mover, desfaça e marque aqui', 'If the wrong wall moves, undo and tick this') }}</span></label>
      <button @click="dim = null">{{ tr('Pronto', 'Done') }}</button>
    </div>
    <Teleport defer to="#tool-options" :disabled="ui.phone || !!ui.sel"><ToolOptions v-model:typed="typed" :class="{ aside: !ui.phone && !ui.sel }" :hint="hint" :started="!!start" :measured="!!measure" @use="useTyped" @stop="stopDraft" /></Teleport>
    <div class="zoom">
      <button :aria-label="tr('Aproximar', 'Zoom in')" @click="zoom(1.3)"><Icon name="plus" /></button>
      <button :aria-label="tr('Afastar', 'Zoom out')" @click="zoom(1 / 1.3)"><Icon name="minus" /></button>
      <button :aria-label="tr('Ver tudo', 'Show all')" @click="fitView"><Icon name="fit" /></button>
    </div>
  </div>
</template>

<style scoped>
.plan { position: relative; height: 100%; overflow: hidden; }
svg { width: 100%; height: 100%; display: block; touch-action: none; user-select: none; -webkit-user-select: none; }
.zoom svg { width: 20px; height: 20px; }
svg:not(.select) .furn, svg:not(.select) .opening, svg:not(.select) .wall, svg:not(.select) .pick { cursor: crosshair; }
svg.room, svg.wall, svg.point, svg.route, svg.measure, svg.scale, svg.opening, svg.furniture { cursor: crosshair; }
svg.select .furn, svg.select .opening, svg.select .wall, svg.select .pick, svg.select .name { cursor: pointer; }
.grab { cursor: grab; } svg.busy, svg.busy * { cursor: grabbing !important; }
.dim { cursor: text; }
.halo { font-family: var(--num); fill: var(--ink); paint-order: stroke; stroke: #fff; stroke-width: 4px; stroke-linejoin: round; }
.zoom { position: absolute; right: 12px; bottom: 12px; display: flex; flex-direction: column; gap: 6px; }
.zoom button { padding: 0; width: 38px; height: 38px; min-height: 38px; display: grid; place-items: center; }
.pop { position: absolute; top: 12px; left: 50%; transform: translateX(-50%); background: var(--paper); border: 1px solid var(--ink); border-radius: 6px; padding: 12px; display: flex; gap: 12px; align-items: end; flex-wrap: wrap; width: min(480px, calc(100% - 24px)); }
.pop > :first-child { width: 150px; }
</style>
