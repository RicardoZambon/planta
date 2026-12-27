<script setup lang="ts">
import { computed } from 'vue'
import type { PointKind, RouteKind } from '../core/types'
import { layerOf } from '../core/catalog'
import { ui } from './app'

/** The sign of a layer or of a point. The shape and the letter say what it is, not only the colour. It is about 20 units wide. */
const props = defineProps<{ layer: RouteKind; point?: PointKind | null; on?: boolean }>()
const l = computed(() => layerOf(props.layer))
const SHAPES = {
  drop: 'M0 -11C5 -5 8 -1 8 3A8 8 0 0 1 -8 3C-8 -1 -5 -5 0 -11Z', flame: 'M0 -11C2 -6 9 -4 8 3A8 8 0 0 1 -8 3C-8 -1 -5 -2 -5 -7C-2 -6 -1 -8 0 -11Z',
  square: 'M-8 -8H8V8H-8Z', hex: 'M-9 0L-4.5 -8.5H4.5L9 0L4.5 8.5H-4.5Z', bolt: 'M-8 -5L0 -9.5L8 -5V5L0 9.5L-8 5Z', diamond: 'M0 -10.5L10.5 0L0 10.5L-10.5 0Z',
  star: 'M0 -10L3 -5L9 -5L6 0L9 5L3 5L0 10L-3 5L-9 5L-6 0L-9 -5L-3 -5Z',
}
const POINT: Record<PointKind, string> = {
  socket: 'M-9 0A9 9 0 0 1 9 0ZM0 -9V-13M-5 4H5', switch: 'M0 0A5 5 0 1 0 0.01 0M3.5 1L10 -9L6 -11', box4x2: 'M-5 -9H5V9H-5Z', box4x4: 'M-9 -9H9V9H-9ZM-9 -9L9 9M9 -9L-9 9',
  light: 'M0 -9A9 9 0 1 0 0.01 -9M-6.4 -6.4L6.4 6.4M6.4 -6.4L-6.4 6.4', panel: 'M-11 -7H11V7H-11ZM-11 7L11 -7', tap: 'M0 -10C5 -4 7 -1 7 3A7 7 0 0 1 -7 3C-7 -1 -5 -4 0 -10Z',
  valve: 'M-10 -7L10 7V-7L-10 7ZM0 0V-10M-5 -10H5', drain: 'M0 -9A9 9 0 1 0 0.01 -9M-6 -3H6M-7 1H7M-5 5H5', sewagePoint: 'M0 -9A9 9 0 1 0 0.01 -9M0 -4A4 4 0 1 0 0.01 -4', gasPoint: 'M-9 0L-4.5 -8.5H4.5L9 0L4.5 8.5H-4.5ZM3 -3A4 4 0 1 0 3 3V0H0',
  netSocket: 'M-9 7V-7H9V7ZM-4 7V1H4V7', acPoint: 'M-12 -6H12V5H-12ZM-8 1H8M-6 9L-4 5M1 9L3 5',
}
</script>
<template>
  <g>
    <template v-if="point"><path :d="POINT[point]" :fill="on ? 'var(--tape)' : '#fff'" :stroke="l.color" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" /></template>
    <template v-else>
      <path :d="SHAPES[l.shape]" :fill="l.color" stroke="#fff" stroke-width="1.2" />
      <text y="3.6" text-anchor="middle" fill="#fff" font-size="10.5" font-weight="700" font-family="var(--num)">{{ ui.lang === 'pt' ? l.pt1 : l.en1 }}</text>
    </template>
  </g>
</template>
