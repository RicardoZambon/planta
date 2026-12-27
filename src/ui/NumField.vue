<script setup lang="ts">
import { nextTick, onMounted, ref, watch } from 'vue'
import { parseLength } from '../core/units'
import { numText, tr } from './app'

/** A length in cm. The user can also write "3,5 m" or "35 mm". */
const props = defineProps<{ label: string; value: number | null; min?: number; max?: number; empty?: string; unit?: string; plain?: boolean; focus?: boolean }>()
const input = ref<HTMLInputElement>()
onMounted(() => { if (props.focus) input.value?.focus() })
const emit = defineEmits<{ change: [v: number]; clear: []; enter: [] }>()
const text = ref('')
const wrong = ref(false)
const focused = ref(false)
const fill = () => { text.value = props.value === null ? '' : numText(props.value); wrong.value = false }
watch(() => props.value, () => { if (!focused.value) fill() }, { immediate: true })
function done() {
  focused.value = false
  if (text.value.trim() === '' && props.empty !== undefined) { if (props.value !== null) emit('clear'); wrong.value = false; return }
  const n = props.plain ? Number(text.value.replace(',', '.')) : parseLength(text.value)
  if (n === null || !Number.isFinite(n) || n < (props.min ?? -1e5) || n > (props.max ?? 1e5)) { wrong.value = true; return }
  wrong.value = false
  // Rounding on the screen must not change the stored value.
  if (props.value === null || numText(n) !== numText(props.value)) emit('change', n)
  text.value = numText(n)
  // Shows the real value again when the change was refused.
  void nextTick(() => { if (!focused.value) fill() })
}
function key(e: KeyboardEvent) {
  if (e.key === 'Enter') { (e.target as HTMLInputElement).blur(); if (!wrong.value) emit('enter') }
  if (e.key === 'Escape') { fill(); (e.target as HTMLInputElement).blur() }
  e.stopPropagation()
}
</script>
<template>
  <label>
    <span>{{ label }}</span>
    <span class="wrap" :class="{ wrong }">
      <input ref="input" v-model="text" class="num" inputmode="decimal" :placeholder="empty" :aria-invalid="wrong" @focus="focused = true; ($event.target as HTMLInputElement).select()" @blur="done" @keydown="key" />
      <i v-if="unit !== ''">{{ unit ?? 'cm' }}</i>
    </span>
    <small v-if="wrong">{{ tr('Valor inválido', 'Not a valid value') }}<template v-if="min !== undefined">, {{ tr('mínimo', 'minimum') }} {{ numText(min) }}</template></small>
  </label>
</template>
<style scoped>
.wrap { display: flex; position: relative; margin: 0; color: inherit; }
.wrap input { padding-right: 34px; font-size: 16px; }
i { position: absolute; right: 9px; top: 50%; transform: translateY(-50%); font-style: normal; font-size: 13px; color: var(--ink2); pointer-events: none; }
.wrong input { border-color: var(--brick); }
small { color: var(--brick); }
</style>
