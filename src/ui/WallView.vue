<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import type { InWall, Side, Spot, Vec, Wall } from '../core/types'
import { inWall, uid } from '../core/types'
import { layerOf, pointStyle } from '../core/catalog'
import { MARGIN, checkDrill, wallElements, type WallElement } from '../core/drill'
import { joinCircuit, routeStep } from '../core/edit'
import { footprint } from '../core/fit'
import { snapAlong } from '../core/snap'
import { cornerSpans, faceSpans, frameOf, fromWall, openingsOf, resolveSpot, sToView, spanAt, toWall, viewToS, wallHeight, wallOutline } from '../core/walls'
import { roomAt } from '../core/rooms'
import { cancelPreview, cm, commit, edit, faces, finishRoute, floor, home, preview, removeSelected, select, setTool, tr, ui, wallFrom, wallTitle } from './app'
import DrillPanel from './DrillPanel.vue'
import Icon from './Icon.vue'
import NumField from './NumField.vue'
import Sign from './Sign.vue'
import Tape from './Tape.vue'
import ToolOptions from './ToolOptions.vue'

const wall = computed(() => floor.value.walls.find(w => w.id === ui.wallId) ?? null)
const side = computed(() => ui.side)
const top = computed(() => (wall.value ? wallHeight(floor.value, wall.value) : 260))
const X = (s: number) => sToView(side.value, s)
const spans = computed(() => (wall.value ? faceSpans(floor.value, wall.value, side.value) : []))
/** The same stretches up to the real corners, for all measures. */
const corners = computed(() => (wall.value ? cornerSpans(floor.value, wall.value, side.value) : []))
const views = computed(() => spans.value.map(s => [X(s.from), X(s.to)].sort((a, b) => a - b) as [number, number]))
const face = computed(() => { if (!wall.value) return [0, 100]; const o = wallOutline(floor.value, wall.value)[side.value]; return [X(o[0]), X(o[1])].sort((a, b) => a - b) })
const elements = computed(() => (wall.value ? wallElements(home.value, floor.value, wall.value) : []))
/** While drilling every layer is on the drawing, so that a hidden layer cannot hide a pipe. */
const shown = computed(() => elements.value.filter(e => ui.tool === 'drill' || ui.layers[e.layer]))
const report = computed(() => (wall.value && ui.drill ? checkDrill(home.value, floor.value, wall.value, { side: side.value, s: ui.drill.s, z: ui.drill.z, depth: ui.drillDepth, bitMm: ui.bitMm }) : null))
const holes = computed(() => (wall.value ? openingsOf(floor.value, wall.value).map(o => ({ o, x: X(o.s) - o.w / 2 })) : []))
/** Furniture that stands at this side of the wall. */
const near = computed(() => {
  const w = wall.value
  if (!w || !ui.furniture) return []
  const f = frameOf(w), k = side.value === 'L' ? 1 : -1
  return floor.value.furniture.flatMap(x => {
    const c = footprint(x).map(p => toWall(f, p)), gap = Math.min(...c.map(p => p.q * k)) - f.half
    if (gap < -5 || gap > 12) return []
    const xs = c.map(p => X(p.s)), a = Math.max(Math.min(...xs), face.value[0]), b = Math.min(Math.max(...xs), face.value[1])
    return b - a > 5 ? [{ x: a, w: b - a, z: x.z, h: x.h, name: x.name }] : []
  })
})

// --- Camera ---
const svg = ref<SVGSVGElement>(), size = reactive({ w: 800, h: 500 }), cam = reactive({ x: 200, z: 130, k: 1 })
const u = computed(() => 1 / cam.k)
/** Names of the rooms that this side looks into, one for each stretch. */
const names = computed(() => {
  const w = wall.value
  if (!w) return []
  const f = frameOf(w), k = (side.value === 'L' ? 1 : -1) * (f.half + 3)
  return spans.value.map(s => { const m = (s.from + s.to) / 2, r = roomAt(faces.value, { x: w.a.x + f.u.x * m + f.n.x * k, y: w.a.y + f.u.y * m + f.n.y * k }); return r ? r.room?.name ?? '' : tr('Lado de fora', 'Outside') })
})
/** Shows the stretch around `near`, or the whole wall. */
const fit = (near?: number) => {
  const span = near === undefined ? null : spanAt(spans.value, near)
  const [a, b] = span ? [X(span.from), X(span.to)].sort((p, q) => p - q) : face.value
  cam.k = Math.max(0.1, Math.min((size.w - 90) / (b - a), (size.h - (ui.phone ? 66 : 100)) / (top.value + 14)))
  cam.x = (a + b) / 2 - 14 / cam.k; cam.z = top.value / 2 - 10 / cam.k
}
let start: number | undefined
let watcher: ResizeObserver | null = null
watch(svg, el => {
  watcher?.disconnect()
  if (!el) return
  watcher = new ResizeObserver(() => { const r = el.getBoundingClientRect(); if (r.width) { const first = size.w !== r.width; size.w = r.width; size.h = r.height; if (first || Math.abs(size.h - r.height) > 80) fit(ui.drill?.s ?? start) } })
  watcher.observe(el)
})
watch(() => [ui.wallId, ui.side], ([id], [old]) => { if (id !== old && ui.drill) start = ui.drill.s; fit(start) })
onMounted(() => { window.addEventListener('keydown', key); if (ui.tool !== 'route' && ui.tool !== 'point' && ui.tool !== 'select') ui.tool = 'drill' })
onBeforeUnmount(() => { watcher?.disconnect(); window.removeEventListener('keydown', key) })
const at = (e: { clientX: number; clientY: number }) => { const r = svg.value!.getBoundingClientRect(); return { x: cam.x + (e.clientX - r.left - size.w / 2) / cam.k, z: cam.z - (e.clientY - r.top - size.h / 2) / cam.k } }

