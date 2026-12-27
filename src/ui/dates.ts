import type { Care, CareTask } from '../core/types'
import { isDay, today } from '../core/care'
import { tr, ui } from './app'

export const dayText = (s: string) => {
  if (!isDay(s)) return s
  const [y, m, d] = s.split('-')
  return ui.lang === 'pt' ? `${d}/${m}/${y}` : new Date(+y, +m - 1, +d).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })
}
/** A moment, such as the last change of a home. */
export const momentText = (iso: string) => {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? tr('data não registrada', 'date not recorded') : `${dayText(today(d))}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
export const dueText = (days: number) =>
  days === 0 ? tr('hoje', 'today') : days === 1 ? tr('amanhã', 'tomorrow') : days === -1 ? tr('venceu ontem', 'due yesterday')
    : days < 0 ? tr(`venceu há ${-days} dias`, `${-days} days late`) : tr(`em ${days} dias`, `in ${days} days`)
export const everyText = (t: CareTask) => {
  if (t.every === null) return tr('uma vez', 'once')
  const n = t.every, u = { day: [tr('dia', 'day'), tr('dias', 'days')], month: [tr('mês', 'month'), tr('meses', 'months')], year: [tr('ano', 'year'), tr('anos', 'years')] }[t.unit]
  return n === 1 ? tr(`a cada ${u[0]}`, `every ${u[0]}`) : tr(`a cada ${n} ${u[1]}`, `every ${n} ${u[1]}`)
}
export const kindText = (c: Care) => ({ furniture: tr('Móvel ou aparelho', 'Furniture or appliance'), thing: tr('Coisa guardada', 'Stored thing'), room: tr('Cômodo', 'Room'), route: tr('Cano ou fio', 'Pipe or wire'), point: tr('Ponto na parede', 'Point in a wall') })[c.at!.t]
