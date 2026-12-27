<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Difference, Group } from '../core/compare'
import { usedPhotos } from '../core/file'
import { acceptFile, downloadStored, offer, tr } from './app'
import { momentText } from './dates'

const emit = defineEmits<{ cancel: [] }>()
const o = computed(() => offer.value)
const missing = computed(() => [...usedPhotos(o.value!.data.home)].filter(id => !o.value!.data.photos.has(id)).length)
const sure = ref(false), busy = ref(false)
const words = computed<Record<Group, string>>(() => ({ floors: tr('Andares', 'Floors'), walls: tr('Paredes', 'Walls'), openings: tr('Portas e janelas', 'Doors and windows'), rooms: tr('Cômodos', 'Rooms'), furniture: tr('Móveis', 'Furniture'), routes: tr('Canos e fios', 'Pipes and wires'), points: tr('Tomadas e pontos', 'Sockets and points'), circuits: tr('Circuitos', 'Circuits'), places: tr('Gavetas e lugares', 'Drawers and places'), things: tr('Coisas', 'Things'), care: tr('Garantia e manutenção', 'Warranty and maintenance') }))
const head = computed(() => ({
  fileNewer: tr('O arquivo é mais novo.', 'The file is newer.'), hereNewer: tr('A casa daqui é mais nova que o arquivo.', 'The home here is newer than the file.'),
  both: tr('As duas mudaram, cada uma de um jeito.', 'Both changed, each in its own way.'), unknown: tr('Não dá para saber qual é a mais nova.', 'It is not clear which one is newer.'),
  unreadable: tr('Esta casa já está aqui, mas esta versão do Planta não consegue lê-la.', 'This home is here, but this version of Planta cannot read it.'), same: '',
})[o.value!.relation])
const advice = computed(() => ({
  fileNewer: tr('Ele tem tudo que está aqui, e mais mudanças. Pode atualizar.', 'It has everything that is here, and more changes. You can update.'),
  hereNewer: tr('Se você trocar, perde as mudanças que só estão aqui.', 'If you replace it, you lose the changes that are only here.'),
  both: tr('O Planta não junta as duas. Guarde as duas, compare e escolha com qual continuar.', 'Planta does not merge them. Keep both, compare them, and choose which one to go on with.'),
  unknown: tr('Um dos lados vem de uma versão antiga do Planta. Veja as datas e as diferenças antes de escolher.', 'One side comes from an old version of Planta. Look at the dates and the differences before you choose.'),
  unreadable: tr('Atualize a página antes de trocar. Guardar as duas não apaga nada.', 'Update the page before you replace it. Keeping both deletes nothing.'), same: '',
})[o.value!.relation])
const listText = (l: string[]) => { const n = l.filter(Boolean); return n.length ? `${l.length} (${n.slice(0, 4).join(', ')}${n.length > 4 ? '…' : ''})` : String(l.length) }
const rows = (d: Difference) => [
  { n: d.onlyFile, text: tr('só no arquivo', 'only in the file') }, { n: d.onlyHere, text: tr('só aqui', 'only here'), lost: true }, { n: d.changed, text: tr('diferentes', 'different') },
].filter(r => r.n.length)
async function take(copy: boolean) {
  const x = o.value
  if (!x) return
  busy.value = true
  await acceptFile(x.data, copy, x.rev)
  busy.value = false; sure.value = false
}
</script>
<template>
  <div v-if="o" class="stack">
    <p class="head" :class="o.relation === 'fileNewer' ? 'good' : 'warn'"><b>{{ head }}</b> {{ advice }}</p>
    <table><tbody>
      <tr v-if="o.here"><th scope="row">{{ tr('Aqui', 'Here') }}</th><td>{{ o.here.name }}<br /><span class="small muted">{{ tr('última mudança:', 'last change:') }} {{ momentText(o.here.changed) }}</span></td></tr>
      <tr><th scope="row">{{ tr('Arquivo', 'File') }}</th><td>{{ o.data.home.name }}<br /><span class="small muted">{{ o.data.home.changed ? tr('última mudança:', 'last change:') : tr('exportado:', 'exported:') }} {{ momentText(o.data.home.changed || o.data.exported) }}</span></td></tr>
    </tbody></table>
    <p v-if="missing" class="warn">{{ tr(`${missing} foto(s) ou PDF(s) não vieram no arquivo. Os que já estão aqui continuam.`, `${missing} photo(s) or PDF(s) are not in the file. The ones that are here stay.`) }}</p>
    <section v-if="o.diff.length" class="diff"><h3>{{ tr('Diferenças', 'Differences') }}</h3>
      <div v-for="d in o.diff" :key="d.group"><b>{{ words[d.group] }}</b><p v-for="r in rows(d)" :key="r.text" class="small" :class="{ lost: r.lost }">{{ r.text }}: {{ listText(r.n) }}</p></div></section>
    <p v-else-if="o.here" class="small muted">{{ tr('Só o nome da casa ou dados das fotos são diferentes.', 'Only the name of the home or data of the photos are different.') }}</p>
    <template v-if="o.relation === 'fileNewer'"><button class="main" :disabled="busy" @click="take(false)">{{ tr('Atualizar com o arquivo', 'Update with the file') }}</button><button :disabled="busy" @click="take(true)">{{ tr('Guardar as duas', 'Keep both') }}</button></template>
    <template v-else>
      <button class="main" :disabled="busy" @click="take(true)">{{ tr('Guardar as duas', 'Keep both') }}</button>
      <button v-if="!sure" class="danger" :disabled="busy" @click="sure = true">{{ tr('Trocar a daqui pela do arquivo', 'Replace the one here with the file') }}</button>
      <div v-else class="bad stack"><p>{{ tr('A casa daqui será apagada, com as mudanças que só ela tem. Isto não pode ser desfeito.', 'The home here will be deleted, with the changes that only it has. This cannot be undone.') }}</p><div class="row wrap"><button v-if="o.here" @click="downloadStored(o.data.home.id)">{{ tr('Exportar a casa daqui antes', 'Export the home here first') }}</button><button class="danger" :disabled="busy" @click="take(false)">{{ tr('Apagar a daqui e trocar', 'Delete the one here and replace it') }}</button></div></div>
    </template>
    <button :disabled="busy" @click="emit('cancel')">{{ tr('Cancelar, não mudar nada', 'Cancel, change nothing') }}</button>
  </div>
</template>
<style scoped>
.head { padding: 10px 12px; } .good { background: var(--green2); border-left: 4px solid var(--green); }
table { border-collapse: collapse; } th { text-align: left; vertical-align: top; padding: 4px 14px 4px 0; font-weight: 600; } td { padding: 4px 0; overflow-wrap: anywhere; }
.diff { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 10px; } .diff h3 { grid-column: 1 / -1; } .lost { color: var(--brick); }
</style>
