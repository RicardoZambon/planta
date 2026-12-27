import { ref } from 'vue'
import type { Parent } from '../core/types'
import { movePlace, pathOf, pathText } from '../core/places'
import { edit, places, say, tr, ui } from './app'

export type Moving = { type: 'thing' | 'place'; id: string }
/** What the mouse carries now. */
export const dragging = ref<Moving | null>(null)
export function carry(e: DragEvent, m: Moving) {
  dragging.value = m
  e.dataTransfer?.setData('text/plain', m.id)
  if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move'
}
export function dropped(to: Parent) { const m = dragging.value; dragging.value = null; if (m) moveTo(m, to) }

export function moveTo(m: Moving, to: Parent): boolean {
  let ok = true, title = ''
  edit(h => {
    if (m.type === 'thing') {
      const x = h.things.find(t => t.id === m.id)
      if (x) { x.at = { ...to }; title = x.name }
    } else { ok = movePlace(h, m.id, to); title = h.places.find(p => p.id === m.id)?.name ?? '' }
  })
  ui.moving = null
  say(ok ? `${title}: ${pathText(pathOf(places.value, to))}` : tr('Um lugar não pode ficar dentro dele mesmo.', 'A place cannot go inside itself.'), ok)
  return ok
}
