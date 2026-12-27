<script setup lang="ts">
import { computed } from 'vue'
import type { Vec } from '../core/types'
/** The tape measure of the app: a yellow band with black marks. `k` is the number of pixels per cm. */
const props = defineProps<{ a: Vec; b: Vec; k: number; text: string; thin?: boolean; pad?: number }>()
const g = computed(() => {
  const dx = props.b.x - props.a.x, dy = props.b.y - props.a.y
  let angle = (Math.atan2(dy, dx) * 180) / Math.PI
  const px = Math.hypot(dx, dy) * props.k
  let from = props.a
  if (angle > 90.1 || angle <= -89.9) { angle += 180; from = props.b }
  const step = [1, 5, 10, 50, 100].find(s => s * props.k >= 5) ?? 100
  let ticks = ''
  if (!props.thin) for (let i = 1; i * step * props.k < px && i < 600; i++) ticks += `M${i * step * props.k} -8v${i % 10 === 0 ? 7 : i % 5 === 0 ? 5 : 3}`
  const mid = props.pad ? (from === props.b ? px + props.pad : px - props.pad) / 2 : px / 2
  return { angle, px, from, ticks, mid, w: props.text.length * 7.2 + 10 }
})
</script>
<template>
  <g :transform="`translate(${g.from.x} ${g.from.y}) scale(${1 / k}) rotate(${g.angle})`">
    <template v-if="thin">
      <path :d="`M0 0H${g.px}M0 -5V5M${g.px} -5V5`" stroke="#8a7420" stroke-width="1" fill="none" />
    </template>
    <template v-else>
      <rect x="0" y="-9" :width="g.px" height="18" fill="var(--tape)" stroke="var(--tape-ink)" stroke-width=".8" />
      <path :d="g.ticks" stroke="var(--tape-ink)" stroke-width="1" />
    </template>
    <g :transform="`translate(${g.mid} 0)`">
      <rect :x="-g.w / 2" y="-9" :width="g.w" height="18" rx="2" fill="var(--tape)" />
      <text y="5" text-anchor="middle" font-family="var(--num)" font-size="14" fill="var(--tape-ink)">{{ text }}</text>
    </g>
  </g>
</template>
