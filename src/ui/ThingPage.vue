<script setup lang="ts">
import { computed, ref } from 'vue'
import type { Thing } from '../core/types'
import { uid } from '../core/types'
import { openLoan, pathOf } from '../core/places'
import { edit, flyTo, openParent, places, say, tr, ui } from './app'
import Icon from './Icon.vue'
import NumField from './NumField.vue'
import Photos from './Photos.vue'
const props = defineProps<{ thing: Thing }>()
const steps = computed(() => pathOf(places.value, props.thing.at))
const loan = computed(() => openLoan(props.thing))
const to = ref('')
const val = (e: Event) => (e.target as HTMLInputElement).value
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const date = (s: string) => { const [y, m, d] = s.split('-'); return d ? (ui.lang === 'pt' ? `${d}/${m}/${y}` : `${d}.${m}.${y}`) : s }
function lend() { if (!to.value.trim()) return; const name = to.value.trim(); edit(() => props.thing.loans.push({ id: uid(), to: name, since: today(), back: null })); to.value = '' }
function remove() { const id = props.thing.id; edit(h => { h.things = h.things.filter(t => t.id !== id) }); ui.thingId = null; say(tr('Coisa removida.', 'Thing removed.'), true) }
</script>
<template>
  <article class="stack">
    <div class="where">
      <p class="label">{{ tr('Está em', 'It is in') }}</p>
      <p class="way"><template v-if="steps.length"><template v-for="(s, i) in steps" :key="s.id"><span v-if="i" aria-hidden="true"> &gt; </span><button v-if="s.t !== 'floor'" class="link" @click="openParent({ t: s.t, id: s.id })">{{ s.name }}</button><span v-else>{{ s.name }}</span></template></template><template v-else>{{ tr('Sem lugar', 'No place') }}</template></p>
      <p v-if="loan" class="warn">{{ tr(`Emprestada para ${loan.to} desde ${date(loan.since)}.`, `Lent to ${loan.to} since ${date(loan.since)}.`) }}</p>
      <div class="row wrap"><button v-if="thing.at" class="main" @click="flyTo(thing.at, thing.id)"><span class="row"><Icon name="space" />{{ tr('Mostrar em 3D', 'Show in 3D') }}</span></button><button @click="ui.moving = { type: 'thing', id: thing.id }"><span class="row"><Icon name="move" />{{ tr('Mudar de lugar', 'Move') }}</span></button></div>
    </div>
    <div class="nameqty"><label><span>{{ tr('Nome', 'Name') }}</span><input :value="thing.name" @change="e => edit(() => { thing.name = val(e) || thing.name })" @keydown.stop /></label>
      <NumField :label="tr('Quantidade', 'Quantity')" :value="thing.qty" unit="" plain :min="0" @change="v => edit(() => { thing.qty = v })" /></div>
    <label><span>{{ tr('Etiquetas, separadas por vírgula', 'Tags, with commas between them') }}</span><input :value="thing.tags.join(', ')" @change="e => edit(() => { thing.tags = val(e).split(',').map(x => x.trim()).filter(Boolean) })" @keydown.stop /></label>
    <label><span>{{ tr('Observação', 'Note') }}</span><textarea :value="thing.note" @change="e => edit(() => { thing.note = val(e) })" @keydown.stop /></label>
    <Photos :ids="thing.photos" />
    <section class="stack" style="gap: 8px">
      <h3>{{ tr('Empréstimo', 'Loan') }}</h3>
      <button v-if="loan" @click="edit(() => { loan!.back = today() })">{{ tr('Voltou para casa', 'It came back') }}</button>
      <form v-else class="row" @submit.prevent="lend"><input v-model="to" :placeholder="tr('Emprestar para quem?', 'Lend it to whom?')" :aria-label="tr('Emprestar para quem?', 'Lend it to whom?')" @keydown.stop /><button :disabled="!to.trim()">{{ tr('Emprestar', 'Lend') }}</button></form>
      <p v-for="l in thing.loans.filter(l => l.back)" :key="l.id" class="small muted">{{ l.to }}: {{ date(l.since) }} – {{ date(l.back!) }}</p>
    </section>
    <button class="danger" @click="remove">{{ tr('Remover esta coisa', 'Remove this thing') }}</button>
  </article>
</template>
<style scoped>
.where { background: var(--green2); padding: 12px; border-radius: 6px; display: flex; flex-direction: column; gap: 8px; } .way { font-family: var(--num); font-size: 20px; line-height: 1.35; } .way .link { font: inherit; display: inline; }
.nameqty { display: grid; grid-template-columns: 1fr 110px; gap: 10px; }
</style>
