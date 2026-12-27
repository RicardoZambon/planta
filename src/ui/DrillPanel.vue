<script setup lang="ts">
import { computed } from 'vue'
import type { Wall } from '../core/types'
import { layerOf, pointStyle } from '../core/catalog'
import type { DrillReport, Finding, WallElement } from '../core/drill'
import { cross } from '../core/geometry'
import { frameOf, fromWall, sToView, viewToS } from '../core/walls'
import { floor, home, name, numText, select, tr, ui, wallFrom } from './app'
import { howText } from './words'
import { isOld, isShared, shared } from './shared'
import { sharedText } from './sharedText'
import NumField from './NumField.vue'
import Sign from './Sign.vue'

const props = defineProps<{ wall: Wall; report: DrillReport | null }>()
/** Walls or pipes of this floor that two people changed. */
const waiting = computed(() => home.value.clashes.some(c => c.floor === floor.value.id && ['floors', 'walls', 'openings', 'routes', 'points'].includes(c.group)))
const ends = computed(() => {
  const span = props.report?.span
  if (!span || !ui.drill) return null
  const v = [sToView(ui.side, span.from), sToView(ui.side, span.to)].sort((a, b) => a - b)
  return { left: v[0], right: v[1], x: sToView(ui.side, ui.drill.s) }
})
function setX(x: number) {
  if (!ui.drill) return
  const s = viewToS(ui.side, x), f = frameOf(props.wall), z = ui.drill.z
  // The corner can belong to the next wall in the same line. Then the point is in that wall.
  const next = s < 0 || s > f.length ? wallFrom(fromWall(f, s, (ui.side === 'L' ? 1 : -1) * (f.half - 0.5)), 1) : null
  if (next && next.wall.id !== props.wall.id && Math.abs(cross(f.u, frameOf(next.wall).u)) < 0.03) { ui.wallId = next.wall.id; ui.side = next.side; ui.drill = { s: next.s, z }; return }
  ui.drill = { ...ui.drill, s }
}
const title = (e: WallElement) => { const k = e.pointKind ? name(pointStyle(e.pointKind)) : name(layerOf(e.layer)); return e.name ? `${k}: ${e.name}` : k }
const way = (f: Finding) => {
  const h = Math.abs(f.dx) < 0.5 ? '' : f.dx > 0 ? tr('à direita', 'to the right') : tr('à esquerda', 'to the left')
  const v = Math.abs(f.dz) < 0.5 ? '' : f.dz > 0 ? tr('acima', 'above') : tr('abaixo', 'below')
  return [h, v].filter(Boolean).join(tr(' e ', ' and '))
}
const breaker = ({ element: e, circuits }: Finding) => {
  if (e.pointKind === 'panel') return tr('Desligue o disjuntor geral. O cabo de entrada pode continuar com energia.', 'Turn off the main breaker. The incoming cable can stay live.')
  const known = home.value.circuits.filter(x => circuits.includes(x.id)), c = known[0]
  if (known.length && circuits.length > 1) {
    const all = known.map(x => `${x.name} (${x.breaker || '?'})`).join(', ')
    return tr(`Mais de um circuito passa aqui: ${all}${circuits.includes(null) ? ' e outro não registrado' : ''}. Desligue o disjuntor geral.`, `More than one circuit is here: ${all}${circuits.includes(null) ? ' and one not recorded' : ''}. Turn off the main breaker.`)
  }
  if (c) return tr(`Circuito ${c.name}. Desligue o disjuntor ${c.breaker || '(sem número)'}.`, `Circuit ${c.name}. Turn off breaker ${c.breaker || '(no number)'}.`)
  return e.layer === 'conduit' ? tr('Circuito não registrado. Desligue o disjuntor geral.', 'Circuit not recorded. Turn off the main breaker.') : ''
}
const depthText = (f: Finding) => f.depth === null ? tr('Profundidade não registrada', 'Depth not recorded')
  : f.depth > props.wall.thickness ? tr('Passa fora do corpo desta parede', 'Runs outside the body of this wall') + (f.reaches ? tr(', e seu furo pode chegar lá', ', and your hole can get there') : '')
  : tr(`Registrado a ${numText(f.depth)} cm de profundidade`, `Recorded ${numText(f.depth)} cm deep`) + (f.reaches ? tr(', seu furo pode chegar lá', ', your hole can get there') : tr(`, seu furo tem ${numText(ui.drillDepth)} cm`, `, your hole is ${numText(ui.drillDepth)} cm`))
