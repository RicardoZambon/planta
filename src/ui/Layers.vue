<script setup lang="ts">
import type { RouteKind } from '../core/types'
import { LAYERS } from '../core/catalog'
import { home, name, tr, ui } from './app'
import Icon from './Icon.vue'
import Sign from './Sign.vue'
const only = (k: RouteKind) => {
  const alone = LAYERS.every(l => ui.layers[l.kind] === (l.kind === k))
  for (const l of LAYERS) ui.layers[l.kind] = alone || l.kind === k
}
const all = (on: boolean) => { for (const l of LAYERS) ui.layers[l.kind] = on }
</script>
<template>
  <div class="layers">
    <div class="row"><h3 class="grow">{{ tr('Camadas', 'Layers') }}</h3><button class="bare" :aria-label="tr('Fechar', 'Close')" @click="ui.showLayers = false"><Icon name="close" /></button></div>
    <div v-for="l in LAYERS" :key="l.kind" class="row item" :class="{ off: !ui.layers[l.kind] }">
      <button class="bare grow row" :aria-pressed="ui.layers[l.kind]" @click="ui.layers[l.kind] = !ui.layers[l.kind]">
        <Icon :name="ui.layers[l.kind] ? 'eye' : 'eyeoff'" /><svg width="24" height="24" viewBox="-13 -13 26 26"><Sign :layer="l.kind" /></svg>
        <span>{{ name(l) }}</span><svg class="grow" height="6" style="min-width: 24px"><path d="M0 3H200" :stroke="l.color" stroke-width="3" :stroke-dasharray="l.dash" /></svg>
      </button>
      <button class="bare small" @click="only(l.kind)">{{ tr('só esta', 'only') }}</button>
    </div>
    <div class="row"><button class="grow" @click="all(true)">{{ tr('Todas', 'All') }}</button><button class="grow" @click="all(false)">{{ tr('Nenhuma', 'None') }}</button></div>
    <hr />
    <label class="check"><input v-model="ui.furniture" type="checkbox" /><span>{{ tr('Móveis', 'Furniture') }}</span></label>
    <label class="check"><input v-model="ui.dims" type="checkbox" /><span>{{ tr('Medidas', 'Dimensions') }}</span></label>
    <label v-if="home.circuits.length"><span>{{ tr('Destacar um circuito', 'Highlight a circuit') }}</span>
      <select :value="ui.circuit ?? ''" @change="e => ui.circuit = (e.target as HTMLSelectElement).value || null"><option value="">{{ tr('Todos', 'All') }}</option><option v-for="c in home.circuits" :key="c.id" :value="c.id">{{ c.breaker ? `${c.breaker}: ` : '' }}{{ c.name }}</option></select>
    </label>
    <button class="link" @click="ui.dialog = 'circuits'">{{ tr('Editar circuitos', 'Edit circuits') }}</button>
  </div>
</template>
<style scoped>
.layers { position: absolute; right: 12px; top: 12px; width: 290px; max-width: calc(100% - 24px); max-height: calc(100% - 24px); overflow: auto; background: var(--paper); border: 1px solid var(--line); border-radius: 8px; padding: 10px 12px; box-shadow: 0 3px 14px #17302a26; z-index: 6; display: flex; flex-direction: column; gap: 6px; }
.item { gap: 0; } .item > button { padding: 4px; min-height: 34px; } .off > button:first-child { opacity: .5; }
</style>