// --- Pointer ---
const cursor = ref<{ x: number; z: number } | null>(null)
const guides = ref<{ v: number | null; h: number | null }>({ v: null, h: null })
/** Lines up with other points and with the last corner of the route, then rounds from the nearest corner. */
function place(p: { x: number; z: number }, skip = ''): { s: number; z: number; spot: Spot | null } {
  const reach = 9 / cam.k, w = wall.value!
  const mine = floor.value.points.filter(q => inWall(q.at) && q.at.wall === w.id && q.id !== skip)
  if (ui.tool === 'route') {
    const hit = mine.find(q => { const a = q.at as InWall; return Math.abs(X(a.s) - p.x) < Math.max(q.w / 2, reach) && Math.abs(a.z - p.z) < Math.max(q.h / 2, reach) })
    if (hit) { const a = hit.at as InWall; return { s: a.s, z: a.z, spot: { ...a } } }
  }
  const lines = mine.map(q => q.at as InWall)
  const last = floor.value.routes.find(r => r.id === ui.routeId)?.points.at(-1)
  if (last && inWall(last) && last.wall === w.id) lines.push(last)
  const v = lines.find(a => Math.abs(X(a.s) - p.x) < reach), h = lines.find(a => Math.abs(a.z - p.z) < reach)
  guides.value = { v: v ? X(v.s) : null, h: h ? h.z : null }
  const s = viewToS(side.value, p.x), span = spanAt(corners.value, s)
  return { s: v ? v.s : span ? onWall(snapAlong(s, span.from, span.to, 1)) : s, z: h ? h.z : Math.round(p.z), spot: null }
}
const onWall = (s: number) => { const e = [viewToS(side.value, face.value[0]), viewToS(side.value, face.value[1])]; return Math.min(Math.max(s, Math.min(...e)), Math.max(...e)) }
const ghost = computed(() => (cursor.value && wall.value && (ui.tool === 'point' || ui.tool === 'route') ? place(cursor.value) : null))
const lastHere = computed(() => {
  const r = floor.value.routes.find(x => x.id === ui.routeId), p = r?.points.at(-1)
  const w = wall.value
  if (!p || !w) return null
  const q = resolveSpot(floor.value, p)
  return q && { x: X(toWall(frameOf(w), q).s), z: q.z }
})
const fingers = new Map<number, { x: number; y: number }>()
let pinch: { d: number; k: number; at: { x: number; z: number } } | null = null
let pan: { x: number; y: number } | null = null
let press: { x: number; y: number; moved: boolean; hit: string[] | null } | null = null
let drag: { type: string; id: string; i: number; dx: number; dz: number } | null = null
function down(e: PointerEvent) {
  svg.value!.setPointerCapture(e.pointerId)
  fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (fingers.size === 2) {
    const [a, b] = [...fingers.values()]
    pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), k: cam.k, at: at({ clientX: (a.x + b.x) / 2, clientY: (a.y + b.y) / 2 }) }
    if (drag) cancelPreview()
    press = null; pan = null; drag = null
    return
  }
  const hit = (e.target as Element).closest?.('[data-hit]')?.getAttribute('data-hit')?.split(':') ?? null
  press = { x: e.clientX, y: e.clientY, moved: false, hit }
  if (e.button > 0) { pan = { x: e.clientX, y: e.clientY }; press = null; return }
  const p = at(e)
  if (ui.tool === 'drill') aim(p)
  else if (ui.tool === 'select') {
    if (hit && (hit[0] === 'vertex' || (hit[0] === 'point' && (ui.sel?.id === hit[1] || e.pointerType !== 'touch')))) {
      const s = hit[0] === 'point' ? floor.value.points.find(q => q.id === hit[1])?.at : floor.value.routes.find(r => r.id === hit[1])?.points[Number(hit[2])]
      if (s && inWall(s) && s.wall === ui.wallId) drag = { type: hit[0], id: hit[1], i: Number(hit[2] ?? 0), dx: X(s.s) - p.x, dz: s.z - p.z }
    }
    if (!drag) pan = { x: e.clientX, y: e.clientY }
  } else cursor.value = p
}
function aim(p: { x: number; z: number }) {
  const s = viewToS(side.value, p.x), span = spanAt(corners.value, s)
  ui.drill = { s: span ? onWall(snapAlong(s, span.from, span.to, 1)) : s, z: Math.min(top.value, Math.max(0, Math.round(p.z))) }
  ui.sel = null
}
function move(e: PointerEvent) {
  if (fingers.has(e.pointerId)) fingers.set(e.pointerId, { x: e.clientX, y: e.clientY })
  if (pinch && fingers.size > 1) {
    const [a, b] = [...fingers.values()], r = svg.value!.getBoundingClientRect()
    cam.k = Math.min(12, Math.max(0.1, (pinch.k * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.d))
    cam.x = pinch.at.x - ((a.x + b.x) / 2 - r.left - size.w / 2) / cam.k; cam.z = pinch.at.z + ((a.y + b.y) / 2 - r.top - size.h / 2) / cam.k
    return
  }
  if (press && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 5) press.moved = true
  const p = at(e)
  if (pan) { if (press && !press.moved) return; cam.x -= (e.clientX - pan.x) / cam.k; cam.z += (e.clientY - pan.y) / cam.k; pan = { x: e.clientX, y: e.clientY }; return }
  if (drag && press?.moved) {
    const d = drag
    const to = place({ x: p.x + d.dx, z: p.z + d.dz }, d.type === 'point' ? d.id : '')
    preview(() => {
      const s = d.type === 'point' ? floor.value.points.find(q => q.id === d.id)?.at : floor.value.routes.find(r => r.id === d.id)?.points[d.i]
      if (s && inWall(s)) { s.s = to.s; s.z = to.z }
    })
    return
  }
  if (ui.tool === 'drill') { if (press) aim(p) } else cursor.value = p
}
function up(e: PointerEvent) {
  fingers.delete(e.pointerId)
  if (pinch) { if (fingers.size < 2) pinch = null; press = null; return }
  const p = press, was = drag
  press = null; pan = null; drag = null
  guides.value = { v: null, h: null }
  if (was && p?.moved) { commit(); return }
  if (!p || p.moved) return
  if (ui.tool === 'select') { if (p.hit) select(p.hit[0] === 'vertex' ? 'route' : (p.hit[0] as 'point'), p.hit[1]); else { ui.sel = null; ui.sheet = false } return }
  if (ui.tool !== 'point' && ui.tool !== 'route') return
  const to = place(at(e)), f = floor.value
  const spot: Spot = to.spot ?? { wall: ui.wallId, s: to.s, z: to.z, side: side.value, depth: ui.depth }
  if (ui.tool === 'point') {
    const k = pointStyle(ui.pointKind)
    edit(() => f.points.push({ id: uid(), kind: k.kind, name: '', layer: k.layer, at: spot, w: k.w, h: k.h, circuit: k.layer === 'conduit' ? ui.circuit : null, source: { how: ui.how, note: '' }, photos: [] }))
    return
  }
  edit(() => {
    let r = f.routes.find(x => x.id === ui.routeId)
    if (!r) {
      const id = uid()
      f.routes.push({ id, kind: ui.routeKind, name: '', diameter: layerOf(ui.routeKind).diameter, circuit: ui.routeKind === 'conduit' ? ui.circuit : null, points: [], source: { how: ui.how, note: '' }, photos: [] })
      ui.routeId = id; r = f.routes[f.routes.length - 1]
    }
    r.points.push(...routeStep(f, r.points.at(-1) ?? null, spot).map(x => ({ ...x })))
    joinCircuit(f, r)
  })
}
function wheel(e: WheelEvent) {
  const p = at(e), r = svg.value!.getBoundingClientRect()
  cam.k = Math.min(12, Math.max(0.1, cam.k * Math.exp(-e.deltaY * 0.0014)))
  cam.x = p.x - (e.clientX - r.left - size.w / 2) / cam.k; cam.z = p.z + (e.clientY - r.top - size.h / 2) / cam.k
}
function key(e: KeyboardEvent) {
  if (ui.view !== 'wall' || ui.dialog || (e.target as Element).closest?.('input, select, textarea')) return
  if (e.key === 'Escape') { if (ui.routeId) finishRoute(); else if (ui.tool !== 'drill') setTool('drill'); else ui.sel = null }
  else if ((e.key === 'Delete' || e.key === 'Backspace') && ui.sel) removeSelected()
  else if (ui.tool === 'drill' && ui.drill && e.key.startsWith('Arrow')) {
    const n = e.shiftKey ? 10 : 1, x = X(ui.drill.s) + (e.key === 'ArrowRight' ? n : e.key === 'ArrowLeft' ? -n : 0)
    ui.drill = { s: viewToS(side.value, x), z: ui.drill.z + (e.key === 'ArrowUp' ? n : e.key === 'ArrowDown' ? -n : 0) }
    e.preventDefault()
  }
}

// --- Drawing ---
const Y = (z: number) => -z
const line = (e: WallElement) => e.lines.map(([a, b]) => `M${X(a.s)} ${Y(a.z)}L${X(b.s) + (Math.hypot(a.s - b.s, a.z - b.z) < 0.2 ? 0.3 : 0)} ${Y(b.z)}`).join('')
const dash = (e: WallElement) => layerOf(e.layer).dash.split(' ').filter(Boolean).map(n => Number(n) * u.value).join(' ')
const middle = (e: WallElement) => { const l = [...e.lines].sort((p, q) => Math.hypot(q[0].s - q[1].s, q[0].z - q[1].z) - Math.hypot(p[0].s - p[1].s, p[0].z - p[1].z))[0]; return l && { x: (X(l[0].s) + X(l[1].s)) / 2, y: Y((l[0].z + l[1].z) / 2) } }
const vertices = computed(() => { const s = ui.sel; if (s?.type !== 'route') return []; const r = floor.value.routes.find(x => x.id === s.id); return (r?.points ?? []).flatMap((p, i) => (inWall(p) && p.wall === ui.wallId ? [{ id: s.id, i, x: X(p.s), y: Y(p.z) }] : [])) })
const aimEnds = computed(() => { const r = report.value; if (!r?.span || !ui.drill) return null; const v = [X(r.span.from), X(r.span.to)].sort((a, b) => a - b); return { left: v[0], right: v[1], x: X(ui.drill.s), y: Y(ui.drill.z) } })
const nearest = computed(() => report.value?.findings.slice(0, 3).map(f => ({ x: X(f.at.s), y: Y(f.at.z), f })) ?? [])

// --- Choosing a wall ---
const pick = computed(() => {
  const pts = floor.value.walls.flatMap(w => [w.a, w.b])
  if (!pts.length) return null
  const xs = pts.map(p => p.x), ys = pts.map(p => p.y)
  return { x: Math.min(...xs) - 45, y: Math.min(...ys) - 45, w: Math.max(...xs) - Math.min(...xs) + 90, h: Math.max(...ys) - Math.min(...ys) + 90 }
})
const map = ref<SVGSVGElement>(), hover = ref<{ id: string; side: Side } | null>(null)
const mapPoint = (e: PointerEvent | MouseEvent): Vec => { const m = map.value!.getScreenCTM()!.inverse(), p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m); return { x: p.x, y: p.y } }
/** Takes the wall near the pointer. On an outer wall it prefers the side that has a room, because a finger is wider than a wall. */
function wallAt(p: Vec, reach: number) {
  const h = wallFrom(p, reach)
  if (!h) return null
  const f = frameOf(h.wall), into = (side: Side) => roomAt(faces.value, fromWall(f, h.s, (side === 'L' ? 1 : -1) * (f.half + 3)))
  const back: Side = h.side === 'L' ? 'R' : 'L'
  return !into(h.side) && into(back) ? { ...h, side: back } : h
}
function hoverWall(e: PointerEvent) { const h = wallAt(mapPoint(e), 60); hover.value = h && { id: h.wall.id, side: h.side } }
function pickWall(e: MouseEvent) { const h = wallAt(mapPoint(e), 120); if (h) { start = h.s; ui.wallId = h.wall.id; ui.side = h.side; ui.drill = null; ui.sel = null } }
const edgeLine = (id: string, s: Side) => {
  const w = floor.value.walls.find(x => x.id === id)
  if (!w) return ''
  const f = frameOf(w), k = (s === 'L' ? 1 : -1) * (f.half + 4), a = { x: w.a.x + f.n.x * k, y: w.a.y + f.n.y * k }, b = { x: w.b.x + f.n.x * k, y: w.b.y + f.n.y * k }
  return `M${a.x} ${a.y}L${b.x} ${b.y}`
}
const hole = (w: Wall, s: number, width: number) => { const f = frameOf(w); return `M${w.a.x + f.u.x * (s - width / 2)} ${w.a.y + f.u.y * (s - width / 2)}l${f.u.x * width} ${f.u.y * width}` }
const poly = (pts: Vec[]) => `M${pts.map(p => `${p.x} ${p.y}`).join('L')}Z`
const hint = computed(() => ui.tool === 'point' ? tr('Toque onde fica o ponto', 'Tap where the point is') : ui.routeId ? tr('Toque no próximo canto, e depois em Concluir. Para virar a quina, troque de parede', 'Tap the next corner, then tap Finish. To go around the corner of the room, change the wall') : tr('Toque onde o trajeto começa', 'Tap where the route starts'))
/** The corner that was just marked. Its measures can be corrected before the next one. */
const lastCorner = computed(() => {
  const p = floor.value.routes.find(r => r.id === ui.routeId)?.points.at(-1)
  if (ui.tool !== 'route' || !p || !inWall(p) || p.wall !== ui.wallId) return null
  const span = spanAt(corners.value, p.s)
  return { p, left: span ? Math.min(X(span.from), X(span.to)) : 0 }
})
const putCorner = (s: number, z: number) => edit(() => { const c = lastCorner.value; if (c) { c.p.s = s; c.p.z = z } })
const change = () => { ui.wallId = ''; ui.drill = null; ui.sel = null; ui.sheet = false }
</script>
<template>
  <div v-if="!wall" class="choose">
    <h2>{{ tr('Em qual parede?', 'Which wall?') }}</h2>
    <p class="muted">{{ tr('Toque na parede, do lado em que você está.', 'Tap the wall, on the side where you stand.') }}</p>
    <svg v-if="pick" ref="map" :viewBox="`${pick.x} ${pick.y} ${pick.w} ${pick.h}`" @pointermove="hoverWall" @pointerleave="hover = null" @click="pickWall">
      <path v-for="(f, i) in faces" :key="i" :d="poly(f.poly)" fill="#fff" />
      <path v-for="w in floor.walls" :key="w.id" :d="poly(wallOutline(floor, w).poly)" fill="#5c736c" stroke="#5c736c" />
      <path v-for="o in floor.walls.flatMap(w => openingsOf(floor, w).map(o => ({ o, w })))" :key="o.o.id" :d="hole(o.w, o.o.s, o.o.w)" :stroke="o.o.kind === 'window' ? '#cfe3ea' : '#fff'" :stroke-width="o.w.thickness - 4" />
      <path v-if="hover" :d="edgeLine(hover.id, hover.side)" stroke="var(--tape)" stroke-width="14" stroke-linecap="round" />
      <text v-for="(f, i) in faces" :key="'t' + i" :x="f.label.x" :y="f.label.y" text-anchor="middle" :font-size="Math.max(16, pick.w / (ui.phone ? 24 : 42))">{{ f.room?.name }}</text>
    </svg>
    <template v-else><p class="warn">{{ tr('Ainda não há paredes neste andar.', 'This floor has no walls yet.') }}</p><button class="main" @click="ui.view = 'plan'; ui.tool = 'room'">{{ tr('Desenhar o primeiro cômodo', 'Draw the first room') }}</button></template>
    <p v-if="hover" class="num">{{ wallTitle(hover.id, hover.side) }}</p>
  </div>
  <div v-else class="wallview" :class="{ withpanel: ui.tool === 'drill', waiting: !ui.drill }">
    <div class="stage">
      <div class="head row wrap">
        <button :aria-label="tr('Trocar parede', 'Change wall')" @click="change"><span class="row"><Icon name="back" :size="17" /><span class="long">{{ tr('Trocar parede', 'Change wall') }}</span></span></button>
        <b class="num title">{{ wallTitle(wall.id, side) }}</b>
        <button :title="tr('Ver o outro lado', 'See the other side')" @click="ui.side = side === 'L' ? 'R' : 'L'; ui.sel = null"><span class="row"><Icon name="turn" :size="17" /><span class="long">{{ tr('Outro lado', 'Other side') }}</span></span></button>
        <div class="seg"><button :class="{ on: ui.tool === 'drill' }" @click="setTool('drill')">{{ tr('Furar', 'Drill') }}</button><button :class="{ on: ui.tool === 'select' }" @click="setTool('select')">{{ tr('Editar', 'Edit') }}</button><button :class="{ on: ui.tool === 'point' }" @click="setTool('point')">+ {{ tr('Ponto', 'Point') }}</button><button :class="{ on: ui.tool === 'route' }" @click="setTool('route')">+ {{ tr('Cano ou fio', 'Pipe, wire') }}</button></div>
      </div>
      <div class="canvas">
        <svg ref="svg" tabindex="0" role="application" :aria-label="tr('Parede vista de frente', 'Wall from the front')" :class="ui.tool" @pointerdown="down" @pointermove="move" @pointerup="up" @pointercancel="up" @pointerleave="cursor = null" @wheel.prevent="wheel" @contextmenu.prevent>
          <defs>
            <pattern id="brick" width="24" height="16" patternUnits="userSpaceOnUse"><path d="M0 0H24M0 8H24M6 0V8M18 8V16" stroke="#d9cfba" stroke-width=".7" fill="none" /></pattern>
            <pattern id="cut" width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="7" height="7" fill="#7d918a" /><path d="M0 0V7" stroke="#a9b9b3" stroke-width="2" /></pattern>
          </defs>
          <g :transform="`translate(${size.w / 2 - cam.x * cam.k} ${size.h / 2 + cam.z * cam.k}) scale(${cam.k})`">
            <rect :x="face[0]" :y="Y(top)" :width="face[1] - face[0]" :height="top" fill="url(#cut)" />
            <template v-for="(v, i) in views" :key="i"><rect :x="v[0]" :y="Y(top)" :width="v[1] - v[0]" :height="top" fill="#fbf6ea" /><rect :x="v[0]" :y="Y(top)" :width="v[1] - v[0]" :height="top" fill="url(#brick)" /></template>
            <rect :x="face[0]" :y="Y(top)" :width="face[1] - face[0]" :height="top" fill="none" stroke="var(--ink)" :stroke-width="2 * u" />
            <path :d="`M${face[0] - 30} 0H${face[1] + 30}`" stroke="var(--ink)" :stroke-width="4 * u" />
            <g v-for="h in holes" :key="h.o.id"><rect :x="h.x" :y="Y(h.o.sill + h.o.h)" :width="h.o.w" :height="h.o.h" fill="var(--film)" stroke="var(--ink)" :stroke-width="1.5 * u" /><path v-if="h.o.kind === 'window'" :d="`M${h.x + h.o.w / 2} ${Y(h.o.sill + h.o.h)}V${Y(h.o.sill)}`" stroke="var(--ink)" :stroke-width="u" /><text :transform="`translate(${h.x + h.o.w / 2} ${Y(h.o.sill + h.o.h / 2)}) scale(${u})`" text-anchor="middle" class="soft">{{ { door: tr('porta', 'door'), window: tr('janela', 'window'), gap: tr('vão', 'opening') }[h.o.kind] }}</text></g>
            <g v-for="(n, i) in near" :key="'m' + i" pointer-events="none"><rect :x="n.x" :y="Y(n.z + n.h)" :width="n.w" :height="n.h" fill="#8a7a55" fill-opacity=".09" stroke="#8a7a55" stroke-opacity=".55" :stroke-width="1.2 * u" :stroke-dasharray="`${6 * u} ${4 * u}`" /><text v-if="n.w * cam.k > 50" :transform="`translate(${n.x + n.w / 2} ${Y(n.z + n.h) + 15 * u}) scale(${u})`" text-anchor="middle" class="soft">{{ n.name }}</text></g>

            <g v-for="e in shown" :key="e.id + (e.aside ?? '')" :opacity="ui.tool !== 'drill' && ui.circuit && e.circuit !== ui.circuit ? 0.2 : e.inside ? 1 : 0.55">
              <template v-if="e.type === 'route'">
                <path :d="line(e)" :stroke="layerOf(e.layer).color" stroke-opacity=".13" fill="none" :stroke-width="2 * (MARGIN[e.source.how] + e.radius + e.extra)" stroke-linecap="round" pointer-events="none" />
                <path v-if="ui.sel?.id === e.id || ui.routeId === e.id" :d="line(e)" stroke="var(--tape)" fill="none" :stroke-width="e.radius * 2 + 9 * u" stroke-linecap="round" />
                <path :d="line(e)" :stroke="layerOf(e.layer).color" fill="none" :stroke-width="Math.max(e.radius * 2, 2.5 * u)" stroke-linecap="butt" :stroke-dasharray="dash(e)" />
                <path :d="line(e)" stroke="transparent" fill="none" :stroke-width="e.radius * 2 + 16 * u" :data-hit="e.floor === floor.id ? `route:${e.id}` : undefined" class="el" />
                <g v-if="middle(e)" :transform="`translate(${middle(e)!.x} ${middle(e)!.y}) scale(${u})`" pointer-events="none"><Sign :layer="e.layer" /></g>
              </template>
              <g v-else-if="e.box" :data-hit="e.floor === floor.id ? `point:${e.id}` : undefined" class="el">
                <rect :x="Math.min(X(e.box.s0), X(e.box.s1)) - MARGIN[e.source.how]" :y="Y(e.box.z1) - MARGIN[e.source.how]" :width="e.box.s1 - e.box.s0 + 2 * MARGIN[e.source.how]" :height="e.box.z1 - e.box.z0 + 2 * MARGIN[e.source.how]" :rx="MARGIN[e.source.how]" :fill="layerOf(e.layer).color" fill-opacity=".1" pointer-events="none" />
                <rect :x="Math.min(X(e.box.s0), X(e.box.s1))" :y="Y(e.box.z1)" :width="e.box.s1 - e.box.s0" :height="e.box.z1 - e.box.z0" :fill="ui.sel?.id === e.id ? 'var(--tape)' : '#fff'" :stroke="layerOf(e.layer).color" :stroke-width="2 * u" />
                <g :transform="`translate(${(X(e.box.s0) + X(e.box.s1)) / 2} ${Y((e.box.z0 + e.box.z1) / 2)}) scale(${Math.min(u, (e.box.s1 - e.box.s0) / 16)})`"><Sign :layer="e.layer" :point="e.pointKind" /></g>
              </g>
            </g>
            <circle v-for="v in vertices" :key="v.i" :cx="v.x" :cy="v.y" :r="6 * u" fill="var(--tape)" stroke="var(--ink)" :stroke-width="1.5 * u" :data-hit="`vertex:${v.id}:${v.i}`" class="el" />

            <template v-if="ui.tool === 'drill' && aimEnds && ui.drill">
              <g pointer-events="none">
                <path v-for="(n, i) in nearest" :key="i" :d="`M${aimEnds.x} ${aimEnds.y}L${n.x} ${n.y}`" stroke="var(--brick)" :stroke-width="1.5 * u" :stroke-dasharray="`${2 * u} ${3 * u}`" />
                <Tape v-if="aimEnds.x - aimEnds.left > 1" :a="{ x: aimEnds.left, y: aimEnds.y }" :b="{ x: aimEnds.x, y: aimEnds.y }" :k="cam.k" :text="cm(aimEnds.x - aimEnds.left)" :pad="16" />
                <Tape v-if="aimEnds.right - aimEnds.x > 1" :a="{ x: aimEnds.x, y: aimEnds.y }" :b="{ x: aimEnds.right, y: aimEnds.y }" :k="cam.k" :text="cm(aimEnds.right - aimEnds.x)" thin />
                <Tape v-if="ui.drill.z > 1" :a="{ x: aimEnds.x, y: 0 }" :b="{ x: aimEnds.x, y: aimEnds.y }" :k="cam.k" :text="cm(ui.drill.z)" :pad="16" />
              </g>
              <g :transform="`translate(${aimEnds.x} ${aimEnds.y}) scale(${u})`" class="aim"><circle :r="ui.phone ? 10 : 15" fill="#fff" fill-opacity=".6" stroke="var(--ink)" stroke-width="2" /><path :d="ui.phone ? 'M-15 0H-5M5 0H15M0 -15V-5M0 5V15' : 'M-22 0H-6M6 0H22M0 -22V-6M0 6V22'" stroke="var(--ink)" stroke-width="2.4" /></g>
              <circle :cx="aimEnds.x" :cy="aimEnds.y" :r="Math.max(ui.bitMm / 20, 2.2 * u)" fill="var(--brick)" pointer-events="none" />
            </template>
            <g v-if="ghost" pointer-events="none">
              <path v-if="guides.v !== null" :d="`M${guides.v} 0V${Y(top)}`" stroke="var(--brick)" :stroke-width="u" :stroke-dasharray="`${5 * u} ${4 * u}`" /><path v-if="guides.h !== null" :d="`M${face[0]} ${Y(guides.h)}H${face[1]}`" stroke="var(--brick)" :stroke-width="u" :stroke-dasharray="`${5 * u} ${4 * u}`" />
              <path v-if="lastHere && ui.tool === 'route'" :d="`M${lastHere.x} ${Y(lastHere.z)}L${X(ghost.s)} ${Y(ghost.z)}`" :stroke="layerOf(ui.routeKind).color" :stroke-width="2.5 * u" :stroke-dasharray="`${4 * u} ${4 * u}`" />
              <template v-if="spanAt(corners, ghost.s)"><Tape :a="{ x: Math.min(X(spanAt(corners, ghost.s)!.from), X(spanAt(corners, ghost.s)!.to)), y: Y(ghost.z) }" :b="{ x: X(ghost.s), y: Y(ghost.z) }" :k="cam.k" :text="cm(X(ghost.s) - Math.min(X(spanAt(corners, ghost.s)!.from), X(spanAt(corners, ghost.s)!.to)))" thin /><Tape v-if="ghost.z > 2" :a="{ x: X(ghost.s), y: 0 }" :b="{ x: X(ghost.s), y: Y(ghost.z) }" :k="cam.k" :text="cm(ghost.z)" thin /></template>
              <circle :cx="X(ghost.s)" :cy="Y(ghost.z)" :r="6 * u" fill="var(--tape)" stroke="var(--ink)" :stroke-width="1.5 * u" />
            </g>
            <text v-for="(v, i) in views" :key="'n' + i" :transform="`translate(${(v[0] + v[1]) / 2} ${Y(top) - 26 * u}) scale(${u})`" text-anchor="middle" class="room">{{ (v[1] - v[0]) * cam.k > 60 ? names[i] : '' }}</text>
            <Tape v-for="(v, i) in views" :key="'d' + i" :a="{ x: v[0], y: 22 * u }" :b="{ x: v[1], y: 22 * u }" :k="cam.k" :text="cm(v[1] - v[0])" thin />
            <Tape :a="{ x: face[0] - 20 * u, y: 0 }" :b="{ x: face[0] - 20 * u, y: Y(top) }" :k="cam.k" :text="cm(top)" thin />
          </g>
        </svg>
        <ToolOptions v-if="ui.tool === 'point' || ui.tool === 'route'" :hint="hint" wall-view>
          <div v-if="lastCorner" class="corner"><span class="label">{{ tr('Canto que você marcou. Acerte a medida aqui:', 'The corner that you marked. Correct its measures here:') }}</span><div class="two">
            <NumField :label="tr('Do canto esquerdo', 'From left corner')" :value="X(lastCorner.p.s) - lastCorner.left" @change="v => putCorner(viewToS(side, lastCorner!.left + v), lastCorner!.p.z)" />
            <NumField :label="tr('Do piso', 'From floor')" :value="lastCorner.p.z" @change="v => putCorner(lastCorner!.p.s, v)" /></div></div>
        </ToolOptions>
        <button class="fit" :aria-label="tr('Ver a parede toda', 'Show the whole wall')" @click="start = undefined; fit()"><Icon name="fit" /></button>
      </div>
    </div>
    <aside v-if="ui.tool === 'drill'" class="side"><DrillPanel :wall="wall" :report="report" /></aside>
  </div>
