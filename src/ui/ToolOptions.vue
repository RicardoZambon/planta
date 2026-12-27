<script setup lang="ts">
import { computed } from 'vue'
import type { How, PointKind, RouteKind } from '../core/types'
import { inWall } from '../core/types'
import { FURNITURE, LAYERS, POINTS, pointStyle } from '../core/catalog'
import { finishRoute, floor, home, name, say, setTool, tr, ui } from './app'
import { HOWS } from './words'
import { FILLS, planSymbol } from './symbols'
import Icon from './Icon.vue'
import NumField from './NumField.vue'
import Sign from './Sign.vue'

/** The settings of the present drawing tool. */
defineProps<{ hint: string; started?: boolean; measured?: boolean; wallView?: boolean }>()
const typed = defineModel<string>('typed', { default: '' })
const emit = defineEmits<{ use: []; stop: [] }>()
const val = (e: Event) => (e.target as HTMLSelectElement).value
const heights = computed(() => (ui.tool === 'point' ? pointStyle(ui.pointKind).heights : []))
function pickPoint(k: PointKind) {
  const s = pointStyle(k)
  ui.pointKind = k
  ui.on = s.on
  if (s.heights.length) ui.z = s.heights[0].z
  if (!ui.layers[s.layer]) ui.layers[s.layer] = true
}
function pickRoute(k: RouteKind) { finishRoute(); ui.tool = 'route'; ui.routeKind = k; ui.layers[k] = true; ui.sheet = false; ui.sel = null }
const electric = computed(() => (ui.tool === 'route' ? ui.routeKind === 'conduit' : pointStyle(ui.pointKind).layer === 'conduit'))
/** Pipes that go up or down are drawn on the wall, seen from the front. */
function fromFront() {
  const last = floor.value.routes.find(r => r.id === ui.routeId)?.points.at(-1)
  ui.wallId = last && inWall(last) ? last.wall : ''
  if (last && inWall(last)) ui.side = last.side
  ui.view = 'wall'
}
function finish() {
  finishRoute(); ui.tool = 'select'
  // On a phone the details would cover the new pipe.
  if (ui.phone && ui.sel) { ui.sheet = false; say(tr('Trajeto guardado. Toque nele para corrigir.', 'Route stored. Tap it to correct it.')) }
}
const size = (w: number, d: number) => 34 / Math.max(w, d)
</script>
<template>
  <div v-if="ui.tool !== 'select' && ui.tool !== 'drill'" class="options" @keydown.stop>
    <div v-if="ui.tool === 'furniture'" class="tiles">
      <button v-for="f in FURNITURE" :key="f.kind" :class="{ on: ui.furnitureKind === f.kind }" @click="ui.furnitureKind = f.kind">
        <svg width="38" height="38" viewBox="-19 -19 38 38"><g :transform="`scale(${size(f.w, f.d)})`" stroke="#4b4334" fill="none" :stroke-width="1.2 / size(f.w, f.d)"><path :d="planSymbol(f.kind, f.w, f.d).body" :fill="FILLS[f.color]" /><path :d="planSymbol(f.kind, f.w, f.d).soft" opacity=".7" /></g></svg>
        <span>{{ name(f) }}</span>
      </button>
    </div>
    <div v-if="ui.tool === 'point'" class="tiles">
      <button v-for="p in POINTS" :key="p.kind" :class="{ on: ui.pointKind === p.kind }" @click="pickPoint(p.kind)"><svg width="34" height="34" viewBox="-17 -17 34 34"><Sign :layer="p.layer" :point="p.kind" /></svg><span>{{ name(p) }}</span></button>
    </div>
    <div v-if="ui.tool === 'route'" class="tiles">
      <button v-for="l in LAYERS" :key="l.kind" :class="{ on: ui.routeKind === l.kind }" @click="pickRoute(l.kind)"><svg width="34" height="34" viewBox="-15 -15 30 30"><Sign :layer="l.kind" /></svg><span>{{ name(l) }}</span></button>
    </div>
    <div class="line">
      <p class="hint" aria-live="polite">{{ hint }}</p>
      <button v-if="ui.tool === 'route' && !wallView && ui.on === 'wall'" class="front" @click="fromFront">{{ tr('O cano sobe ou desce? Desenhe na parede, de frente', 'Does the pipe go up or down? Draw it on the wall, from the front') }}</button>
      <slot />
      <template v-if="ui.tool === 'room' || ui.tool === 'wall' || (ui.tool === 'scale' && measured)">
        <form class="typed" @submit.prevent="emit('use')">
          <input id="typed" v-model="typed" class="num" :placeholder="ui.tool === 'room' ? '350 x 400 cm' : ui.tool === 'scale' ? '3,2 m' : '350 cm'" :aria-label="tr('Medida exata', 'Exact measure')" autocomplete="off" @keydown.esc="emit('stop')" />
          <button class="main">{{ ui.tool === 'scale' ? tr('Usar', 'Use') : tr('Criar', 'Create') }}</button>
        </form>
        <NumField v-if="ui.tool !== 'scale'" class="w90" :label="tr('Espessura', 'Thickness')" :value="ui.thickness" :min="3" :max="100" @change="v => ui.thickness = v" />
      </template>
      <div v-if="ui.tool === 'opening'" class="seg">
        <button v-for="k in (['door', 'window', 'gap'] as const)" :key="k" :class="{ on: ui.opening === k }" @click="ui.opening = k">{{ { door: tr('Porta', 'Door'), window: tr('Janela', 'Window'), gap: tr('Vão livre', 'Opening') }[k] }}</button>
      </div>
      <template v-if="ui.tool === 'route' || ui.tool === 'point'">
        <label v-if="!wallView"><span>{{ tr('Onde', 'Where') }}</span><select :value="ui.on" @change="e => ui.on = val(e) as 'wall'"><option value="wall">{{ tr('Na parede', 'In the wall') }}</option><option value="floor">{{ tr('No piso', 'In the floor') }}</option><option value="ceiling">{{ tr('No teto', 'In the ceiling') }}</option></select></label>
        <NumField v-if="ui.on === 'wall' && !wallView" class="w90" :label="tr('Altura', 'Height')" :value="ui.z" :min="-100" :max="2000" @change="v => ui.z = v" />
        <NumField v-if="ui.on === 'wall' || wallView" class="w110" :label="tr('Profundidade', 'Depth')" :value="ui.depth" :min="0" :max="200" :empty="tr('não sei', 'unknown')" @change="v => ui.depth = v" @clear="ui.depth = null" />
        <label class="w150"><span>{{ tr('Como você sabe?', 'How do you know?') }}</span><select :value="ui.how" @change="e => ui.how = val(e) as How"><option v-for="h in HOWS" :key="h.how" :value="h.how">{{ tr(h.pt, h.en) }}</option></select></label>
        <button v-if="electric && !home.circuits.length" @click="ui.dialog = 'circuits'">{{ tr('Criar um circuito', 'Create a circuit') }}</button>
        <label v-if="electric && home.circuits.length" class="w150"><span>{{ tr('Circuito', 'Circuit') }}</span><select :value="ui.circuit ?? ''" @change="e => ui.circuit = val(e) || null"><option value="">{{ tr('Nenhum', 'None') }}</option><option v-for="c in home.circuits" :key="c.id" :value="c.id">{{ c.name }}</option></select></label>
        <div v-if="heights.length && ui.on === 'wall' && !wallView" class="usual"><span class="label">{{ tr('Alturas comuns, não são norma', 'Usual heights, not a rule') }}</span><div class="row"><button v-for="h in heights" :key="h.z" :class="{ on: ui.z === h.z }" @click="ui.z = h.z">{{ name(h) }} {{ h.z }}</button></div></div>
      </template>
      <button v-if="ui.tool === 'route' && ui.routeId" class="main" @click="finish">{{ tr('Concluir trajeto', 'Finish route') }}</button>
      <button v-else-if="started" @click="emit('stop')">{{ tr('Parar', 'Stop') }}</button>
      <button :aria-label="tr('Fechar ferramenta', 'Close tool')" class="bare x" @click="setTool(wallView ? 'drill' : 'select')"><Icon name="close" /></button>
    </div>
  </div>
