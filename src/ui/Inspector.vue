<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Furniture, PointKind, RouteKind, Wall } from '../core/types'
import { inWall, uid } from '../core/types'
import { LAYERS, POINTS, furnitureKind, layerOf, pointStyle } from '../core/catalog'
import { setEdgeLength, setFloorHeight, setThickness, splitWall } from '../core/edit'
import type { FaceEdge } from '../core/rooms'
import { dist, dist3 } from '../core/geometry'
import { crossedOpenings, cornerSpans, frameOf, resolveSpot, sToView, spanAt, viewToS } from '../core/walls'
import { addPhoto, areaText, clashes, cm, commit, edit, faces, floor, floorsSorted, flyTo, goSpot, goWall, home, name, openParent, removeSelected, say, sayMoved, select, selected, setTool, tr, ui, wallTitle } from './app'
import { FILLS, ROOM_FILLS } from './symbols'
import CareLink from './CareLink.vue'
import Icon from './Icon.vue'
import NumField from './NumField.vue'
import Photos from './Photos.vue'
import SourceField from './SourceField.vue'
import SpotFields from './SpotFields.vue'

const val = (e: Event) => (e.target as HTMLInputElement).value
const sel = computed(() => selected.value)
const title = computed(() => {
  const s = sel.value
  if (ui.sel?.type === 'image') return tr('Imagem de fundo', 'Background picture')
  if (!s) return floor.value.name
  return {
    wall: () => tr('Parede', 'Wall'), room: () => tr('Cômodo', 'Room'), furniture: () => name(furnitureKind((s.item as Furniture).kind)),
    opening: () => ({ door: tr('Porta', 'Door'), window: tr('Janela', 'Window'), gap: tr('Vão livre', 'Opening') })[(s.item as { kind: 'door' }).kind],
    route: () => name(layerOf((s.item as { kind: RouteKind }).kind)), point: () => name(pointStyle((s.item as { kind: PointKind }).kind)),
  }[s.type]()
})
// Wall
const wallSides = computed(() => {
  const s = sel.value
  if (s?.type !== 'wall') return []
  return (['L', 'R'] as const).map(side => ({ side, title: wallTitle(s.item.id, side) }))
})
const wallEdges = computed(() => {
  const s = sel.value
  if (s?.type !== 'wall') return []
  return faces.value.flatMap(f => f.edges.map((e, i) => ({ f, e, i })).filter(x => x.e.wall === s.item.id).map(x => ({ ...x, l: dist(x.e.a, x.e.b), room: f.room?.name || tr('Cômodo sem nome', 'Unnamed room') })))
})
function split() {
  const s = sel.value
  if (s?.type !== 'wall') return
  const made = edit(() => splitWall(floor.value, s.item, frameOf(s.item).length / 2))
  say(made ? tr('Parede dividida ao meio. Arraste a emenda.', 'Wall split in the middle. Drag the joint.') : tr('Há uma porta ou janela no meio.', 'There is an opening in the middle.'), !!made)
}
// Opening
const openingEnds = computed(() => {
  const s = sel.value
  if (s?.type !== 'opening') return null
  const w = floor.value.walls.find(x => x.id === s.item.wall)
  const span = w && spanAt(cornerSpans(floor.value, w, s.item.swing), s.item.s)
  if (!span) return null
  const v = [sToView(s.item.swing, span.from), sToView(s.item.swing, span.to)].sort((a, b) => a - b)
  return { left: v[0], right: v[1], x: sToView(s.item.swing, s.item.s) }
})
function putOpening(x: number) {
  const s = sel.value
  if (s?.type !== 'opening') return
  const at = viewToS(s.item.swing, x), w = floor.value.walls.find(v => v.id === s.item.wall)!
  if (at < 0 || at > frameOf(w).length) { say(tr('Ali a planta tem outra parede, na mesma linha. Crie a porta ou janela nela.', 'The plan has another wall there, in the same line. Create the door or window in that one.')); return }
  edit(() => { s.item.s = at })
}
// Route
const routeLength = computed(() => {
  const s = sel.value
  if (s?.type !== 'route') return 0
  const p = s.item.points.map(x => resolveSpot(floor.value, x)).filter(x => x !== null)
  return p.slice(1).reduce((n, x, i) => n + dist3(p[i], x), 0)
})
const corner = ref(0)
const ends = computed(() => (sel.value?.type === 'route' ? sel.value.item.points[Math.min(corner.value, sel.value.item.points.length - 1)] : null))
const spotOf = computed(() => { const s = sel.value; const at = s?.type === 'point' ? s.item.at : s?.type === 'route' ? s.item.points.find(inWall) : null; return at && inWall(at) ? at : null })
function resume() { const s = sel.value; if (s?.type !== 'route') return; ui.tool = 'route'; ui.routeKind = s.item.kind; ui.routeId = s.item.id; ui.sheet = false }
// Furniture
const myClashes = computed(() => (sel.value?.type === 'furniture' ? clashes.value.filter(c => c.id === sel.value!.item.id || (c.type === 'furniture' && c.other === sel.value!.item.id)) : clashes.value))
const clashText = (c: (typeof clashes.value)[number]) => {
  const n = (id: string) => floor.value.furniture.find(f => f.id === id)?.name ?? ''
  switch (c.type) {
    case 'furniture': return tr(`${n(c.id)} e ${n(c.other)} ocupam o mesmo espaço.`, `${n(c.id)} and ${n(c.other)} use the same space.`)
    case 'wall': return tr(`${n(c.id)} entra na parede.`, `${n(c.id)} goes into a wall.`)
    case 'door': return tr(`${n(c.id)} impede a porta de abrir.`, `${n(c.id)} stops a door from opening.`)
    case 'passage': return tr(`${n(c.id)} atrapalha uma passagem.`, `${n(c.id)} is in the way of a door.`)
    default: return tr(`${n(c.id)} é mais alto que o teto.`, `${n(c.id)} is higher than the ceiling.`)
  }
}
function duplicate(f: Furniture) {
  const copy = { ...JSON.parse(JSON.stringify(f)) as Furniture, id: uid(), x: f.x + 20, y: f.y + 20 }
  edit(() => floor.value.furniture.push(copy)); select('furniture', copy.id)
}
// Plan picture
async function pickImage(e: Event) {
  const input = e.target as HTMLInputElement, file = input.files?.[0]
  input.value = ''
  if (!file) return
  const p = await addPhoto(file, 2400)
  if (!p) return
  edit(() => { floor.value.image = { photo: p.id, x: 0, y: 0, cmPerPx: 1200 / p.w, w: p.w, h: p.h, opacity: 0.6, visible: true } })
  ui.dialog = null
  setTool('scale')
}
const im = computed(() => floor.value.image)
function changeThickness(v: number) {
  const w = sel.value?.item as Wall
  const n = edit(() => setThickness(floor.value, w, v))
  sayMoved(n)
}
function changeHeight(v: number) {
  const n = edit(() => setFloorHeight(floor.value, v))
  if (n) say(tr(`${n} canto(s) de canos e pontos no teto subiram ou desceram junto. Confira essas alturas.`, `${n} corner(s) of pipes and points in the ceiling went up or down with it. Check those heights.`), true)
}
function changeInside(edges: FaceEdge[], i: number, v: number) {
  const n = edit(() => setEdgeLength(floor.value, edges, i, v))
  if (n !== null) sayMoved(n)
  else say(tr('Não consigo mudar esta medida. Mova a parede.', 'This measure cannot change. Move the wall.'))
}
</script>
<template>
  <div class="stack">
    <header class="row"><h2 class="grow">{{ title }}</h2>
      <button v-if="ui.sel" class="bare danger" :aria-label="tr('Remover', 'Remove')" :title="tr('Remover', 'Remove')" @click="removeSelected"><Icon name="trash" /></button>
      <button v-if="ui.sel || ui.phone" class="bare" :aria-label="tr('Fechar', 'Close')" @click="ui.sel = null; ui.sheet = false"><Icon name="close" /></button>
    </header>

    <template v-if="sel?.type === 'wall'">
      <div class="stack" style="gap: 6px"><button v-for="s in wallSides" :key="s.side" class="row" @click="goWall(sel.item.id, s.side)"><Icon name="drill" /><span style="text-align: left">{{ tr('Ver de frente e furar:', 'See the front and drill:') }}<br /><b>{{ s.title }}</b></span></button></div>
      <NumField v-for="(x, i) in wallEdges" :key="i" :label="tr(`Medida de dentro, ${x.room}`, `Inside measure, ${x.room}`)" :value="x.l" :min="1" @change="v => changeInside(x.f.edges, x.i, v)" />
      <div class="two">
        <NumField :label="tr('Espessura', 'Thickness')" :value="sel.item.thickness" :min="3" :max="100" @change="changeThickness" />
        <NumField :label="tr('Altura', 'Height')" :value="sel.item.height" :min="1" :max="2000" :empty="tr('até o teto', 'to ceiling')" @change="v => edit(() => { (sel!.item as any).height = v })" @clear="edit(() => { (sel!.item as any).height = null })" />
      </div>
      <Photos :ids="sel.item.photos" :label="tr('Fotos da parede aberta', 'Photos of the open wall')" />
      <label><span>{{ tr('Observação', 'Note') }}</span><textarea :value="sel.item.note" @change="e => edit(() => { (sel!.item as any).note = val(e) })" @keydown.stop /></label>
      <button @click="split">{{ tr('Dividir ao meio', 'Split in the middle') }}</button>
    </template>

    <template v-else-if="sel?.type === 'opening'">
      <div class="seg"><button v-for="k in (['door', 'window', 'gap'] as const)" :key="k" :class="{ on: sel.item.kind === k }" @click="edit(() => { (sel!.item as any).kind = k })">{{ { door: tr('Porta', 'Door'), window: tr('Janela', 'Window'), gap: tr('Vão livre', 'Opening') }[k] }}</button></div>
      <div class="three">
        <NumField :label="tr('Largura', 'Width')" :value="sel.item.w" :min="10" :max="1500" @change="v => edit(() => { (sel!.item as any).w = v })" />
        <NumField :label="tr('Altura', 'Height')" :value="sel.item.h" :min="10" :max="1000" @change="v => edit(() => { (sel!.item as any).h = v })" />
        <NumField :label="tr('Do piso', 'From floor')" :value="sel.item.sill" :min="0" :max="1000" @change="v => edit(() => { (sel!.item as any).sill = v })" />
      </div>
      <div v-if="openingEnds" class="two">
        <NumField :label="tr('Canto esquerdo até o vão', 'Left corner to opening')" :value="openingEnds.x - sel.item.w / 2 - openingEnds.left" @change="v => putOpening(openingEnds!.left + v + (sel!.item as any).w / 2)" />
        <NumField :label="tr('Vão até o canto direito', 'Opening to right corner')" :value="openingEnds.right - openingEnds.x - sel.item.w / 2" @change="v => putOpening(openingEnds!.right - v - (sel!.item as any).w / 2)" />
      </div>
      <template v-if="sel.item.kind !== 'gap'">
        <label class="check"><input type="checkbox" :checked="sel.item.sliding" @change="edit(() => { const o = sel!.item as any; o.sliding = !o.sliding })" /><span>{{ tr('De correr', 'Sliding') }}</span></label>
        <div class="row"><button class="grow" @click="edit(() => { const o = sel!.item as any; o.swing = o.swing === 'L' ? 'R' : 'L' })">{{ tr('Trocar o lado', 'Change side') }}</button><button v-if="!sel.item.sliding" class="grow" @click="edit(() => { const o = sel!.item as any; o.hinge = o.hinge === 'a' ? 'b' : 'a' })">{{ tr('Trocar a dobradiça', 'Change hinge') }}</button></div>
      </template>
    </template>

    <template v-else-if="sel?.type === 'room'">
      <label><span>{{ tr('Nome', 'Name') }}</span><input :value="sel.item.name" @focus="e => (e.target as HTMLInputElement).select()" @change="e => edit(() => { (sel!.item as any).name = val(e) })" @keydown.stop /></label>
      <p v-for="f in faces.filter(f => f.room?.id === sel!.item.id)" :key="f.room!.id">{{ tr('Área livre', 'Free area') }}: <b class="num">{{ areaText(f.area) }}</b></p>
      <p v-if="!faces.some(f => f.room?.id === sel!.item.id)" class="warn">{{ tr('As paredes deste cômodo não fecham.', 'The walls of this room do not close.') }}</p>
      <p class="small muted">{{ tr('Para mudar uma medida, toque na etiqueta amarela dela no desenho.', 'To change a measure, tap its yellow tag on the drawing.') }}</p>
      <div class="row"><button v-for="(c, i) in ROOM_FILLS" :key="c" class="dot" :style="{ background: c }" :class="{ sel: sel.item.color % 6 === i }" :aria-label="tr(`Cor ${i + 1}`, `Colour ${i + 1}`)" @click="edit(() => { (sel!.item as any).color = i })" /></div>
      <button class="main" @click="ui.dialog = 'fit'">{{ tr('Um móvel cabe aqui?', 'Does furniture fit here?') }}</button>
      <button @click="openParent({ t: 'room', id: sel.item.id })">{{ tr('Coisas deste cômodo', 'Things in this room') }}</button>
    </template>

    <template v-else-if="sel?.type === 'furniture'">
      <p v-for="(c, i) in myClashes" :key="i" class="warn">{{ clashText(c) }}</p>
      <label><span>{{ tr('Nome', 'Name') }}</span><input @focus="e => (e.target as HTMLInputElement).select()" :value="sel.item.name" @change="e => edit(() => { (sel!.item as any).name = val(e) })" @keydown.stop /></label>
      <div class="three">
        <NumField :label="tr('Largura', 'Width')" :value="sel.item.w" :min="1" :max="2000" @change="v => edit(() => { (sel!.item as any).w = v })" />
        <NumField :label="tr('Fundo', 'Depth')" :value="sel.item.d" :min="1" :max="2000" @change="v => edit(() => { (sel!.item as any).d = v })" />
        <NumField :label="tr('Altura', 'Height')" :value="sel.item.h" :min="1" :max="1000" @change="v => edit(() => { (sel!.item as any).h = v })" />
      </div>
      <div class="two">
        <NumField :label="tr('Acima do piso', 'Above the floor')" :value="sel.item.z" :min="0" :max="1000" @change="v => edit(() => { (sel!.item as any).z = v })" />
        <NumField :label="tr('Giro', 'Turn')" :value="sel.item.rot" unit="°" plain :min="-360" :max="360" @change="v => edit(() => { (sel!.item as any).rot = (v + 360) % 360 })" />
      </div>
      <button v-if="furnitureKind(sel.item.kind).storage" class="main" @click="openParent({ t: 'furniture', id: sel.item.id })">{{ tr('Abrir e organizar', 'Open and organise') }}</button>
      <div class="row"><button class="grow" @click="edit(() => { const o = sel!.item as any; o.rot = (o.rot + 90) % 360 })">{{ tr('Girar', 'Turn') }}</button><button class="grow" @click="duplicate(sel.item)">{{ tr('Duplicar', 'Duplicate') }}</button><button class="grow" @click="flyTo({ t: 'furniture', id: sel.item.id })">3D</button></div>
      <button @click="ui.dialog = 'fit'">{{ tr('Cabe em outro cômodo?', 'Does it fit in another room?') }}</button>
      <div class="row"><button v-for="(c, i) in FILLS" :key="c" class="dot" :style="{ background: c }" :class="{ sel: sel.item.color % FILLS.length === i }" :aria-label="tr(`Cor ${i + 1}`, `Colour ${i + 1}`)" @click="edit(() => { (sel!.item as any).color = i })" /></div>
      <CareLink :at="{ t: 'furniture', id: sel.item.id }" :name="name(furnitureKind(sel.item.kind))" />
      <Photos :ids="sel.item.photos" />
      <label><span>{{ tr('Observação', 'Note') }}</span><textarea :value="sel.item.note" @change="e => edit(() => { (sel!.item as any).note = val(e) })" @keydown.stop /></label>
    </template>

    <template v-else-if="sel?.type === 'route' || sel?.type === 'point'">
      <label><span>{{ tr('Nome (opcional)', 'Name (optional)') }}</span><input :value="sel.item.name" @change="e => edit(() => { sel!.item && ((sel!.item as any).name = val(e)) })" @keydown.stop /></label>
      <template v-if="sel.type === 'route'">
        <div class="two">
          <label><span>{{ tr('Tipo', 'Kind') }}</span><select :value="sel.item.kind" @change="e => edit(() => { (sel!.item as any).kind = val(e) })"><option v-for="l in LAYERS" :key="l.kind" :value="l.kind">{{ name(l) }}</option></select></label>
          <NumField :label="tr('Diâmetro', 'Diameter')" :value="sel.item.diameter" :min="0.1" :max="100" @change="v => edit(() => { (sel!.item as any).diameter = v })" />
        </div>
        <p>{{ tr('Comprimento', 'Length') }}: <b class="num">{{ cm(routeLength) }}</b></p>
        <p v-if="crossedOpenings(floor, sel.item.points).length" class="warn">{{ tr('Este trajeto cruza uma porta, janela ou vão. Confira as medidas e a altura.', 'This route crosses a door, window or opening. Check its measures and height.') }}</p>
        <button @click="resume">{{ tr('Continuar este trajeto', 'Continue this route') }}</button>
        <details><summary>{{ tr(`Cantos do trajeto (${sel.item.points.length})`, `Corners of the route (${sel.item.points.length})`) }}</summary>
          <div class="stack" style="padding-top: 8px">
            <div class="row"><button :disabled="corner <= 0" :aria-label="tr('Anterior', 'Previous')" @click="corner--"><Icon name="left" /></button><span class="grow num" style="text-align: center">{{ Math.min(corner, sel.item.points.length - 1) + 1 }} / {{ sel.item.points.length }}</span><button :disabled="corner >= sel.item.points.length - 1" :aria-label="tr('Próximo', 'Next')" @click="corner++"><Icon name="right" /></button></div>
            <SpotFields v-if="ends" :at="ends" />
            <button :disabled="sel.item.points.length < 3" class="danger" @click="edit(() => { (sel!.item as any).points.splice(Math.min(corner, (sel!.item as any).points.length - 1), 1) })">{{ tr('Remover este canto', 'Remove this corner') }}</button>
          </div>
        </details>
      </template>
      <template v-else>
        <div class="two">
          <label><span>{{ tr('Tipo', 'Kind') }}</span><select :value="sel.item.kind" @change="e => edit(() => { const o = sel!.item as any, s = pointStyle(val(e) as PointKind); Object.assign(o, { kind: s.kind, layer: s.layer, w: s.w, h: s.h }) })"><option v-for="p in POINTS" :key="p.kind" :value="p.kind">{{ name(p) }}</option></select></label>
          <label><span>{{ tr('Camada', 'Layer') }}</span><select :value="sel.item.layer" @change="e => edit(() => { (sel!.item as any).layer = val(e) })"><option v-for="l in LAYERS" :key="l.kind" :value="l.kind">{{ name(l) }}</option></select></label>
        </div>
        <SpotFields :at="sel.item.at" />
        <div class="two"><NumField :label="tr('Largura', 'Width')" :value="sel.item.w" :min="0.5" :max="300" @change="v => edit(() => { (sel!.item as any).w = v })" /><NumField :label="tr('Altura da caixa', 'Box height')" :value="sel.item.h" :min="0.5" :max="300" @change="v => edit(() => { (sel!.item as any).h = v })" /></div>
      </template>
      <button v-if="spotOf" @click="goSpot(spotOf)"><span class="row"><Icon name="drill" />{{ tr('Ver na parede, de frente', 'See it in the wall, from the front') }}</span></button>
      <template v-if="(sel.type === 'route' ? sel.item.kind : sel.item.layer) === 'conduit'">
        <label><span>{{ tr('Circuito', 'Circuit') }}</span><select :value="sel.item.circuit ?? ''" @change="e => edit(() => { (sel!.item as any).circuit = val(e) || null })"><option value="">{{ tr('Não sei', 'Not known') }}</option><option v-for="c in home.circuits" :key="c.id" :value="c.id">{{ c.breaker ? `${c.breaker}: ` : '' }}{{ c.name }}</option></select></label>
        <button class="link" @click="ui.dialog = 'circuits'">{{ tr('Editar circuitos', 'Edit circuits') }}</button>
      </template>
      <SourceField :source="sel.item.source" />
      <CareLink :at="{ t: sel.type, id: sel.item.id }" :name="title" />
      <Photos :ids="sel.item.photos" />
    </template>

    <template v-if="!sel">
      <template v-if="ui.sel?.type !== 'image'">
        <label><span>{{ tr('Nome do andar', 'Floor name') }}</span><input :value="floor.name" @change="e => edit(() => { floor.name = val(e) })" @keydown.stop /></label>
        <div class="two">
          <NumField :label="tr('Altura até o teto', 'Ceiling height')" :value="floor.height" :min="100" :max="2000" @change="changeHeight" />
          <NumField :label="tr('Laje de cima', 'Slab above')" :value="floor.slab" :min="0" :max="200" @change="v => edit(() => { floor.slab = v })" />
        </div>
        <p v-if="faces.length">{{ tr('Área livre dos cômodos', 'Free area of the rooms') }}: <b class="num">{{ areaText(faces.reduce((n, f) => n + f.area, 0)) }}</b></p>
        <template v-if="clashes.length"><h3>{{ tr('Para conferir', 'To check') }}</h3><button v-for="(c, i) in clashes" :key="i" class="warn" style="text-align: left" @click="select('furniture', c.id)">{{ clashText(c) }}</button></template>
        <button v-if="floorsSorted.length > 1 || ui.phone" @click="ui.dialog = 'floors'">{{ tr('Andares', 'Floors') }}</button>
        <hr />
      </template>
      <h3>{{ tr('Planta existente por baixo', 'An existing plan below') }}</h3>
      <template v-if="im">
        <label class="check"><input type="checkbox" :checked="im.visible" @change="edit(() => { im!.visible = !im!.visible })" /><span>{{ tr('Mostrar', 'Show') }}</span></label>
        <label><span>{{ tr('Opacidade', 'Opacity') }}</span><input type="range" min="0.1" max="1" step="0.05" :value="im.opacity" @input="e => { im!.opacity = Number(val(e)) }" @change="commit()" /></label>
        <button @click="setTool('scale')">{{ tr('Ajustar a escala', 'Set the scale') }}</button>
        <button v-if="ui.sel?.type !== 'image'" @click="select('image', 'image')">{{ tr('Mover ou remover', 'Move or remove') }}</button>
        <p v-else class="small muted">{{ tr('Arraste a imagem no desenho.', 'Drag the picture on the drawing.') }}</p>
      </template>
      <template v-else>
        <p class="small muted">{{ tr('Use uma foto ou um scan da planta. Depois marque uma distância que você conhece.', 'Use a photo or a scan of the plan. Then mark one distance that you know.') }}</p>
        <label class="file"><Icon name="image" />{{ tr('Escolher imagem', 'Choose picture') }}<input type="file" accept="image/*" @change="pickImage" /></label>
      </template>
    </template>
  </div>
</template>
<style scoped>
.dot { width: 30px; height: 30px; min-height: 30px; padding: 0; border-radius: 50%; border: 1px solid #8da399; } .dot.sel { outline: 3px solid var(--green); outline-offset: 2px; }
summary { cursor: pointer; padding: 6px 0; }
.file { position: relative; display: flex; gap: 8px; align-items: center; justify-content: center; border: 1px solid var(--line); border-radius: 6px; padding: 8px; background: var(--paper); cursor: pointer; }
.file input { position: absolute; inset: 0; opacity: 0; height: 100%; cursor: pointer; }
.file:focus-within { outline: 3px solid var(--tape); }
</style>
