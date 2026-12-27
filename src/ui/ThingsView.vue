<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { Parent, PlaceKind } from '../core/types'
import { uid } from '../core/types'
import { PLACE_KINDS, furnitureKind } from '../core/catalog'
import { childPlaces, countIn, openLoan, pathOf, pathText, thingsAt } from '../core/places'
import { searchHome } from '../core/search'
import { deletePlace, edit, floorsSorted, flyTo, home, name, openParent, places, select, tr, ui } from './app'
import { dropped } from './move'
import { FILLS, planSymbol } from './symbols'
import CareLink from './CareLink.vue'
import FurnitureFront from './FurnitureFront.vue'
import Icon from './Icon.vue'
import MovePicker from './MovePicker.vue'
import NumField from './NumField.vue'
import Photos from './Photos.vue'
import PlaceTree from './PlaceTree.vue'
import SearchBox from './SearchBox.vue'
import ThingPage from './ThingPage.vue'
import ThingRow from './ThingRow.vue'

const val = (e: Event) => (e.target as HTMLInputElement).value
const thing = computed(() => home.value.things.find(t => t.id === ui.thingId) ?? null)
const steps = computed(() => pathOf(places.value, ui.open))
const results = computed(() => searchHome(home.value, places.value, ui.query))
const lost = computed(() => home.value.things.filter(t => !t.at))
const lent = computed(() => home.value.things.filter(openLoan))
const rooms = computed(() => floorsSorted.value.map(f => ({
  floor: f,
  rooms: f.rooms.map(r => { const furniture = f.furniture.filter(x => places.value.furniture.get(x.id)?.room?.id === r.id); return { room: r, furniture, n: countIn(home.value, 'room', r.id) + furniture.reduce((n, x) => n + countIn(home.value, 'furniture', x.id), 0) } }),
  loose: f.furniture.filter(x => !places.value.furniture.get(x.id)?.room),
})))
const place = computed(() => (ui.open?.t === 'place' ? home.value.places.find(p => p.id === ui.open!.id) ?? null : null))
const furniture = computed(() => (ui.open?.t === 'furniture' ? places.value.furniture.get(ui.open.id)?.item ?? null : null))
const room = computed(() => (ui.open?.t === 'room' ? rooms.value.flatMap(f => f.rooms).find(r => r.room.id === ui.open!.id) ?? null : null))
const kids = computed(() => (ui.open ? childPlaces(home.value, ui.open.t, ui.open.id) : []))
const here = computed(() => (ui.open ? thingsAt(home.value, ui.open.t, ui.open.id) : []))
const holderH = computed(() => { const p = place.value; return p?.parent.t === 'furniture' })