</template>
<style scoped>
.options { position: absolute; left: 12px; top: 12px; max-width: calc(100% - 24px); background: var(--paper); border: 1px solid var(--line); border-radius: 8px; box-shadow: 0 3px 14px #17302a26; z-index: 5; }
.line { display: flex; gap: 10px; align-items: end; padding: 10px 12px; flex-wrap: wrap; padding-right: 48px; }
.hint { align-self: center; max-width: 330px; min-width: 160px; }
.typed { display: flex; gap: 6px; } .typed input { width: 130px; font-size: 16px; }
.front { text-align: left; font-size: 14px; } .w90 { width: 96px; } .w110 { width: 116px; } .w150 { width: 170px; }
.tiles { display: flex; overflow-x: auto; padding: 8px 8px 0; gap: 4px; scrollbar-width: thin; }
.tiles button { flex: 0 0 84px; display: flex; flex-direction: column; align-items: center; gap: 3px; padding: 6px 2px; font-size: 12px; line-height: 1.15; border-color: transparent; min-height: 74px; }
.tiles button.on { background: var(--green2); color: var(--ink); border-color: var(--green); }
.usual .row { gap: 4px; flex-wrap: wrap; } .usual button { padding: 4px 8px; }
.x { position: absolute; right: 6px; bottom: 9px; padding: 6px; }
.aside { position: relative; inset: auto; max-width: none; border: 0; box-shadow: none; border-radius: 0; }
.aside .line { flex-direction: column; align-items: stretch; padding: 0; gap: 14px; } .aside .hint { align-self: start; padding-right: 34px; font-size: 16px; } .aside .tiles + .line { margin-top: 14px; }
.aside .tiles { display: grid; grid-template-columns: repeat(3, 1fr); padding: 0; } .aside .w90, .aside .w110, .aside .w150 { width: 100%; } .aside .x { top: -6px; right: -6px; bottom: auto; } .aside .tiles ~ .line .x { display: none; }
@media (max-width: 760px) { .options { left: 8px; right: 8px; top: 8px; max-width: none; } .line { gap: 8px; padding: 8px 44px 8px 10px; } .hint { min-width: 100%; font-size: 14px; } .tiles button { flex-basis: 76px; } }
</style>
