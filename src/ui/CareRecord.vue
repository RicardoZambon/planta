<script setup lang="ts">
import { computed, reactive, ref } from 'vue'
import type { Care, CareTask } from '../core/types'
import { uid } from '../core/types'
import { addMonths, daysBetween, isDay, lastDone, markDone, nextDue } from '../core/care'
import { edit, flyTo, hasCalendar, home, nowDay, openCare, places, say, select, tr, ui } from './app'
import { pathOf, pathText } from '../core/places'
import { dayText, dueText, everyText, kindText } from './dates'
import Icon from './Icon.vue'
import NumField from './NumField.vue'
import Photos from './Photos.vue'

const props = defineProps<{ care: Care }>()
const now = nowDay
const val = (e: Event) => (e.target as HTMLInputElement).value
const day = (e: Event) => (isDay(val(e)) ? val(e) : null)
const place = computed(() => {
  const at = props.care.at
  if (!at || at.t === 'route' || at.t === 'point') return ''
  return pathText(at.t === 'thing' ? pathOf(places.value, home.value.things.find(t => t.id === at.id)?.at ?? null) : pathOf(places.value, at as { t: 'room' | 'furniture'; id: string }))
})
function show() {
  const at = props.care.at
  if (!at) return
  if (at.t === 'thing') { ui.thingId = at.id; ui.view = 'things'; return }
  if (at.t === 'furniture' || at.t === 'room') { flyTo(at as { t: 'furniture'; id: string }); return }
  const f = home.value.floors.find(x => (at.t === 'route' ? x.routes : x.points).some(e => e.id === at.id))
  if (f) ui.floorId = f.id
  ui.view = 'plan'
  select(at.t, at.id)
}
function warrantyIn(months: number) { edit(() => { props.care.warranty = addMonths(props.care.bought ?? now.value, months) }) }

// Tasks
const ideas = computed(() => [tr('Trocar o filtro', 'Change the filter'), tr('Limpar o ar-condicionado', 'Clean the air conditioner'), tr('Limpar por dentro', 'Clean the inside'), tr('Revisão com técnico', 'Service by a technician'), tr('Conferir vazamento', 'Look for leaks'), tr('Lubrificar', 'Oil it')])
const openTask = ref('')
function addTask() {
  const t: CareTask = { id: uid(), name: '', every: 6, unit: 'month', first: addMonths(now.value, 6) }
  edit(() => props.care.tasks.push(t)); openTask.value = t.id
}
const row = (t: CareTask) => { const date = nextDue(props.care, t); return { last: lastDone(props.care, t), date, days: date ? daysBetween(now.value, date) : 0 } }
function done(t: CareTask) {
  edit(() => markDone(props.care, t, now.value))
  const n = nextDue(props.care, t)
  const again = hasCalendar() ? tr(' Baixe a agenda de novo.', ' Download the calendar again.') : ''
  say(n ? tr(`Feito. A próxima vez é em ${dayText(n)}.${again}`, `Done. The next time is ${dayText(n)}.${again}`) : tr('Feito.', 'Done.'), true)
}
function dropTask(t: CareTask) { edit(() => { props.care.tasks = props.care.tasks.filter(x => x.id !== t.id); for (const s of props.care.log) if (s.task === t.id) s.task = null }); say(tr('Tarefa removida. O histórico ficou.', 'Task removed. The history stays.'), true) }