</template>
<style scoped>
.choose { height: 100%; overflow: auto; padding: 18px; display: flex; flex-direction: column; gap: 8px; align-items: center; } .choose svg { width: 100%; flex: 1; min-height: 200px; max-width: 1000px; cursor: pointer; } .choose text { font-family: var(--num); fill: var(--ink); }
.wallview { height: 100%; display: grid; grid-template-columns: 1fr; } .withpanel { grid-template-columns: 1fr 350px; } .stage { display: flex; flex-direction: column; min-width: 0; min-height: 0; } .head { padding: 8px 12px; background: var(--paper); border-bottom: 1px solid var(--line); } .title { flex: 1; min-width: 100px; font-size: 17px; }
.canvas { flex: 1; position: relative; min-height: 0; } .canvas > svg { width: 100%; height: 100%; display: block; touch-action: none; user-select: none; } svg.drill, svg.point, svg.route { cursor: crosshair; } svg.select .el { cursor: pointer; }
.corner { width: 100%; max-width: 420px; } .room { font-family: var(--num); font-size: 17px; fill: var(--ink); } .soft { font-family: var(--num); font-size: 13px; fill: #7a6c4a; } .side { background: var(--paper); border-left: 1px solid var(--line); overflow: auto; padding: 14px; } .fit { position: absolute; right: 10px; bottom: 10px; padding: 0; width: 38px; min-height: 38px; display: grid; place-items: center; }
.canvas { display: flex; flex-direction: column; } .canvas > svg { flex: 1; min-height: 0; } .canvas > :deep(.options) { position: relative; inset: 0; margin: 0; max-width: none; width: 100%; border-width: 1px 0 0; border-radius: 0; box-shadow: none; } .fit { bottom: auto; top: 8px; right: 8px; }
@media (max-width: 760px) { .withpanel { grid-template: minmax(0, 1fr) minmax(0, 1fr) / 100%; } .withpanel.waiting { grid-template: minmax(0, 1fr) auto / 100%; } .side { border: 0; border-top: 2px solid var(--ink); padding: 10px 12px; } .head { padding: 5px 6px; gap: 5px; } .head button { padding: 5px 8px; min-height: 38px; font-size: 14px; } .title { font-size: 15px; } .seg { width: 100%; } .seg button { flex: 1; padding: 5px 2px; } .long { display: none; } }
</style>
