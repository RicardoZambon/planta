<script setup lang="ts">
import type { Thing } from '../core/types'
import { openLoan, pathOf, pathText } from '../core/places'
import { flyTo, photoUrl, places, tr, ui } from './app'
import { carry, dragging } from './move'
import Icon from './Icon.vue'
defineProps<{ thing: Thing; path?: boolean }>()
</script>
<template>
  <div class="thing" draggable="true" @dragstart="e => carry(e, { type: 'thing', id: thing.id })" @dragend="dragging = null">
    <button class="bare open" @click="ui.thingId = thing.id">
      <img v-if="thing.photos[0] && photoUrl(thing.photos[0]) && photoUrl(thing.photos[0]) !== 'missing'" :src="photoUrl(thing.photos[0])" alt="" draggable="false" />
      <span class="grow"><b>{{ thing.name }}</b><span v-if="thing.qty !== 1" class="num qty">{{ thing.qty }}×</span>
        <span v-if="openLoan(thing)" class="lent">{{ tr('com', 'with') }} {{ openLoan(thing)!.to }}</span>
        <span v-if="path" class="path">{{ pathText(pathOf(places, thing.at)) || tr('Sem lugar', 'No place') }}</span></span>
    </button>
    <button v-if="path && thing.at" class="bare act" :aria-label="tr('Ver em 3D', 'Show in 3D')" :title="tr('Ver em 3D', 'Show in 3D')" @click="flyTo(thing.at, thing.id)"><Icon name="space" /></button>
    <button class="bare act" :aria-label="tr('Mudar de lugar', 'Move')" :title="tr('Mudar de lugar', 'Move')" @click="ui.moving = { type: 'thing', id: thing.id }"><Icon name="move" /></button>
  </div>
</template>
<style scoped>
.thing { display: flex; align-items: center; background: var(--paper); border-bottom: 1px solid var(--line2); } .thing:hover { background: #f5faf7; }
.open { flex: 1; min-width: 0; text-align: left; display: flex; gap: 10px; align-items: center; padding: 9px 10px; border-radius: 0; } .open img { width: 40px; height: 40px; object-fit: cover; border-radius: 3px; flex: none; }
.qty { color: var(--ink2); margin-left: 8px; } .path { display: block; font-size: 13.5px; color: var(--ink2); } .lent { background: var(--amber2); color: var(--amber); font-size: 13px; padding: 1px 6px; margin-left: 8px; border-radius: 2px; }
.act { padding: 0; width: 42px; height: 42px; display: grid; place-items: center; color: var(--green); flex: none; }
</style>
