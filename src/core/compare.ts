import type { Home } from './types'

/**
 * How a copy of a home in a file stands against the copy on this device.
 * Each device writes its own mark on each change, so no clock is compared with another clock.
 */
export type Relation = 'same' | 'fileNewer' | 'hereNewer' | 'both' | 'unknown'

/** Text of the content, without the marks and without the order of the keys. */
export function contentOf(home: Home): string {
  const { seen: _s, changed: _c, photos, ...rest } = home
  const sorted = (v: unknown): unknown => Array.isArray(v) ? v.map(sorted)
    : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, sorted(x)])) : v
  return JSON.stringify(sorted({ ...rest, photos: photos.map(p => p.id).sort() }))
}

export function relation(here: Home, file: Home): Relation {
  if (contentOf(here) === contentOf(file)) return 'same'
  const a = here.seen, b = file.seen
  // A copy without marks comes from an older version of the app. It can hold changes that nobody marked.
  if (!Object.keys(a).length || !Object.keys(b).length) return 'unknown'
  const has = (x: Home['seen'], y: Home['seen']) => Object.keys(y).every(k => (x[k] ?? 0) >= y[k])
  const hereHas = has(a, b), fileHas = has(b, a)
  return hereHas && fileHas ? 'unknown' : fileHas ? 'fileNewer' : hereHas ? 'hereNewer' : 'both'
}

export type Group = 'floors' | 'walls' | 'openings' | 'rooms' | 'furniture' | 'routes' | 'points' | 'circuits' | 'places' | 'things' | 'care'
export interface Difference { group: Group; onlyHere: string[]; onlyFile: string[]; changed: string[] }

const lists = (h: Home): Record<Group, { id: string; name?: string }[]> => ({
  floors: h.floors.map(({ id, name, level, height, slab, image }) => ({ id, name, level, height, slab, image })),
  walls: h.floors.flatMap(f => f.walls), openings: h.floors.flatMap(f => f.openings), rooms: h.floors.flatMap(f => f.rooms),
  furniture: h.floors.flatMap(f => f.furniture), routes: h.floors.flatMap(f => f.routes), points: h.floors.flatMap(f => f.points),
  circuits: h.circuits, places: h.places, things: h.things, care: h.care,
})

/** What is different, by kind. Names can be empty, such as for walls. */
export function differences(here: Home, file: Home): Difference[] {
  const a = lists(here), b = lists(file)
  return (Object.keys(a) as Group[]).map(group => {
    const mine = new Map(a[group].map(x => [x.id, x])), theirs = new Map(b[group].map(x => [x.id, x]))
    const plain = (x: unknown) => JSON.stringify(x, (_, v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v).sort(([p], [q]) => (p < q ? -1 : 1))) : v))
    const names = (l: { name?: string }[]) => l.map(x => x.name ?? '')
    return {
      group,
      onlyHere: names(a[group].filter(x => !theirs.has(x.id))), onlyFile: names(b[group].filter(x => !mine.has(x.id))),
      changed: names(b[group].filter(x => mine.has(x.id) && plain(mine.get(x.id)) !== plain(x))),
    }
  }).filter(d => d.onlyHere.length + d.onlyFile.length + d.changed.length)
}
