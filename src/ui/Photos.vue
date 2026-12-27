<script setup lang="ts">
import { ref } from 'vue'
import { addPhoto, commit, photoUrl, tr, ui } from './app'
import Icon from './Icon.vue'

const props = defineProps<{ ids: string[]; label?: string }>()
const busy = ref(false)
async function add(e: Event) {
  const input = e.target as HTMLInputElement
  const files = [...(input.files ?? [])]
  input.value = ''
  busy.value = true
  for (const f of files) { const p = await addPhoto(f); if (p) props.ids.push(p.id) }
  busy.value = false
  commit()
}
const show = (i: number) => { ui.photo = { ids: props.ids, at: i } }
</script>
<template>
  <div>
    <span class="label">{{ label ?? tr('Fotos', 'Photos') }}</span>
    <div class="list">
      <button v-for="(id, i) in ids" :key="id" class="pic" :aria-label="tr('Abrir foto', 'Open photo')" @click="show(i)">
        <img v-if="photoUrl(id) && photoUrl(id) !== 'missing'" :src="photoUrl(id)" alt="" />
        <span v-else-if="photoUrl(id) === 'missing'" class="small">{{ tr('Sem arquivo', 'No file') }}</span>
      </button>
      <label class="add"><Icon name="camera" /><span>{{ busy ? '…' : tr('Foto', 'Photo') }}</span><input type="file" accept="image/*" multiple @change="add" /></label>
    </div>
  </div>
</template>
<style scoped>
.list { display: flex; flex-wrap: wrap; gap: 6px; }
.pic { width: 68px; height: 68px; padding: 0; overflow: hidden; border-radius: 3px; }
.pic img { width: 100%; height: 100%; object-fit: cover; display: block; }
.add { width: 68px; height: 68px; border: 1.5px dashed #9db3aa; border-radius: 3px; display: flex; flex-direction: column; align-items: center; justify-content: center; cursor: pointer; position: relative; color: var(--green); }
.add span { margin: 2px 0 0; } .add input { position: absolute; inset: 0; opacity: 0; cursor: pointer; height: 100%; }
.add:focus-within { outline: 3px solid var(--tape); }
</style>