const fresh = ref('')
function add() {
  const n = fresh.value.trim()
  if (!n) return
  edit(h => h.things.push({ id: uid(), name: n, qty: 1, at: ui.open ? { ...ui.open } : null, tags: [], note: '', photos: [], loans: [] }))
  fresh.value = ''
}
function addPlace(kind: PlaceKind) {
  const at = ui.open
  if (!at) return
  const k = PLACE_KINDS.find(x => x.kind === kind)!
  const same = kids.value.filter(p => p.kind === kind).length + 1
  edit(h => h.places.push({ id: uid(), kind, name: `${name(k)} ${same}`, parent: { ...at }, col: kids.value.at(-1)?.col ?? 0, height: null, order: Math.max(-1, ...kids.value.map(p => p.order)) + 1, photos: [] }))
}
function shift(by: -1 | 1) {
  const p = place.value
  if (!p) return
  edit(h => {
    const list = childPlaces(h, p.parent.t, p.parent.id).filter(x => x.col === p.col), i = list.indexOf(list.find(x => x.id === p.id)!), j = i + by
    if (!list[j]) return
    ;[list[i], list[j]] = [list[j], list[i]]
    list.forEach((x, k) => { x.order = k })
  })
}
const back = () => {
  if (thing.value) { ui.thingId = null; return }
  if (ui.query) { ui.query = ''; return }
  if (ui.lent) { ui.lent = false; return }
  const up = steps.value.filter(s => s.t !== 'floor').at(-2)
  ui.open = up ? ({ t: up.t, id: up.id } as Parent) : null
}
const openFound = (f: (typeof results.value)[number]) => { if (f.type === 'thing') ui.thingId = f.id; else openParent({ t: f.type, id: f.id }) }
const title = computed(() => thing.value?.name ?? (ui.query ? tr('Resultados', 'Results') : ui.lent ? tr('Emprestadas', 'Lent things') : steps.value.at(-1)?.name ?? tr('Onde estão as coisas', 'Where things are')))
const symbol = (k: string, w: number, d: number) => ({ ...planSymbol(k, w, d), s: 40 / Math.max(w, d) })
/** Decided once for each piece of furniture, so that the section stays open while parts are added. */
const divide = ref(false)
watch(() => furniture.value?.id, id => { divide.value = !!id && !kids.value.length }, { immediate: true })
</script>
<template>
  <div class="things">
    <nav v-if="!ui.phone" class="tree" :aria-label="tr('Lugares', 'Places')">
      <button class="bare all" :class="{ on: !ui.open && !ui.lent }" @click="ui.open = null; ui.lent = false; ui.query = ''; ui.thingId = null">{{ tr('Toda a casa', 'The whole home') }}</button>
      <button class="bare all" :class="{ on: ui.lent }" @click="ui.lent = true; ui.open = null; ui.query = ''; ui.thingId = null">{{ tr('Emprestadas', 'Lent things') }} ({{ lent.length }})</button>
      <template v-for="f in rooms" :key="f.floor.id"><h3>{{ f.floor.name }}</h3>
        <ul><PlaceTree v-for="r in f.rooms" :key="r.room.id" :at="{ t: 'room', id: r.room.id }" :name="r.room.name" :furniture="r.furniture.filter(x => furnitureKind(x.kind).storage)" :level="0" /></ul></template>
      <p class="small muted">{{ tr('Arraste uma coisa ou um lugar para cá para mudar de lugar.', 'Drag a thing or a place here to move it.') }}</p>
    </nav>
    <section class="page">
      <SearchBox v-if="ui.phone" />
      <header class="row"><button v-if="thing || ui.query || ui.open || ui.lent" class="bare" :aria-label="tr('Voltar', 'Back')" @click="back"><Icon name="back" /></button><h1 class="grow">{{ title }}</h1></header>

      <ThingPage v-if="thing" :key="thing.id" :thing="thing" />

      <template v-else-if="ui.query">
        <div v-if="results.length" class="list">
          <template v-for="f in results" :key="f.id">
            <ThingRow v-if="f.thing" :thing="f.thing" path />
            <button v-else class="bare hit" @click="openFound(f)"><Icon :name="f.type === 'room' ? 'room' : 'furniture'" /><span><b>{{ f.name }}</b><span class="path">{{ pathText(f.path) }}</span></span></button>
          </template>
        </div>
        <p v-else class="muted">{{ tr(`Nada com “${ui.query}”. Tente outra palavra, ou procure por etiqueta ou lugar.`, `Nothing for “${ui.query}”. Try another word, a tag or a place.`) }}</p>
      </template>

      <template v-else-if="ui.lent"><div class="list"><ThingRow v-for="t in lent" :key="t.id" :thing="t" path /></div><p v-if="!lent.length" class="muted">{{ tr('Nada emprestado. Abra uma coisa para anotar um empréstimo.', 'Nothing is lent. Open a thing to record a loan.') }}</p></template>

      <template v-else-if="!ui.open">
        <button v-if="ui.phone" class="lentbtn" @click="ui.lent = true"><span class="row"><Icon name="lend" />{{ tr('Emprestadas', 'Lent things') }} ({{ lent.length }})</span></button>
        <p v-if="!home.floors.some(f => f.rooms.length)" class="muted">{{ tr('Desenhe um cômodo na Planta. Depois guarde as coisas nele.', 'Draw a room in the Plan. Then store things in it.') }}</p>
        <template v-for="f in rooms" :key="f.floor.id"><h2 v-if="rooms.length > 1 && f.rooms.length">{{ f.floor.name }}</h2>
          <div class="tiles"><button v-for="r in f.rooms" :key="r.room.id" class="tile" @click="openParent({ t: 'room', id: r.room.id })" @dragover.prevent @drop.prevent="dropped({ t: 'room', id: r.room.id })"><b>{{ r.room.name }}</b><span class="muted small">{{ r.n === 1 ? tr('1 coisa', '1 thing') : tr(`${r.n} coisas`, `${r.n} things`) }}</span></button></div></template>
        <template v-if="lost.length"><h2>{{ tr('Sem lugar', 'No place') }}</h2><div class="list"><ThingRow v-for="t in lost" :key="t.id" :thing="t" /></div></template>
      </template>

      <template v-else>
        <p class="crumbs"><template v-for="(s, i) in steps" :key="s.id"><span v-if="i" aria-hidden="true"> &gt; </span><button v-if="s.t !== 'floor' && i < steps.length - 1" class="link" @click="openParent({ t: s.t, id: s.id })" @dragover.prevent @drop.prevent="dropped({ t: s.t, id: s.id })">{{ s.name }}</button><span v-else>{{ s.name }}</span></template></p>
        <div class="row wrap"><button @click="flyTo(ui.open)"><span class="row"><Icon name="space" />{{ tr('Mostrar em 3D', 'Show in 3D') }}</span></button><button v-if="furniture" @click="ui.floorId = places.furniture.get(furniture.id)!.floor.id; ui.view = 'plan'; ui.tool = 'select'; select('furniture', furniture.id)">{{ tr('Medidas e cor', 'Size and colour') }}</button><button v-if="place" @click="ui.moving = { type: 'place', id: place.id }"><span class="row"><Icon name="move" />{{ tr('Mudar de lugar', 'Move') }}</span></button></div>

        <div v-if="room" class="tiles"><button v-for="x in room.furniture" :key="x.id" class="tile furn" @click="openParent({ t: 'furniture', id: x.id })" @dragover.prevent @drop.prevent="dropped({ t: 'furniture', id: x.id })">
          <svg width="48" height="48" viewBox="-24 -24 48 48"><g :transform="`scale(${symbol(x.kind, x.w, x.d).s})`" stroke="#4b4334" :stroke-width="1.3 / symbol(x.kind, x.w, x.d).s"><path :d="symbol(x.kind, x.w, x.d).body" :fill="FILLS[x.color % FILLS.length]" /><path :d="symbol(x.kind, x.w, x.d).soft" fill="none" opacity=".6" /></g></svg>
          <span><b>{{ x.name }}</b><br /><span class="muted small">{{ countIn(home, 'furniture', x.id) || '' }}</span></span></button></div>

        <FurnitureFront v-if="furniture && (kids.length || furnitureKind(furniture.kind).storage)" :item="furniture" @open="openParent" />

        <div v-if="!furniture && kids.length" class="tiles"><button v-for="p in kids" :key="p.id" class="tile" @click="openParent({ t: 'place', id: p.id })" @dragover.prevent @drop.prevent="dropped({ t: 'place', id: p.id })"><b>{{ p.name }}</b><span class="muted small">{{ countIn(home, 'place', p.id) || '' }}</span></button></div>

        <div class="list">
          <ThingRow v-for="t in here" :key="t.id" :thing="t" />
          <form class="row add" @submit.prevent="add"><input v-model="fresh" :placeholder="tr('Guardar aqui: nome da coisa', 'Store here: name of the thing')" :aria-label="tr('Nome da coisa nova', 'Name of the new thing')" @keydown.stop /><button class="main" :disabled="!fresh.trim()">{{ tr('Guardar', 'Store') }}</button></form>
        </div>

        <CareLink v-if="furniture" :at="{ t: 'furniture', id: furniture.id }" :name="furniture.name" />

        <details :key="furniture?.id ?? place?.id" :open="divide"><summary>{{ furniture ? tr('Dividir por dentro', 'Divide the inside') : tr('Criar um lugar aqui dentro', 'Make a place in here') }}</summary>
          <div class="row wrap" style="padding-top: 8px"><button v-for="k in PLACE_KINDS.filter(k => furniture || k.kind === 'box' || ((k.kind === 'drawer' || k.kind === 'shelf') && !room))" :key="k.kind" @click="addPlace(k.kind)">+ {{ name(k) }}</button></div></details>

        <details v-if="place" :key="place.id"><summary>{{ tr('Editar este lugar', 'Edit this place') }}</summary>
          <div class="stack" style="padding-top: 8px">
            <div class="two"><label><span>{{ tr('Nome', 'Name') }}</span><input :value="place.name" @change="e => edit(() => { place!.name = val(e) || place!.name })" @keydown.stop /></label>
              <label><span>{{ tr('Tipo', 'Kind') }}</span><select :value="place.kind" @change="e => edit(() => { place!.kind = val(e) as PlaceKind })"><option v-for="k in PLACE_KINDS" :key="k.kind" :value="k.kind">{{ name(k) }}</option></select></label></div>
            <template v-if="holderH"><div class="two"><NumField :label="tr('Coluna', 'Column')" :value="place.col + 1" unit="" plain :min="1" :max="20" @change="v => edit(() => { place!.col = Math.round(v) - 1 })" /><NumField :label="tr('Altura', 'Height')" :value="place.height" :min="1" :max="1000" :empty="tr('dividir igual', 'share')" @change="v => edit(() => { place!.height = v })" @clear="edit(() => { place!.height = null })" /></div></template>
            <div class="row"><button class="grow" @click="shift(-1)">{{ holderH ? tr('Subir', 'Up') : tr('Antes', 'Before') }}</button><button class="grow" @click="shift(1)">{{ holderH ? tr('Descer', 'Down') : tr('Depois', 'After') }}</button></div>
            <Photos :ids="place.photos" />
            <button class="danger" @click="deletePlace(place.id)">{{ tr('Remover este lugar', 'Remove this place') }}</button>
          </div></details>
      </template>
    </section>
    <MovePicker />
  </div>