/** What is left between the hole and the pipe, when the measure is wrong by its margin. */
const left = (f: Finding) => Math.max(0, Math.floor((f.clearance - f.margin) * 10) / 10)
const verdict = computed(() => {
  const r = props.report
  if (!r) return null
  const f = r.findings[0]
  if (r.level === 'hit') return { cls: 'stop', head: tr('Não fure aqui', 'Do not drill here'), text: tr(`Está anotado neste ponto: ${title(f.element)}.`, `On record at this point: ${title(f.element)}.`) }
  if (r.level === 'close') {
    return f?.level === 'close'
      ? { cls: 'care', head: tr('Cuidado, muito perto', 'Careful, very close'), text: tr(`${title(f.element)}, a ${numText(f.clearance)} cm. A medida pode errar ${f.margin} cm. Ele pode estar bem no furo.`, `${title(f.element)}, ${numText(f.clearance)} cm away. The measure can be ${f.margin} cm wrong. It can be right at the hole.`) }
      : { cls: 'care', head: tr('Cuidado, falta uma anotação', 'Careful, a record is missing'), text: tr('Há um ponto nesta vertical sem o cano ou conduíte anotado.', 'A point on this vertical line has no pipe or conduit on record.') }
  }
  if (r.level === 'near') return {
    cls: left(f) < 5 ? 'care' : 'info',
    head: tr(`${left(f) < 5 ? 'Cuidado: ' : ''}${title(f.element)} a ${numText(f.clearance)} cm`, `${left(f) < 5 ? 'Careful: ' : ''}${title(f.element)}, ${numText(f.clearance)} cm away`),
    text: tr(`Fica ${way(f)}. A medida pode errar ${f.margin} cm, então a distância real pode ser só ${numText(left(f))} cm.`, `It is ${way(f)}. The measure can be ${f.margin} cm wrong, so the real distance can be only ${numText(left(f))} cm.`),
  }
  return { cls: 'info', head: tr('Nada anotado nesta parede a menos de 50 cm', 'Nothing on record in this wall within 50 cm'), text: tr('Isto não quer dizer que não há nada.', 'This does not mean that nothing is there.') }
})
</script>
<template>
  <div class="stack drill">
    <template v-if="ui.drill && report && verdict">
      <div class="verdict" :class="verdict.cls" role="status">
        <svg width="42" height="42" viewBox="-21 -21 42 42" aria-hidden="true">
          <template v-if="verdict.cls === 'stop'"><path d="M-8 -19H8L19 -8V8L8 19H-8L-19 8V-8Z" fill="#a93a22" /><path d="M-8 -8L8 8M8 -8L-8 8" stroke="#fff" stroke-width="5" /></template>
          <template v-else-if="verdict.cls === 'care'"><path d="M0 -18L20 17H-20Z" fill="#f6c722" stroke="#17302a" stroke-width="2.5" stroke-linejoin="round" /><path d="M0 -7V5M0 10V12" stroke="#17302a" stroke-width="4" /></template>
          <template v-else><circle r="18" fill="#fff" stroke="#4d6761" stroke-width="3" /><path d="M0 -3V10M0 -10V-8" stroke="#4d6761" stroke-width="4" /></template>
        </svg>
        <div><h2>{{ verdict.head }}</h2><p>{{ verdict.text }}</p></div>
      </div>
      <p class="limits"><b>{{ tr('O Planta só conhece o que foi registrado.', 'Planta only knows what was recorded.') }}</b> {{ tr('Pode haver canos e fios que ninguém anotou. Confira com um detector antes de furar.', 'There can be pipes and wires that nobody wrote down. Check with a detector before you drill.') }}</p>
      <p v-if="isShared" :class="isOld || shared.state !== 'ok' ? 'warn' : 'small muted'">{{ sharedText }}<template v-if="isOld"> {{ tr('Outra pessoa pode ter anotado um cano depois disso.', 'Another person can have recorded a pipe since then.') }}</template></p>
      <p v-if="waiting" class="warn">{{ tr('Há versões diferentes deste andar esperando uma escolha. A resposta conta os canos de todas elas.', 'Different versions of this floor wait for a choice. The answer counts the pipes of all of them.') }}</p>
      <p v-if="report.opening" class="warn">{{ { door: tr('Este ponto fica em uma porta.', 'This point is in a door.'), window: tr('Este ponto fica em uma janela.', 'This point is in a window.'), gap: tr('Este ponto fica em um vão.', 'This point is in an opening.') }[report.opening] }}</p>
      <p v-if="report.outside" class="warn">{{ tr('Este ponto fica fora da parede.', 'This point is outside the wall.') }}</p>
      <p v-if="report.throughWall" class="warn">{{ tr(`O furo atravessa a parede, que tem ${numText(wall.thickness)} cm.`, `The hole goes through the wall, which is ${numText(wall.thickness)} cm thick.`) }}</p>
      <div class="three" v-if="ends">
        <NumField :label="tr('Canto esq.', 'Left corner')" :value="ends.x - ends.left" @change="v => setX(ends!.left + v)" />
        <NumField :label="tr('Canto dir.', 'Right corner')" :value="ends.right - ends.x" @change="v => setX(ends!.right - v)" />
        <NumField :label="tr('Do piso', 'From floor')" :value="ui.drill.z" @change="v => ui.drill = { ...ui.drill!, z: v }" />
      </div>
      <div class="two">
        <NumField :label="tr('Profundidade do furo', 'Depth of the hole')" :value="ui.drillDepth" :min="0.1" :max="200" @change="v => ui.drillDepth = v" />
        <NumField :label="tr('Broca', 'Drill bit')" :value="ui.bitMm" unit="mm" plain :min="1" :max="300" @change="v => ui.bitMm = v" />
      </div>
      <section v-if="report.unrecorded.length || report.findings.length" class="stack" style="gap: 0">
        <h3>{{ tr('O que está anotado perto', 'What is on record nearby') }}</h3>
        <div v-for="u in report.unrecorded" :key="'u' + u.element.id" class="item care">
          <svg width="30" height="30" viewBox="-17 -17 34 34"><Sign :layer="u.element.layer" :point="u.element.pointKind" /></svg>
          <div><b>{{ title(u.element) }}</b><p>{{ u.element.layer === 'conduit' || u.element.layer === 'network' ? tr('Sem conduíte registrado. O fio costuma subir ou descer na vertical deste ponto.', 'No conduit on record. The wire usually goes straight up or down from this point.') : tr('Sem cano registrado. O cano costuma subir ou descer na vertical deste ponto.', 'No pipe on record. The pipe usually goes straight up or down from this point.') }}</p></div>
        </div>
        <button v-for="f in report.findings" :key="f.element.id + (f.element.aside ?? '')" class="item" :class="f.level" @click="f.element.floor === floor.id && select(f.element.type, f.element.id)">
          <svg width="30" height="30" viewBox="-17 -17 34 34"><Sign :layer="f.element.layer" :point="f.element.pointKind" /></svg>
          <div><b>{{ title(f.element) }}</b><p v-if="f.element.aside"><b>{{ tr(`Versão de ${f.element.aside}, sem escolha ainda`, `Version of ${f.element.aside}, not chosen yet`) }}</b></p>
            <p><b class="num">{{ f.clearance > 0 ? `${numText(f.clearance)} cm` : tr('No ponto', 'At the point') }}</b> {{ way(f) }}<template v-if="!f.element.inside">, {{ tr('fora desta parede', 'outside this wall') }}</template></p>
            <p>{{ depthText(f) }}.</p>
            <p>{{ tr('Como se sabe', 'How it is known') }}: {{ howText(f.element.source.how, ui.lang) }}, {{ tr(`pode errar ${f.margin} cm`, `can be ${f.margin} cm wrong`) }}.{{ f.element.source.note ? ' ' + f.element.source.note.replace(/\.?$/, '.') : '' }}</p>
            <p v-if="breaker(f)" class="breaker">{{ breaker(f) }}</p></div>
        </button>
      </section>
      <p class="small muted">{{ tr('As distâncias vão da borda da broca até a borda do cano, ao longo da parede.', 'Distances go from the edge of the drill bit to the edge of the pipe, along the wall.') }}</p>
    </template>
    <p v-else class="muted">{{ tr('Toque na parede onde você quer furar.', 'Tap the wall where you want to drill.') }}</p>
  </div>
</template>
<style scoped>
.verdict { display: flex; gap: 12px; align-items: center; padding: 12px; border-radius: 6px; } .verdict svg { flex: none; } .stop { background: var(--brick2); } .verdict.care { background: var(--amber2); } .info { background: #e9efec; }
.limits { font-size: 14px; border-left: 4px solid var(--ink); padding: 2px 0 2px 10px; }
.item { display: flex; gap: 10px; text-align: left; padding: 9px 4px; border: 0; border-top: 1px solid var(--line2); border-radius: 0; background: none; font-size: 14px; align-items: flex-start; } .item svg { flex: none; } .item.hit { background: var(--brick2); } .item.close, .item.care { background: var(--amber2); } .item .num { font-size: 16px; } .breaker { font-weight: 600; } h3 { margin-bottom: 6px; }
</style>
