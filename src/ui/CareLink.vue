<script setup lang="ts">
import { computed } from 'vue'
import type { CareTarget } from '../core/types'
import { dueList, today } from '../core/care'
import { careFor, careOf, tr } from './app'
import { dayText, dueText } from './dates'
import Icon from './Icon.vue'
/** The way from a thing to its warranty and tasks. */
const props = defineProps<{ at: CareTarget; name: string }>()
const care = computed(() => careOf(props.at))
const next = computed(() => (care.value ? dueList({ care: [care.value] }, today()).find(d => d.task) ?? null : null))
</script>
<template>
  <button class="care" @click="careFor(at, name)"><Icon name="care" />
    <span v-if="!care"><b>{{ tr('Garantia e manutenção', 'Warranty and maintenance') }}</b><br />{{ tr('Guardar nota, manual e prazos', 'Keep invoice, manual and due dates') }}</span>
    <span v-else><b>{{ tr('Garantia e manutenção', 'Warranty and maintenance') }}</b><template v-if="next"><br />{{ next.task!.name }}: {{ dueText(next.days) }}</template><template v-if="care.warranty"><br />{{ care.warranty < today() ? tr('Garantia acabou em', 'Warranty ended on') : tr('Garantia até', 'Warranty until') }} {{ dayText(care.warranty) }}</template></span>
  </button>
</template>
<style scoped>.care { display: flex; gap: 10px; align-items: center; text-align: left; width: 100%; font-size: 14px; }</style>
