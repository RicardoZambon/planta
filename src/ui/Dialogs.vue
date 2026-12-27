<script setup lang="ts">
import { computed, nextTick, reactive, ref, watch } from 'vue'
import type { Furniture } from '../core/types'
import { uid } from '../core/types'
import { FURNITURE, furnitureKind } from '../core/catalog'
import { removeCircuit, removeFloor } from '../core/edit'
import { fitInRoom, type FitReport } from '../core/fit'
import { acceptFile, addFloor, cm, createHome, deleteHome, download, edit, faces, floor, floorsSorted, home, homes, name, problemText, readFile, refreshHomes, say, select, selected, setLang, switchHome, tr, ui } from './app'
import Icon from './Icon.vue'
import NumField from './NumField.vue'

const box = ref<HTMLDialogElement>()
watch(() => ui.dialog, async d => {
  await nextTick()
  if (d && !box.value?.open) box.value?.showModal()
  if (d === 'homes') { sure.value = ''; pending.value = null; void refreshHomes() }
  if (d === 'fit') startFit()
})
const close = () => { ui.dialog = null }
const val = (e: Event) => (e.target as HTMLInputElement).value

// Homes
const sure = ref('')
const pending = ref<ReturnType<typeof readFile> | null>(null)
async function load(e: Event) {
  const input = e.target as HTMLInputElement, f = input.files?.[0]
  if (!f) return
  try {
    const data = readFile(await f.text())
    if (homes.value.some(h => h.id === data.home.id)) pending.value = data
    else await accept(data, false)
  } catch (x) { say(problemText(x)) }
  input.value = ''
}
async function accept(data: ReturnType<typeof readFile>, copy: boolean) {
  if (!(await acceptFile(data, copy))) return
  pending.value = null
  close()
  say(tr(`Casa aberta: ${home.value.things.length} coisas, ${data.photos.size} fotos.`, `Home opened: ${home.value.things.length} things, ${data.photos.size} photos.`))
}
const make = async (k: 'empty' | 'demo') => { if (!(await createHome(k))) return; close(); ui.view = 'plan'; if (k === 'empty') ui.tool = 'room' }

