<script setup lang="ts">
import { computed, ref } from 'vue'
import type { CareTarget } from '../core/types'
import { dueList, type Due } from '../core/care'
import { furnitureKind, layerOf, pointStyle } from '../core/catalog'
import { careFor, careOf, home, nowDay, name, openCare, saveCalendar, tr, ui } from './app'
import { dayText, dueText } from './dates'
import CareRecord from './CareRecord.vue'
import Icon from './Icon.vue'

const now = nowDay
const record = computed(() => home.value.care.find(c => c.id === ui.careId) ?? null)
const list = computed(() => dueList(home.value, now.value))
const groups = computed(() => {
  const tasks = list.value.filter(d => d.task)
  return [
    { key: 'late', title: tr('Vencidos', 'Late'), items: tasks.filter(d => d.days < 0) },
    { key: 'soon', title: tr('Próximos 30 dias', 'Next 30 days'), items: tasks.filter(d => d.days >= 0 && d.days <= 30) },
    { key: 'then', title: tr('Mais para a frente', 'Later'), items: tasks.filter(d => d.days > 30) },
    { key: 'warranty', title: tr('Garantias que acabam', 'Warranties that end'), items: list.value.filter(d => !d.task) },
  ].filter(g => g.items.length)
})
const label = (d: Due) => d.task?.name || (d.task ? tr('Tarefa sem nome', 'Task without a name') : d.care.name)

