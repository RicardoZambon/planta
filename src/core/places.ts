import type { Floor, Furniture, Home, Parent, Place, Room, Thing } from './types'
import { namedFaces, roomAt } from './rooms'

export interface Step { t: 'floor' | 'room' | 'furniture' | 'place'; id: string; name: string }

export interface PlaceIndex {
  furniture: Map<string, { item: Furniture; floor: Floor; room: Room | null }>
  rooms: Map<string, { room: Room; floor: Floor }>
  places: Map<string, Place>
  floors: number
}

export function indexPlaces(home: Home): PlaceIndex {
  const ix: PlaceIndex = { furniture: new Map(), rooms: new Map(), places: new Map(home.places.map(p => [p.id, p])), floors: home.floors.length }
  for (const floor of home.floors) {
    const faces = namedFaces(floor)
    for (const room of floor.rooms) ix.rooms.set(room.id, { room, floor })
    for (const item of floor.furniture) ix.furniture.set(item.id, { item, floor, room: roomAt(faces, item)?.room ?? null })
  }
  return ix
}

/** The way to a place, from the room down. A loop in broken data ends the way. */
export function pathOf(ix: PlaceIndex, at: Parent | null): Step[] {
  const steps: Step[] = []
  const seen = new Set<string>()
  let p: Parent | null = at
  while (p && !seen.has(p.id)) {
    seen.add(p.id)
    if (p.t === 'place') {
      const place = ix.places.get(p.id)
      if (!place) break
      steps.unshift({ t: 'place', id: place.id, name: place.name })
      p = place.parent
      continue
    }
    let room: Room | null, floor: Floor
    if (p.t === 'furniture') {
      const f = ix.furniture.get(p.id)
      if (!f) break
      steps.unshift({ t: 'furniture', id: f.item.id, name: f.item.name })
      room = f.room; floor = f.floor
    } else {
      const r = ix.rooms.get(p.id)
      if (!r) break
      room = r.room; floor = r.floor
    }
    if (room) steps.unshift({ t: 'room', id: room.id, name: room.name })
    if (ix.floors > 1) steps.unshift({ t: 'floor', id: floor.id, name: floor.name })
    break
  }
  return steps
}
export const pathText = (steps: Step[]) => steps.map(s => s.name).join(' > ')

export const childPlaces = (home: Home, t: Parent['t'], id: string) =>
  home.places.filter(p => p.parent.t === t && p.parent.id === id).sort((a, b) => a.col - b.col || a.order - b.order)
export const thingsAt = (home: Home, t: Parent['t'], id: string) => home.things.filter(x => x.at?.t === t && x.at.id === id)

/** The piece of furniture that holds a place. */
export function holderOf(ix: PlaceIndex, at: Parent | null): string | null {
  return pathOf(ix, at).findLast(s => s.t === 'furniture')?.id ?? null
}

/** Counts the things in a place and in everything below it. */
export function countIn(home: Home, t: Parent['t'], id: string, seen = new Set<string>()): number {
  if (seen.has(id)) return 0
  seen.add(id)
  return thingsAt(home, t, id).length + childPlaces(home, t, id).reduce((n, p) => n + countIn(home, 'place', p.id, seen), 0)
}

/** Moves a place. It refuses to put a place inside itself. */
export function movePlace(home: Home, id: string, to: Parent): boolean {
  let p: Parent | undefined = to
  for (let i = 0; p?.t === 'place' && i <= home.places.length; i++) {
    if (p.id === id) return false
    const at: string = p.id
    p = home.places.find(x => x.id === at)?.parent
  }
  const place = home.places.find(x => x.id === id)
  if (!place) return false
  place.parent = { ...to }
  place.col = 0
  place.order = Math.max(-1, ...childPlaces(home, to.t, to.id).filter(x => x.id !== id).map(x => x.order)) + 1
  return true
}

export interface Cell { place: Place; x0: number; x1: number; y0: number; y1: number }

/** Lays out places on the front of a piece of furniture. Values go from 0 to 1, from the top left. */
export function layoutFront(places: Place[], height: number): Cell[] {
  const cols = [...new Set(places.map(p => p.col))].sort((a, b) => a - b)
  return cols.flatMap((c, i) => {
    const list = places.filter(p => p.col === c).sort((a, b) => a.order - b.order)
    const fixed = list.reduce((n, p) => n + (p.height ?? 0), 0)
    const open = list.filter(p => p.height === null).length
    const share = open ? Math.max(height - fixed, height * 0.1 * open) / open : 0
    const total = Math.max(fixed + share * open, open ? 0 : height)
    let y = 0
    return list.map(place => {
      const h = (place.height ?? share) / total
      const cell = { place, x0: i / cols.length, x1: (i + 1) / cols.length, y0: y, y1: y + h }
      y += h
      return cell
    })
  })
}

export const openLoan = (t: Thing) => t.loans.find(l => l.back === null) ?? null