// Does it fit?
const fit = reactive({ room: '', kind: 'wardrobe', w: 180, d: 60, h: 220, name: '', from: '' })
const report = ref<FitReport | null>(null)
function startFit() {
  const s = selected.value
  report.value = null
  fit.from = ''
  if (s?.type === 'furniture') { const f = s.item; Object.assign(fit, { kind: f.kind, w: f.w, d: f.d, h: f.h, name: f.name, from: f.id }) }
  const here = s?.type === 'room' ? s.item.id : ''
  fit.room = here || (faces.value.find(f => f.room)?.room?.id ?? '')
}
function kind(k: string) { const f = furnitureKind(k); Object.assign(fit, { kind: k, w: f.w, d: f.d, h: f.h, name: name(f), from: '' }); report.value = null }
const fitFace = computed(() => faces.value.find(f => f.room?.id === fit.room) ?? null)
function check() { if (fitFace.value) report.value = fitInRoom(floor.value, fitFace.value, fit, fit.from) }
watch(() => [fit.room, fit.w, fit.d, fit.h], () => { report.value = null })
function place() {
  const at = report.value?.spot
  if (!at) return
  edit(() => {
    const old = floor.value.furniture.find(f => f.id === fit.from)
    if (old) { Object.assign(old, at); select('furniture', old.id); return }
    const k = furnitureKind(fit.kind)
    const f: Furniture = { id: uid(), kind: fit.kind, name: fit.name || name(k), ...at, z: 0, w: fit.w, d: fit.d, h: fit.h, color: k.color, photos: [], note: '' }
    floor.value.furniture.push(f); select('furniture', f.id)
  })
  ui.view = 'plan'
  close()
}
const verdict = computed(() => {
  const r = report.value
  if (!r) return null
  if (r.tooTall) return { ok: false, text: tr(`Não cabe. O teto tem ${cm(floor.value.height)} e o móvel tem ${cm(fit.h)}.`, `It does not fit. The ceiling is ${cm(floor.value.height)} and the furniture is ${cm(fit.h)}.`) }
  return {
    wall: { ok: true, text: tr('Cabe, encostado na parede, sem bater em móveis nem portas.', 'It fits against a wall, clear of furniture and doors.') },
    open: { ok: true, text: tr('Cabe só longe das paredes. Nenhuma parede tem espaço livre para ele.', 'It fits only away from the walls. No wall has free space for it.') },
    moved: { ok: false, text: tr('Hoje não cabe. Cabe se você tirar ou mudar algum móvel.', 'It does not fit now. It fits if you take out or move some furniture.') },
    no: { ok: false, text: tr(`Não cabe. A maior parede tem ${cm(r.longestWall)}.`, `It does not fit. The longest wall has ${cm(r.longestWall)}.`) },
  }[r.result]
})
const dropFloor = () => { edit(h => removeFloor(h, floor.value.id)); ui.floorId = home.value.floors[0].id; ui.sel = null; say(tr('Andar removido.', 'Floor removed.'), true) }
</script>
<template>
  <dialog v-if="ui.dialog" ref="box" @close="close" @click="e => { if (e.target === box) close() }" @keydown.stop>
    <div class="stack in">
      <template v-if="ui.dialog === 'homes'">
        <header class="row"><h2 class="grow">{{ tr('Sua casa', 'Your home') }}</h2><button class="bare" :aria-label="tr('Fechar', 'Close')" @click="close"><Icon name="close" /></button></header>
        <label><span>{{ tr('Nome', 'Name') }}</span><input :value="home.name" @change="e => edit(h => { h.name = val(e) })" /></label>
        <div class="row wrap"><button class="main grow" @click="download">{{ tr('Exportar em um arquivo', 'Export to one file') }}</button>
          <label class="file grow">{{ tr('Importar arquivo', 'Import a file') }}<input type="file" accept=".json,application/json" @change="load" /></label></div>
        <p class="small muted">{{ tr('O arquivo leva tudo, inclusive as fotos. Guarde uma cópia fora deste aparelho.', 'The file holds everything, photos included. Keep a copy outside this device.') }}</p>
        <div v-if="pending" class="warn stack"><p>{{ tr(`“${pending.home.name}” já existe aqui. O que fazer?`, `“${pending.home.name}” is already here. What do you want?`) }}</p><div class="row wrap"><button @click="accept(pending, false)">{{ tr('Substituir a que está aqui', 'Replace the one here') }}</button><button @click="accept(pending, true)">{{ tr('Guardar as duas', 'Keep both') }}</button></div></div>
        <hr />
        <h3>{{ tr('Casas neste aparelho', 'Homes on this device') }}</h3>
        <div v-for="h in homes" :key="h.id" class="row">
          <button class="grow" style="text-align: left" :class="{ on: h.id === home.id }" @click="switchHome(h.id)">{{ h.id === home.id ? home.name : h.name }}</button>
          <button v-if="sure !== h.id" class="bare danger" :aria-label="tr('Apagar', 'Delete') + ' ' + h.name" @click="sure = h.id"><Icon name="trash" /></button>
          <button v-else class="danger" @click="deleteHome(h.id); sure = ''">{{ tr('Apagar para sempre', 'Delete forever') }}</button>
        </div>
        <div class="row wrap"><button class="grow" @click="make('empty')">{{ tr('Nova casa vazia', 'New empty home') }}</button><button class="grow" @click="make('demo')">{{ tr('Casa de exemplo', 'Example home') }}</button></div>
        <hr />
        <div class="row"><span class="grow">{{ tr('Idioma', 'Language') }}</span><div class="seg"><button :class="{ on: ui.lang === 'pt' }" @click="setLang('pt')">Português</button><button :class="{ on: ui.lang === 'en' }" @click="setLang('en')">English</button></div></div>
      </template>

      <template v-if="ui.dialog === 'floors'">
        <header class="row"><h2 class="grow">{{ tr('Andares', 'Floors') }}</h2><button class="bare" :aria-label="tr('Fechar', 'Close')" @click="close"><Icon name="close" /></button></header>
        <button v-for="f in [...floorsSorted].reverse()" :key="f.id" :class="{ on: f.id === floor.id }" @click="ui.floorId = f.id; ui.sel = null; ui.wallId = ''; ui.drill = null; close()">{{ f.name }}</button>
        <div class="row"><button class="grow" @click="addFloor(true); close()">{{ tr('Novo andar acima', 'New floor above') }}</button><button class="grow" @click="addFloor(false); close()">{{ tr('Novo andar abaixo', 'New floor below') }}</button></div>
        <button v-if="floorsSorted.length > 1" class="danger" @click="dropFloor">{{ tr(`Remover ${floor.name}`, `Remove ${floor.name}`) }}</button>
      </template>

      <template v-if="ui.dialog === 'circuits'">
        <header class="row"><h2 class="grow">{{ tr('Circuitos do quadro de luz', 'Circuits of the electrical panel') }}</h2><button class="bare" :aria-label="tr('Fechar', 'Close')" @click="close"><Icon name="close" /></button></header>
        <p v-if="!home.circuits.length" class="muted">{{ tr('Cadastre cada disjuntor. A furadeira dirá qual desligar.', 'Add each breaker. The drill check then says which one to turn off.') }}</p>
        <div v-for="c in home.circuits" :key="c.id" class="circ">
          <label><span>{{ tr('Disjuntor', 'Breaker') }}</span><input :value="c.breaker" @change="e => edit(() => { c.breaker = val(e) })" /></label>
          <label><span>{{ tr('Nome', 'Name') }}</span><input :value="c.name" @change="e => edit(() => { c.name = val(e) })" /></label>
          <NumField :label="tr('Corrente', 'Current')" unit="A" plain :value="c.amps" :min="0" empty="?" @change="v => edit(() => { c.amps = v })" @clear="edit(() => { c.amps = null })" />
          <button class="bare danger" :aria-label="tr('Remover', 'Remove')" @click="edit(h => removeCircuit(h, c.id))"><Icon name="trash" /></button>
        </div>
        <button class="main" @click="edit(h => { h.circuits.push({ id: uid(), name: tr('Novo circuito', 'New circuit'), breaker: String(h.circuits.length + 1), amps: null }) })">{{ tr('Novo circuito', 'New circuit') }}</button>
      </template>

      <template v-if="ui.dialog === 'fit'">
        <header class="row"><h2 class="grow">{{ tr('Este móvel cabe?', 'Does it fit?') }}</h2><button class="bare" :aria-label="tr('Fechar', 'Close')" @click="close"><Icon name="close" /></button></header>
        <p v-if="!faces.some(f => f.room)" class="warn">{{ tr('Desenhe primeiro um cômodo com nome.', 'First draw a room with a name.') }}</p>
        <div class="two">
          <label><span>{{ tr('Móvel', 'Furniture') }}</span><select :value="fit.kind" @change="e => kind(val(e))"><option v-for="f in FURNITURE" :key="f.kind" :value="f.kind">{{ name(f) }}</option></select></label>
          <label><span>{{ tr('Cômodo', 'Room') }}</span><select v-model="fit.room"><option v-for="f in faces.filter(f => f.room)" :key="f.room!.id" :value="f.room!.id">{{ f.room!.name }}</option></select></label>
        </div>
        <div class="three">
          <NumField :label="tr('Largura', 'Width')" :value="fit.w" :min="1" @change="v => fit.w = v" /><NumField :label="tr('Fundo', 'Depth')" :value="fit.d" :min="1" @change="v => fit.d = v" /><NumField :label="tr('Altura', 'Height')" :value="fit.h" :min="1" @change="v => fit.h = v" />
        </div>
        <button class="main" :disabled="!fitFace" @click="check">{{ tr('Conferir', 'Check') }}</button>
        <template v-if="report && verdict">
          <p class="verdict" :class="verdict.ok ? 'good' : 'bad'" role="status">{{ verdict.text }}</p>
          <p v-if="report.coversWindow" class="warn">{{ tr('Neste lugar ele cobre parte de uma janela.', 'In this place it covers part of a window.') }}</p>
          <p v-if="report.cannotTilt" class="warn">{{ tr('Ele não passa pelo teto se for levantado do chão já montado. Monte em pé.', 'It hits the ceiling if you lift it from the floor in one piece. Build it standing up.') }}</p>
          <p v-if="report.throughDoor === false" class="warn">{{ tr('Montado, ele não passa pela porta do cômodo.', 'In one piece, it does not go through the door of the room.') }}</p>
          <p v-else-if="report.throughDoor" class="small muted">{{ tr('Montado, ele passa pelo vão da porta. As curvas do caminho não foram conferidas.', 'In one piece, it goes through the door opening. Turns on the way were not checked.') }}</p>
          <button v-if="report.spot" @click="place">{{ fit.from ? tr('Mudar para este lugar', 'Move it to this place') : tr('Colocar neste lugar', 'Put it in this place') }}</button>
        </template>
      </template>
    </div>
  </dialog>
</template>
<style scoped>
dialog { border: 0; border-radius: 10px; padding: 0; width: min(480px, calc(100vw - 20px)); max-height: calc(100dvh - 24px); color: var(--ink); background: var(--paper); box-shadow: 0 12px 50px #17302a66; }
dialog::backdrop { background: #17302a80; }
.in { padding: 16px; }
.file { position: relative; border: 1px solid var(--line); border-radius: 6px; padding: 7px 12px; text-align: center; min-height: 36px; } .file input { position: absolute; inset: 0; opacity: 0; height: 100%; cursor: pointer; } .file:focus-within { outline: 3px solid var(--tape); }
.circ { display: grid; grid-template-columns: 74px 1fr 90px 40px; gap: 8px; align-items: end; } .circ button { padding: 0; display: grid; place-items: center; }
.verdict { font-size: 17px; padding: 10px 12px; } .good { background: var(--green2); border-left: 4px solid var(--green); }
</style>