</template>
<style scoped>
.things { display: grid; grid-template-columns: 290px 1fr; height: 100%; } .tree { border-right: 1px solid var(--line); background: var(--paper); overflow: auto; padding: 12px; } .tree ul { list-style: none; margin: 0 0 10px; padding: 0; } .tree h3 { margin: 12px 0 4px; } .all { display: block; width: 100%; text-align: left; } .all.on { background: var(--green2); color: var(--ink); border-color: transparent; font-weight: 600; }
.page { overflow: auto; padding: 18px 24px 60px; display: flex; flex-direction: column; gap: 14px; } .page > * { max-width: 640px; width: 100%; flex: none; } h1 { font-size: 26px; } .page h2 { font-size: 17px; }
.tiles { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 8px; } .tile { text-align: left; padding: 12px; min-height: 62px; display: flex; flex-direction: column; } .furn { flex-direction: row; align-items: center; gap: 10px; line-height: 1.25; } .furn svg { flex: none; }
.list { border: 1px solid var(--line); border-radius: 6px; overflow: hidden; background: var(--paper); } .add { padding: 8px; } .crumbs { color: var(--ink2); } .crumbs .link { display: inline; }
.hit { display: flex; gap: 10px; align-items: center; width: 100%; text-align: left; border-radius: 0; border-bottom: 1px solid var(--line2); padding: 9px 10px; } .path { display: block; font-size: 13.5px; color: var(--ink2); }
summary { cursor: pointer; color: var(--green); padding: 6px 0; }
@media (max-width: 760px) { .things { grid-template-columns: 1fr; } .page { padding: 10px 12px 40px; gap: 12px; } h1 { font-size: 22px; } .tiles { grid-template-columns: 1fr 1fr; } }
</style>
