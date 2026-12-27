<script setup lang="ts">
import type { Clash, Floor, Parent } from '../core/types'
import { settle } from '../core/join'
import { cm, edit, home, places, say, select, tr, ui, versionOf } from './app'
import { isDay } from '../core/care'
import { dayText, momentText } from './dates'
import { pathOf, pathText } from '../core/places'

/** Things that two people changed. Both versions are here until somebody chooses. */
const word = (c: Clash) => ({ home: tr('Nome da casa', 'Name of the home'), floors: tr('Andar', 'Floor'), walls: tr('Parede', 'Wall'), openings: tr('Porta ou janela', 'Door or window'), rooms: tr('Cômodo', 'Room'), furniture: tr('Móvel', 'Furniture'), routes: tr('Cano ou fio', 'Pipe or wire'), points: tr('Ponto na parede', 'Point in a wall'), circuits: tr('Circuito', 'Circuit'), places: tr('Gaveta ou lugar', 'Drawer or place'), things: tr('Coisa', 'Thing'), care: tr('Garantia e manutenção', 'Warranty and maintenance') })[c.group]
type Any = Record<string, unknown>
function kept(c: Clash): Any | null {
  if (c.group === 'home') return home.value as unknown as Any
  if (c.group === 'floors') return (home.value.floors.find(f => f.id === c.item) as unknown as Any) ?? null
  const holder = (c.floor ? home.value.floors.find(f => f.id === c.floor) : home.value) as unknown as Record<string, Any[]> | undefined
  return holder?.[c.group]?.find(x => x.id === c.item) ?? null
}
const LABELS: Record<string, [string, string]> = { name: ['Nome', 'Name'], note: ['Observação', 'Note'], qty: ['Quantidade', 'Quantity'], at: ['Lugar', 'Place'], parent: ['Lugar', 'Place'], w: ['Largura', 'Width'], d: ['Fundo', 'Depth'], h: ['Altura', 'Height'], z: ['Altura do piso', 'Height from the floor'], breaker: ['Disjuntor', 'Breaker'], amps: ['Corrente', 'Current'], warranty: ['Garantia até', 'Warranty until'], bought: ['Compra', 'Bought'], diameter: ['Diâmetro', 'Diameter'], height: ['Altura', 'Height'], thickness: ['Espessura', 'Thickness'], tasks: ['Lembretes', 'Reminders'], log: ['Serviços feitos', 'Services done'], loans: ['Empréstimos', 'Loans'] }
const LENGTHS = new Set(['w', 'd', 'h', 'z', 'diameter', 'height', 'thickness'])
function text(c: Clash, k: string, v: unknown): string {
  if (v === null || v === undefined || v === '') return tr('vazio', 'empty')
  if ((c.group === 'things' && k === 'at') || k === 'parent') return pathText(pathOf(places.value, v as Parent))
  if (typeof v === 'number') return LENGTHS.has(k) ? cm(v) : String(v)
  if (typeof v === 'string') return isDay(v) ? dayText(v) : v
  return Array.isArray(v) ? String(v.length) : ''
}
/** One line for each side. Drawings cannot be shown as text, so they are counted. */
function lines(c: Clash, side: Any | null): string[] {
  if (!side) return [tr('Removido', 'Removed')]
  if (!c.other) return [tr('Continua, com as mudanças da outra pessoa', 'It stays, with the changes of the other person')]
  if (c.group === 'floors' && c.fields.includes('walls')) { const f = side as unknown as Floor; return [tr(`${f.walls.length} paredes, ${f.routes.length} canos e fios, ${f.points.length} pontos`, `${f.walls.length} walls, ${f.routes.length} pipes and wires, ${f.points.length} points`)] }
  const out = c.fields.filter(k => LABELS[k]).map(k => [tr(...LABELS[k]), text(c, k, side[k])] as const).filter(x => x[1]).map(x => `${x[0]}: ${x[1]}`)
  return out.length ? out : [tr('Outra posição ou outro desenho', 'Another position or another drawing')]
}
const canShow = (c: Clash) => ['walls', 'openings', 'rooms', 'furniture', 'routes', 'points'].includes(c.group) && kept(c)
function look(c: Clash) { ui.floorId = c.floor!; ui.view = 'plan'; ui.tool = 'select'; select({ walls: 'wall', openings: 'opening', rooms: 'room', furniture: 'furniture', routes: 'route', points: 'point' }[c.group as 'walls'] as 'wall', c.item); ui.dialog = null }
function choose(c: Clash, w: 'keep' | 'other') {
  const r = edit(h => settle(h, c.id, w))
  if (!r.done) say(tr('Esta versão não tem mais lugar na casa, porque o andar, a parede ou o móvel mudou depois. Ela continua aqui.', 'This version has no place in the home any more, because the floor, the wall or the furniture changed later. It stays here.'))
  else if (r.kept || r.asked) say([
    r.kept && tr(`${r.kept} canos ou pontos da versão que saiu ficaram, por segurança. Apague os que não existem.`, `${r.kept} pipes or points of the version that went away stay, to be careful. Remove those that do not exist.`),
    r.asked && tr(`${r.asked} canos ou pontos são diferentes nas duas versões. Escolha um por um.`, `${r.asked} pipes or points are different in the two versions. Choose for each one.`),
  ].filter(Boolean).join(' '))
  if (!home.value.clashes.length) ui.dialog = null
}
</script>
<template>
  <p>{{ tr('Duas pessoas mudaram a mesma coisa. Nada foi perdido: escolha com qual versão ficar.', 'Two people changed the same thing. Nothing is lost: choose which version to keep.') }}</p>
  <p v-if="home.clashes.some(c => c.hidden.routes.length + c.hidden.points.length)" class="small muted">{{ tr('Até você escolher, a furadeira conta os canos das duas versões.', 'Until you choose, the drill check counts the pipes of both versions.') }}</p>
  <section v-for="c in home.clashes" :key="c.id" class="stack clash">
    <h3>{{ word(c) }}{{ c.group !== 'home' && c.name ? `: ${c.name}` : '' }}</h3>
    <div class="sides">
      <div><b>{{ tr('Na casa agora', 'In the home now') }}</b><p v-for="l in lines(c, kept(c))" :key="l">{{ l }}</p><button @click="choose(c, 'keep')">{{ c.other ? tr('Ficar com esta', 'Keep this one') : tr('Manter', 'Keep it') }}</button></div>
      <div><b>{{ c.other ? versionOf(c.by) : tr(`${c.by} removeu`, `${c.by} removed it`) }}</b><p v-for="l in lines(c, c.other as Any | null)" :key="l">{{ l }}</p><button @click="choose(c, 'other')">{{ c.other ? tr('Usar esta', 'Use this one') : tr('Remover', 'Remove it') }}</button></div>
    </div>
    <p class="small muted">{{ momentText(c.at) }} <button v-if="canShow(c)" class="link" @click="look(c)">{{ tr('Ver na planta', 'See on the plan') }}</button></p>
  </section>
</template>
<style scoped>
.clash { gap: 8px; border-top: 1px solid var(--line); padding-top: 12px; } .sides { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; } .sides > div { border: 1px solid var(--line); border-radius: 6px; padding: 10px; display: flex; flex-direction: column; gap: 6px; overflow-wrap: anywhere; } .sides button { margin-top: auto; }
</style>