// History
const log = computed(() => [...props.care.log].sort((a, b) => b.date.localeCompare(a.date)))
const openLog = ref('')
const fresh = reactive({ text: '' })
function addLog() { const id = uid(), text = fresh.text.trim(); if (!text) return; edit(() => props.care.log.push({ id, date: now.value, task: null, text, files: [] })); fresh.text = ''; openLog.value = id }
function remove() { const id = props.care.id; edit(h => { h.care = h.care.filter(c => c.id !== id) }); openCare(null); say(tr('Ficha removida, com os papéis dela.', 'Record removed, with its papers.'), true) }
</script>
<template>
  <article class="stack">
    <header class="row"><button class="bare" :aria-label="tr('Voltar', 'Back')" @click="openCare(null)"><Icon name="back" /></button><h1 class="grow">{{ care.name }}</h1></header>
    <div v-if="care.at" class="row wrap"><span class="grow muted">{{ place || kindText(care) }}</span><button @click="show">{{ tr('Mostrar na casa', 'Show in the home') }}</button></div>
    <p v-else class="warn">{{ tr('Isto não está mais na planta. A ficha e os papéis continuam aqui.', 'This is no longer in the plan. The record and its papers stay here.') }}</p>

    <h2>{{ tr('Tarefas', 'Tasks') }}</h2>
    <div v-for="t in care.tasks" :key="t.id" class="card" :class="{ late: row(t).date && row(t).days < 0 }">
      <div class="row wrap"><span class="grow"><b>{{ t.name || tr('Tarefa sem nome', 'Task without a name') }}</b><br /><span class="small muted">{{ everyText(t) }}<template v-if="row(t).last">, {{ tr('última vez em', 'last time on') }} {{ dayText(row(t).last!) }}</template></span></span>
        <span class="when"><template v-if="row(t).date"><b class="num">{{ dayText(row(t).date!) }}</b><br /><span class="small">{{ dueText(row(t).days) }}</span></template><b v-else>{{ tr('Feita', 'Done') }}</b></span></div>
      <div class="row wrap"><button v-if="row(t).date" class="main" @click="done(t)">{{ tr('Fiz hoje', 'Done today') }}</button><button @click="openTask = openTask === t.id ? '' : t.id">{{ openTask === t.id ? tr('Fechar', 'Close') : tr('Editar', 'Edit') }}</button></div>
      <div v-if="openTask === t.id" class="stack edit">
        <label><span>{{ tr('O que fazer', 'What to do') }}</span><input :value="t.name" list="care-ideas" @change="e => edit(() => { t.name = val(e).trim() })" @keydown.stop /></label>
        <label class="check"><input type="checkbox" :checked="t.every !== null" @change="edit(() => { t.every = t.every === null ? 6 : null })" /><span>{{ tr('Repetir', 'Repeat') }}</span></label>
        <div v-if="t.every !== null" class="two"><NumField :label="tr('A cada', 'Every')" :value="t.every" unit="" plain :min="1" :max="999" @change="v => edit(() => { t.every = Math.max(1, Math.round(v)) })" />
          <label><span>{{ tr('Período', 'Period') }}</span><select :value="t.unit" @change="e => edit(() => { t.unit = val(e) as CareTask['unit'] })"><option value="day">{{ tr('dias', 'days') }}</option><option value="month">{{ tr('meses', 'months') }}</option><option value="year">{{ tr('anos', 'years') }}</option></select></label></div>
        <label v-if="!row(t).last"><span>{{ tr('Primeira vez em', 'First time on') }}</span><input type="date" :value="t.first" @change="e => { const d = day(e); if (d) edit(() => { t.first = d }) }" @keydown.stop /></label>
        <p v-else class="small muted">{{ tr('O próximo prazo conta a partir da última vez. Para corrigir, mude a data no histórico.', 'The next date counts from the last time. To correct it, change the date in the history.') }}</p>
        <button class="danger" @click="dropTask(t)">{{ tr('Remover tarefa', 'Remove task') }}</button>
      </div>
    </div>
    <button @click="addTask">{{ tr('Nova tarefa com prazo', 'New task with a date') }}</button>
    <datalist id="care-ideas"><option v-for="i in ideas" :key="i" :value="i" /></datalist>

    <h2>{{ tr('Garantia e papéis', 'Warranty and papers') }}</h2>
    <div class="two"><label><span>{{ tr('Comprado em', 'Bought on') }}</span><input type="date" :value="care.bought ?? ''" @change="e => { const d = day(e); edit(() => { care.bought = d }) }" @keydown.stop /></label>
      <label><span>{{ tr('Garantia até', 'Warranty until') }}</span><input type="date" :value="care.warranty ?? ''" @change="e => { const d = day(e); edit(() => { care.warranty = d }) }" @keydown.stop /></label></div>
    <div v-if="care.bought && !care.warranty" class="row wrap"><span class="small muted">{{ tr('A partir da compra:', 'From the purchase:') }}</span><button v-for="m in [3, 12, 24]" :key="m" @click="warrantyIn(m)">{{ m === 3 ? tr('3 meses', '3 months') : m === 12 ? tr('1 ano', '1 year') : tr('2 anos', '2 years') }}</button></div>
    <p v-if="care.warranty && care.warranty < now" class="warn">{{ tr('A garantia já acabou.', 'The warranty has ended.') }}</p>
    <Photos :ids="care.files" docs :label="tr('Nota, manual e garantia', 'Invoice, manual and warranty')" />

    <h2>{{ tr('Histórico de serviços', 'Service history') }}</h2>
    <form class="row" @submit.prevent="addLog"><input v-model="fresh.text" :placeholder="tr('O que foi feito hoje?', 'What was done today?')" :aria-label="tr('O que foi feito', 'What was done')" @keydown.stop /><button :disabled="!fresh.text.trim()">{{ tr('Anotar', 'Add') }}</button></form>
    <div v-for="s in log" :key="s.id" class="card">
      <button class="bare line" :aria-expanded="openLog === s.id" @click="openLog = openLog === s.id ? '' : s.id"><b class="num">{{ dayText(s.date) }}</b><span class="grow">{{ s.text }}</span><span v-if="s.files.length" class="small muted">{{ s.files.length }} {{ tr('arq.', 'files') }}</span><Icon :name="openLog === s.id ? 'up' : 'down'" :size="16" /></button>
      <div v-if="openLog === s.id" class="stack edit">
        <label><span>{{ tr('Data', 'Date') }}</span><input type="date" :value="s.date" @change="e => { const d = day(e); if (d) edit(() => { s.date = d }) }" @keydown.stop /></label>
        <label><span>{{ tr('O que foi feito, por quem, quanto custou', 'What was done, by whom, at what cost') }}</span><textarea :value="s.text" @change="e => edit(() => { s.text = val(e) })" @keydown.stop /></label>
        <Photos :ids="s.files" docs :label="tr('Recibo e fotos', 'Receipt and photos')" />
        <button class="danger" @click="edit(() => { care.log = care.log.filter(x => x.id !== s.id) }); say(tr('Serviço removido.', 'Service removed.'), true)">{{ tr('Remover do histórico', 'Remove from the history') }}</button>
      </div>
    </div>

    <label><span>{{ tr('Nome da ficha', 'Name of the record') }}</span><input :value="care.name" @change="e => edit(() => { care.name = val(e).trim() || care.name })" @keydown.stop /></label>
    <label><span>{{ tr('Observação', 'Note') }}</span><textarea :value="care.note" @change="e => edit(() => { care.note = val(e) })" @keydown.stop /></label>
    <button class="danger" @click="remove">{{ tr('Remover esta ficha', 'Remove this record') }}</button>
  </article>
</template>
<style scoped>
h1 { font-size: 24px; } h2 { font-size: 17px; margin-top: 6px; }
.card { background: var(--paper); border: 1px solid var(--line); border-radius: 6px; padding: 10px 12px; display: flex; flex-direction: column; gap: 8px; } .card.late { border-left: 5px solid var(--brick); }
.when { text-align: right; } .edit { border-top: 1px solid var(--line2); padding-top: 10px; }
.line { display: flex; gap: 10px; align-items: center; text-align: left; padding: 2px 0; width: 100%; min-height: 32px; } .line .grow { overflow-wrap: anywhere; }
</style>
