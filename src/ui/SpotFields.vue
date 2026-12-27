<script setup lang="ts">
import { computed } from 'vue'
import type { Spot } from '../core/types'
import { inWall } from '../core/types'
import { cornerSpans, sToView, spanAt, viewToS } from '../core/walls'
import { edit, floor, tr, wallTitle } from './app'
import NumField from './NumField.vue'

/** The position of a point or of one corner of a route. Distances start at the visible corners of the wall. */
const props = defineProps<{ at: Spot; depth?: boolean }>()
const wall = computed(() => { const a = props.at; return inWall(a) ? floor.value.walls.find(w => w.id === a.wall) ?? null : null })
const ends = computed(() => {
  const a = props.at
  if (!wall.value || !inWall(a)) return null
  const span = spanAt(cornerSpans(floor.value, wall.value, a.side), a.s)
  if (!span) return null
  const v = [sToView(a.side, span.from), sToView(a.side, span.to)].sort((x, y) => x - y)
  return { left: v[0], right: v[1], x: sToView(a.side, a.s) }
})
const setX = (x: number) => edit(() => { const a = props.at; if (inWall(a)) a.s = viewToS(a.side, x) })
</script>
<template>
  <div class="stack" style="gap: 8px">
    <template v-if="inWall(at) && wall">
      <p class="small muted">{{ tr('Na parede:', 'In the wall:') }} {{ wallTitle(at.wall, at.side) }}</p>
      <div v-if="ends" class="two">
        <NumField :label="tr('Do canto esquerdo', 'From left corner')" :value="ends.x - ends.left" @change="v => setX(ends!.left + v)" />
        <NumField :label="tr('Do canto direito', 'From right corner')" :value="ends.right - ends.x" @change="v => setX(ends!.right - v)" />
      </div>
      <div class="two">
        <NumField :label="tr('Altura do piso', 'Above the floor')" :value="at.z" @change="v => edit(() => { at.z = v })" />
        <NumField v-if="depth !== false" :label="tr('Profundidade', 'Depth')" :value="at.depth" :min="0" :max="200" :empty="tr('não sei', 'unknown')" @change="v => edit(() => { if (inWall(at)) at.depth = v })" @clear="edit(() => { if (inWall(at)) at.depth = null })" />
      </div>
    </template>
    <div v-else-if="!inWall(at)" class="three">
      <NumField label="X" :value="at.x" @change="v => edit(() => { if (!inWall(at)) at.x = v })" />
      <NumField label="Y" :value="at.y" @change="v => edit(() => { if (!inWall(at)) at.y = v })" />
      <NumField :label="tr('Altura', 'Height')" :value="at.z" @change="v => edit(() => { at.z = v })" />
    </div>
  </div>
</template>
