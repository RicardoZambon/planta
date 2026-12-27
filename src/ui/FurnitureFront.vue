<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Furniture, Parent } from '../core/types'
import { childPlaces, countIn, layoutFront } from '../core/places'
import { home, tr } from './app'
import { FILLS } from './symbols'
import { dropped } from './move'

/** The front of a piece of furniture. Each place is a button. */
const props = defineProps<{ item: Furniture }>()
const emit = defineEmits<{ open: [p: Parent] }>()
const W = 340
const H = computed(() => Math.min(400, Math.max(110, (W * props.item.h) / props.item.w)))
const w = computed(() => (H.value * props.item.w) / props.item.h > W ? W : Math.max(170, (H.value * props.item.w) / props.item.h))
const cells = computed(() => layoutFront(childPlaces(home.value, 'furniture', props.item.id), props.item.h).map(c => ({
  ...c, x: c.x0 * w.value, y: c.y0 * H.value, w: (c.x1 - c.x0) * w.value, h: (c.y1 - c.y0) * H.value, n: countIn(home.value, 'place', c.place.id),
})))
const over = ref('')
const short = (s: string, px: number) => { const n = Math.max(3, Math.floor(px / 7.4)); return s.length > n ? s.slice(0, n - 1) + '…' : s }
</script>
<template>
  <svg :viewBox="`-4 -4 ${w + 8} ${H + 16}`" :style="{ width: `${w + 8}px`, maxWidth: '100%' }" class="front">
    <path :d="`M8 ${H}V${H + 9}M${w - 8} ${H}V${H + 9}`" stroke="#4b4334" stroke-width="6" />
    <rect :width="w" :height="H" rx="3" :fill="FILLS[item.color % FILLS.length]" stroke="#4b4334" stroke-width="3" />
    <g v-for="c in cells" :key="c.place.id" :transform="`translate(${c.x} ${c.y})`" role="button" tabindex="0" class="cell" :class="{ over: over === c.place.id }" :aria-label="`${c.place.name}, ${c.n} ${tr('coisas', 'things')}`"
      @click="emit('open', { t: 'place', id: c.place.id })" @keydown.enter="emit('open', { t: 'place', id: c.place.id })" @dragover.prevent="over = c.place.id" @dragleave="over = ''" @drop.prevent="over = ''; dropped({ t: 'place', id: c.place.id })">
      <rect x="3" y="3" :width="Math.max(1, c.w - 6)" :height="Math.max(1, c.h - 6)" rx="2" :fill="c.place.kind === 'shelf' ? '#fffdf6' : FILLS[item.color % FILLS.length]" stroke="#6b604b" stroke-width="1.3" />
      <path v-if="c.place.kind === 'drawer'" :d="`M${c.w / 2 - 14} ${c.h - 9}H${c.w / 2 + 14}`" stroke="#4b4334" stroke-width="3.5" stroke-linecap="round" />
      <path v-else-if="c.place.kind === 'door'" :d="`M${c.w - 11} ${c.h / 2 - 13}V${c.h / 2 + 13}`" stroke="#4b4334" stroke-width="3.5" stroke-linecap="round" />
      <path v-else-if="c.place.kind === 'shelf'" :d="`M3 ${c.h - 5}H${c.w - 3}`" stroke="#6b604b" stroke-width="5" />
      <path v-else :d="`M8 12H${c.w - 8}`" stroke="#6b604b" stroke-width="1.5" />
      <text v-if="c.h > 18" :x="c.w / 2" :y="Math.min(c.h / 2 + 2, c.h - 15) + (c.h < 34 ? 3 : 0)" text-anchor="middle">{{ short(c.place.name, c.w - 24) }}<tspan v-if="c.n" font-weight="700"> ({{ c.n }})</tspan></text>
    </g>
    <text v-if="!cells.length" :x="w / 2" :y="H / 2" text-anchor="middle">{{ tr('Sem divisões ainda', 'No parts yet') }}</text>
  </svg>
</template>
<style scoped>
.front { display: block; } text { font-family: var(--num); font-size: 14.5px; fill: var(--ink); pointer-events: none; }
.cell { cursor: pointer; } .cell:hover > rect, .cell:focus > rect { stroke: var(--green); stroke-width: 3; } .cell.over > rect { fill: var(--tape); } .cell:focus { outline: none; }
</style>
