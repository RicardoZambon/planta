import type { Home, Parent, Thing } from './types'
import { openLoan, pathOf, pathText, type PlaceIndex, type Step } from './places'

/** Small letters without accents. */
export const plain = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim()

export interface Found {
  type: 'thing' | 'place' | 'furniture' | 'room'
  id: string
  name: string
  thing: Thing | null
  path: Step[]
  lentTo: string | null
  score: number
}

function scoreWord(word: string, name: string, tags: string[], note: string, path: string): number {
  if (name === word) return 100
  if (name.startsWith(word)) return 80
  if (name.split(/[\s\-/]+/).some(w => w.startsWith(word))) return 60
  if (name.includes(word)) return 40
  if (tags.some(t => t.startsWith(word))) return 35
  if (tags.some(t => t.includes(word))) return 25
  if (note.includes(word)) return 12
  if (path.includes(word)) return 6
  // "furadeiras" finds "furadeira".
  if (word.length > 4 && word.endsWith('s') && name.includes(word.slice(0, -1))) return 38
  return 0
}

/** Every word must match the name, a tag, the note or the path. */
export function searchHome(home: Home, ix: PlaceIndex, query: string, limit = 50): Found[] {
  const words = plain(query).split(/\s+/).filter(Boolean)
  if (!words.length) return []
  const found: Found[] = []
  const test = (type: Found['type'], id: string, name: string, at: Parent | null, path: Step[], thing: Thing | null, bonus: number) => {
    const n = plain(name), tags = (thing?.tags ?? []).map(plain), note = plain(thing?.note ?? '')
    const way = plain(pathText(path))
    let score = 0, direct = false
    for (const w of words) {
      const s = scoreWord(w, n, tags, note, way)
      if (!s) return
      if (s > 6) direct = true
      score += s
    }
    // A shelf does not match only because its cabinet does.
    if (!direct && !thing) return
    if (plain(query) === n) score += 100
    found.push({ type, id, name, thing, path, lentTo: thing ? openLoan(thing)?.to ?? null : null, score: score / words.length + bonus })
  }
  for (const t of home.things) test('thing', t.id, t.name, t.at, pathOf(ix, t.at), t, 10)
  for (const p of home.places) test('place', p.id, p.name, p.parent, pathOf(ix, p.parent), null, 0)
  for (const { item } of ix.furniture.values()) test('furniture', item.id, item.name, null, pathOf(ix, { t: 'furniture', id: item.id }).slice(0, -1), null, 2)
  for (const { room } of ix.rooms.values()) test('room', room.id, room.name, null, pathOf(ix, { t: 'room', id: room.id }).slice(0, -1), null, 1)
  return found.sort((a, b) => b.score - a.score || a.name.localeCompare(b.name)).slice(0, limit)
}
