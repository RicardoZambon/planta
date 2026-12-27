<script setup lang="ts">
import { computed, ref } from 'vue'
import { addPhoto, commit, fileName, isPdf, photoUrl, savePdf, say, tr, ui } from './app'
import Icon from './Icon.vue'

/** Photos of an element. With `docs` it also takes PDF files. */
const props = defineProps<{ ids: string[]; label?: string; docs?: boolean }>()
const busy = ref(false)
const pictures = computed(() => props.ids.filter(id => !isPdf(id)))
const papers = computed(() => props.ids.filter(isPdf))
async function add(e: Event) {
  const input = e.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  busy.value = true
  // Letters on a paper need more pixels than a wall.
  for (const f of files) { const p = await addPhoto(f, props.docs ? 2000 : 1600); if (p) { props.ids.push(p.id); commit() } }
  busy.value = false
}
const show = (id: string) => { ui.photo = { ids: props.ids, at: props.ids.indexOf(id) } }
function drop(id: string) { props.ids.splice(props.ids.indexOf(id), 1); commit(); say(tr('Arquivo removido.', 'File removed.'), true) }
</script>
<template>
  <div>
    <span class="label">{{ label ?? tr('Fotos', 'Photos') }}</span>
    <div class="list">
      <button v-for="id in pictures" :key="id" class="pic" :aria-label="tr('Abrir foto', 'Open photo')" @click="show(id)">
        <img v-if="photoUrl(id) && photoUrl(id) !== 'missing'" :src="photoUrl(id)" alt="" />
        <span v-else-if="photoUrl(id) === 'missing'" class="small">{{ tr('Sem arquivo', 'No file') }}</span>
      </button>
      <label class="add"><Icon name="camera" /><span>{{ busy ? '…' : docs ? tr('Foto, PDF', 'Photo, PDF') : tr('Foto', 'Photo') }}</span><input type="file" :accept="docs ? 'image/*,application/pdf,.pdf' : 'image/*'" multiple :aria-label="docs ? tr('Adicionar foto ou PDF', 'Add a photo or a PDF') : tr('Adicionar foto', 'Add a photo')" @change="add" /></label>
    </div>
    <div v-for="id in papers" :key="id" class="row paper"><span class="grow">{{ fileName(id) }}</span><button @click="savePdf(id)">{{ tr('Baixar', 'Download') }}</button><button class="bare danger" :aria-label="tr('Remover', 'Remove') + ' ' + fileName(id)" @click="drop(id)"><Icon name="trash" /></button></div>
  </div>
</template>
<style scoped>
.list { display: flex; flex-wrap: wrap; gap: 6px; }
.pic { width: 68px; height: 68px; padding: 0; overflow: hidden; border-radius: 3px; }
.pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
.add { width: 68px; height: 68px; border: 1.5px dashed #9db3aa; border-radius: 3px; display: flex; flex-direction: column; align-items: center; justify-content: center; cursor: pointer; position: relative; color: var(--green); }
.add span { margin: 2px 0 0; font-size: 12px; } .add input { position: absolute; inset: 0; opacity: 0; cursor: pointer; height: 100%; }
.add:focus-within { outline: 3px solid var(--tape); }
.paper { margin-top: 6px; } .paper .grow { overflow-wrap: anywhere; }
</style>
