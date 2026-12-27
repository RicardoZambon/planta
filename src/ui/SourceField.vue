<script setup lang="ts">
import type { How, Source } from '../core/types'
import { MARGIN } from '../core/drill'
import { edit, tr } from './app'
import { HOWS } from './words'
defineProps<{ source: Source }>()
</script>
<template>
  <div class="stack" style="gap: 6px">
    <label><span>{{ tr('Como você sabe?', 'How do you know?') }}</span>
      <select :value="source.how" @change="e => edit(() => { source.how = (e.target as HTMLSelectElement).value as How })">
        <option v-for="h in HOWS" :key="h.how" :value="h.how">{{ tr(h.pt, h.en) }}</option>
      </select>
    </label>
    <p class="small muted">{{ tr(`A furadeira avisa a até ${MARGIN[source.how]} cm daqui.`, `The drill check warns up to ${MARGIN[source.how]} cm from here.`) }}</p>
    <input :value="source.note" :placeholder="tr('Observação: quem mediu, quando…', 'Note: who measured, when…')" :aria-label="tr('Observação', 'Note')" @change="e => edit(() => { source.note = (e.target as HTMLInputElement).value })" @keydown.stop />
  </div>
</template>
