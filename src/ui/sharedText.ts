import { computed } from 'vue'
import { today } from '../core/care'
import { tr } from './app'
import { dayText } from './dates'
import { isOld, shared } from './shared'

/** "há 5 minutos", for the time of the last look at the server. */
export function agoText(from: number, now: number): string {
  if (!from) return tr('nunca', 'never')
  const min = Math.floor((now - from) / 6e4), h = Math.floor(min / 60), d = Math.floor(h / 24)
  return min < 2 ? tr('agora há pouco', 'a moment ago') : min < 60 ? tr(`há ${min} minutos`, `${min} minutes ago`)
    : h < 24 ? tr(`há ${h} ${h === 1 ? 'hora' : 'horas'}`, `${h} ${h === 1 ? 'hour' : 'hours'} ago`)
      : tr(`há ${d} ${d === 1 ? 'dia' : 'dias'}, em ${dayText(today(new Date(from)))}`, `${d} ${d === 1 ? 'day' : 'days'} ago, on ${dayText(today(new Date(from)))}`)
}
/** Where the shared home stands, in one or two sentences. */
export const sharedText = computed(() => {
  const age = tr(`Conferida com o servidor ${agoText(shared.checked, shared.now)}.`, `Compared with the server ${agoText(shared.checked, shared.now)}.`)
  const wait = shared.unsent ? tr(' Suas últimas mudanças ainda não foram enviadas.', ' Your last changes are not sent yet.') : ''
  const why = {
    ok: '', offline: tr('O servidor não responde. ', 'The server does not answer. '), login: tr('Entre de novo para juntar as mudanças. ', 'Sign in again to join the changes. '),
    old: tr('Esta página é antiga. Atualize para juntar as mudanças. ', 'This page is old. Update it to join the changes. '), gone: tr('Alguém tirou esta casa do servidor. A cópia daqui continua. ', 'Somebody removed this home from the server. The copy here stays. '),
    full: tr('O servidor não aceita mais fotos e PDFs desta casa. ', 'The server takes no more photos and PDFs of this home. '), error: tr('O servidor não conseguiu juntar as mudanças. ', 'The server could not join the changes. '),
  }[shared.state]
  return why + age + wait
})
export const sharedShort = computed(() => shared.state !== 'ok' ? { offline: tr('Sem o servidor', 'No server'), login: tr('Entrar de novo', 'Sign in again'), old: tr('Atualize a página', 'Update the page'), gone: tr('Fora do servidor', 'Not on the server'), full: tr('Servidor cheio', 'Server full'), error: tr('Problema no servidor', 'Server problem') }[shared.state]
  : shared.unsent ? tr('Enviando…', 'Sending…') : isOld.value ? tr('Conferindo…', 'Checking…') : tr('Compartilhada', 'Shared'))
