<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Parent } from '../core/types'
import { childPlaces, countIn, pathOf } from '../core/places'
import { home, openParent, places, tr, ui } from './app'
import { carry, dragging, dropped } from './move'
import Icon from './Icon.vue'

/** One line of the tree of places, with everything below it. */
const props = defineProps<{ at: Parent; name: string; furniture?: { id: string; name: string }[]; level: number }>()
const open = ref(false), over = ref(false)
const kids = computed(() => childPlaces(home.value, props.at.t, props.at.id))
const many = computed(() => kids.value.length + (props.furniture?.length ?? 0))
const here = computed(() => ui.open?.id === props.at.id)
const onWay = computed(() => pathOf(places.value, ui.open).some(s => s.id === props.at.id))
const shown = computed(() => open.value || onWay.value)
const n = computed(() => countIn(home.value, props.at.t, props.at.id) + (props.furniture ?? []).reduce((a, f) => a + countIn(home.value, 'furniture', f.id), 0))
</script>
<template>
  <li>
    <div class="node" :class="{ here, over }" :style="{ paddingLeft: `${level * 14}px` }" :draggable="at.t === 'place'" @dragstart.stop="e => carry(e, { type: 'place', id: at.id })" @dragend="dragging = null" @dragover.prevent="over = true" @dragleave="over = false" @drop.prevent="over = false; dropped(at)">
      <button class="bare tog" :style="{ visibility: many ? 'visible' : 'hidden' }" :aria-expanded="shown" :aria-label="tr('Mostrar o que há dentro', 'Show what is inside')" @click="open = !shown"><Icon :name="shown ? 'down' : 'right'" :size="13" /></button>
      <button class="bare name" @click="open = true; openParent(at)"><span>{{ name }}</span><span v-if="n" class="num">{{ n }}</span></button>
    </div>
    <ul v-if="shown && many">
      <PlaceTree v-for="f in furniture" :key="f.id" :at="{ t: 'furniture', id: f.id }" :name="f.name" :level="level + 1" />
      <PlaceTree v-for="p in kids" :key="p.id" :at="{ t: 'place', id: p.id }" :name="p.name" :level="level + 1" />
    </ul>
  </li>
</template>
<style scoped>
ul { list-style: none; margin: 0; padding: 0; } .node { display: flex; align-items: center; border-radius: 4px; } .node.here { background: var(--green2); } .node.over { background: var(--tape); }
.tog { padding: 0; width: 26px; min-height: 32px; display: grid; place-items: center; flex: none; } .name { flex: 1; min-width: 0; text-align: left; padding: 4px 8px 4px 2px; min-height: 32px; display: flex; gap: 6px; } .name span:first-child { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; } .num { color: var(--ink2); }
</style>
