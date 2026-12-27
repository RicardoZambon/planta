<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import type { Parent } from '../core/types'
import { pathOf, pathText } from '../core/places'
import { plain } from '../core/search'
import { home, places, tr, ui } from './app'
import { moveTo } from './move'
import Icon from './Icon.vue'

/** The second tap of a move: choose the new place. The last places come first. */
const box = ref<HTMLDialogElement>(), query = ref(''), recent = ref<string[]>([])
watch(() => ui.moving, async m => { query.value = ''; await nextTick(); if (m) box.value?.showModal() })
const title = computed(() => { const m = ui.moving; return m ? (m.type === 'thing' ? home.value.things : home.value.places).find(x => x.id === m.id)?.name ?? '' : '' })
const all = computed(() => {
  const ix = places.value, list: Parent[] = [
    ...home.value.places.map(p => ({ t: 'place' as const, id: p.id })), ...[...ix.furniture.keys()].map(id => ({ t: 'furniture' as const, id })), ...[...ix.rooms.keys()].map(id => ({ t: 'room' as const, id })),
  ]
  return list.map(at => ({ at, path: pathText(pathOf(ix, at)) })).sort((a, b) => a.path.localeCompare(b.path))
})
const shown = computed(() => {
  const words = plain(query.value).split(/\s+/).filter(Boolean)
  const hits = all.value.filter(x => { const p = plain(x.path); return words.every(w => p.includes(w)) })
  const rank = (id: string) => { const i = recent.value.indexOf(id); return i < 0 ? 99 : i }
  return hits.sort((a, b) => rank(a.at.id) - rank(b.at.id))
})
function choose(at: Parent) {
  if (!ui.moving) return
  recent.value = [at.id, ...recent.value.filter(x => x !== at.id)].slice(0, 5)
  moveTo(ui.moving, at)
}
</script>
<template>
  <dialog v-if="ui.moving" ref="box" @close="ui.moving = null" @click="e => { if (e.target === box) ui.moving = null }" @keydown.stop>
    <header class="row"><h2 class="grow">{{ tr(`Onde guardar ${title}?`, `Where does ${title} go?`) }}</h2><button class="bare" :aria-label="tr('Cancelar', 'Cancel')" @click="ui.moving = null"><Icon name="close" /></button></header>
    <input v-model="query" type="search" :placeholder="tr('Filtrar: gaveta, armário azul…', 'Filter: drawer, blue cabinet…')" :aria-label="tr('Filtrar lugares', 'Filter places')" />
    <div class="list"><button v-for="x in shown" :key="x.at.id" class="bare" @click="choose(x.at)">{{ x.path }}</button><p v-if="!shown.length" class="muted">{{ tr('Nenhum lugar com este nome.', 'No place with this name.') }}</p></div>
  </dialog>
</template>
<style scoped>
dialog { border: 0; border-radius: 10px; padding: 16px; width: min(480px, calc(100vw - 20px)); height: min(620px, calc(100dvh - 24px)); color: var(--ink); box-shadow: 0 12px 50px #17302a66; } dialog[open] { display: flex; flex-direction: column; gap: 12px; } dialog::backdrop { background: #17302a80; }
.list { overflow: auto; flex: 1; } .list button { display: block; width: 100%; text-align: left; border-radius: 0; border-bottom: 1px solid var(--line2); min-height: 44px; } .list button:hover { background: var(--green2); }
</style>