// A new record starts from something that is already in the home.
const pick = ref('')
const options = computed(() => {
  const free = (t: CareTarget['t'], id: string) => !careOf({ t, id })
  return [
    { t: 'furniture' as const, title: tr('Móveis e aparelhos', 'Furniture and appliances'), items: home.value.floors.flatMap(f => f.furniture).map(x => ({ id: x.id, name: x.name || name(furnitureKind(x.kind)) })) },
    { t: 'point' as const, title: tr('Pontos na parede', 'Points in the walls'), items: home.value.floors.flatMap(f => f.points).filter(x => x.name || !['socket', 'switch', 'light', 'box4x2', 'box4x4'].includes(x.kind)).map(x => ({ id: x.id, name: x.name || name(pointStyle(x.kind)) })) },
    { t: 'route' as const, title: tr('Canos e fios', 'Pipes and wires'), items: home.value.floors.flatMap(f => f.routes).map(x => ({ id: x.id, name: x.name || name(layerOf(x.kind)) })) },
    { t: 'thing' as const, title: tr('Coisas guardadas', 'Stored things'), items: home.value.things },
    { t: 'room' as const, title: tr('Cômodos', 'Rooms'), items: home.value.floors.flatMap(f => f.rooms) },
  ].map(g => ({ ...g, items: g.items.filter(x => free(g.t, x.id)).map(x => ({ id: x.id, name: x.name })).sort((a, b) => a.name.localeCompare(b.name)) })).filter(g => g.items.length)
})
function start() {
  const [t, id] = pick.value.split(' ') as [CareTarget['t'], string]
  const found = options.value.find(g => g.t === t)?.items.find(x => x.id === id)
  pick.value = ''
  if (found) careFor({ t, id }, found.name)
}
</script>
<template>
  <section class="page">
    <CareRecord v-if="record" :key="record.id" :care="record" />
    <template v-else>
      <h1>{{ tr('O que vence', 'What is due') }}</h1>
      <div class="limits"><p><b>{{ tr('O Planta não avisa sozinho.', 'Planta cannot remind you by itself.') }}</b> {{ tr('Fechado, ele não envia nenhum aviso. Leve os prazos para a agenda do celular, que avisa.', 'While it is closed, it sends no notification. Take the dates to the calendar of your phone, which does.') }}</p>
        <template v-if="list.length"><button class="main" @click="saveCalendar">{{ tr('Baixar para a agenda (.ics)', 'Download for the calendar (.ics)') }}</button>
          <p class="small">{{ tr('Abra o arquivo no celular e confirme. A agenda não fica sabendo do que você marca aqui. Baixe de novo depois de fazer uma tarefa ou mudar um prazo. Se a agenda repetir os eventos, apague os antigos.', 'Open the file on the phone and confirm. The calendar does not know what you mark here. Download it again after you do a task or change a date. If the calendar shows events twice, delete the old ones.') }}</p></template></div>

      <p v-if="!home.care.length" class="muted">{{ tr('Escolha abaixo um aparelho, um móvel ou uma coisa. Guarde nele a nota, o manual, a garantia e as tarefas que se repetem.', 'Choose an appliance, a piece of furniture or a thing below. Keep its invoice, manual, warranty and repeated tasks there.') }}</p>
      <div v-for="g in groups" :key="g.key" class="stack" style="gap: 6px"><h2>{{ g.title }}</h2>
        <div class="list"><button v-for="d in g.items" :key="d.care.id + (d.task?.id ?? '')" class="bare due" :class="g.key" @click="openCare(d.care.id)">
          <span class="grow"><b>{{ label(d) }}</b><span v-if="d.task" class="of">{{ d.care.name }}</span></span><span class="when"><b class="num">{{ dayText(d.date) }}</b><span>{{ dueText(d.days) }}</span></span></button></div></div>

      <form v-if="options.length" class="stack" style="gap: 6px" @submit.prevent="start"><h2>{{ tr('Cuidar de mais uma coisa', 'Take care of one more thing') }}</h2>
        <div class="row"><select v-model="pick" class="grow" :aria-label="tr('Escolha o que cuidar', 'Choose what to take care of')"><option value="">{{ tr('Escolha…', 'Choose…') }}</option><optgroup v-for="g in options" :key="g.t" :label="g.title"><option v-for="x in g.items" :key="x.id" :value="`${g.t} ${x.id}`">{{ x.name }}</option></optgroup></select><button class="main" :disabled="!pick">{{ tr('Abrir', 'Open') }}</button></div></form>
      <p v-else class="muted">{{ tr('Coloque um móvel na Planta ou guarde uma coisa. Depois ela aparece aqui.', 'Put furniture in the Plan or store a thing. Then you can choose it here.') }}</p>

      <div v-if="home.care.length" class="stack" style="gap: 6px"><h2>{{ tr('Tudo que tem ficha', 'Everything with a record') }}</h2>
        <div class="list"><button v-for="c in home.care" :key="c.id" class="bare due" @click="openCare(c.id)"><span class="grow"><b>{{ c.name }}</b><span v-if="!c.at" class="of">{{ tr('Não está mais na planta', 'No longer in the plan') }}</span></span><Icon name="right" /></button></div></div>
    </template>
  </section>
</template>
<style scoped>
.page { height: 100%; overflow: auto; padding: 18px 24px 60px; display: flex; flex-direction: column; gap: 16px; } .page > * { max-width: 640px; width: 100%; flex: none; } h1 { font-size: 26px; } h2 { font-size: 17px; }
.limits { border-left: 4px solid var(--ink); padding: 2px 0 2px 12px; display: flex; flex-direction: column; gap: 8px; align-items: start; }
.list { border: 1px solid var(--line); border-radius: 6px; overflow: hidden; background: var(--paper); }
.due { display: flex; gap: 10px; align-items: center; width: 100%; text-align: left; border-radius: 0; border: 0; border-bottom: 1px solid var(--line2); padding: 9px 12px; } .due:last-child { border-bottom: 0; } .due.late { background: var(--brick2); }
.of { display: block; font-size: 13.5px; color: var(--ink2); } .when { text-align: right; flex: none; } .when span { display: block; font-size: 13px; color: var(--ink2); }
@media (max-width: 760px) { .page { padding: 12px 12px 40px; } h1 { font-size: 22px; } }
</style>
