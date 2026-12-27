import { describe, expect, it } from 'vitest'
import { newHome, type Furniture, type Home, type Place, type Thing } from '../src/core/types.ts'
import { countIn, indexPlaces, layoutFront, movePlace, openLoan, pathOf, pathText } from '../src/core/places.ts'
import { searchHome } from '../src/core/search.ts'
import { History } from '../src/core/history.ts'
import { FileError, exportHome, importHome, migrate, readHome } from '../src/core/file.ts'
import { ConflictError, MemoryStorage } from '../src/core/storage.ts'
import { removeFurniture, removePlaces } from '../src/core/edit.ts'
import { formatArea, formatLength, parseLength, parseSize } from '../src/core/units.ts'
import { allClashes, clashesOf, doorSweep, fitInRoom } from '../src/core/fit.ts'
import { namedFaces } from '../src/core/rooms.ts'
import { demoHome } from '../src/core/demo.ts'
import { crossedOpenings } from '../src/core/walls.ts'
import { box } from './helpers.ts'

const furniture = (o: Partial<Furniture> = {}): Furniture => ({ id: 'blue', kind: 'cabinet', name: 'Armário azul', x: 60, y: 30, z: 0, rot: 0, w: 90, d: 45, h: 180, color: 0, photos: [], note: '', ...o })
const place = (id: string, name: string, parent: Place['parent'], o: Partial<Place> = {}): Place => ({ id, name, kind: 'drawer', parent, col: 0, height: null, order: 0, photos: [], ...o })
const thing = (id: string, name: string, at: Thing['at'], o: Partial<Thing> = {}): Thing => ({ id, name, qty: 1, at, tags: [], note: '', photos: [], loans: [], ...o })

function garage(): Home {
  const h = newHome('Casa', 'Térreo')
  h.floors[0] = { ...box(), rooms: [{ id: 'g', name: 'Garagem', at: { x: 200, y: 150 }, color: 0 }], furniture: [furniture()] }
  h.places = [place('d1', 'Gaveta 1', { t: 'furniture', id: 'blue' }), place('d2', 'Gaveta 2', { t: 'furniture', id: 'blue' }, { order: 1 }), place('b', 'Caixa de brocas', { t: 'place', id: 'd2' }, { kind: 'box' })]
  h.things = [
    thing('t1', 'Furadeira', { t: 'place', id: 'd2' }, { tags: ['ferramenta', 'elétrica'] }),
    thing('t2', 'Broca de vídea 8 mm', { t: 'place', id: 'b' }, { loans: [{ id: 'l', to: 'Vizinho', since: '2026-01-02', back: null }] }),
    thing('t3', 'Escada', { t: 'room', id: 'g' }), thing('t4', 'Chave perdida', null),
  ]
  return h
}

describe('places', () => {
  it('writes the path in words', () => {
    const h = garage()
    expect(pathText(pathOf(indexPlaces(h), h.things[0].at))).toBe('Garagem > Armário azul > Gaveta 2')
    expect(pathText(pathOf(indexPlaces(h), h.things[1].at))).toBe('Garagem > Armário azul > Gaveta 2 > Caixa de brocas')
    expect(pathOf(indexPlaces(h), null)).toEqual([])
  })
  it('counts below', () => { expect(countIn(garage(), 'furniture', 'blue')).toBe(2) })
  it('does not put a box inside itself', () => {
    const h = garage()
    expect(movePlace(h, 'd2', { t: 'place', id: 'b' })).toBe(false); expect(movePlace(h, 'd2', { t: 'place', id: 'd2' })).toBe(false)
    expect(movePlace(h, 'b', { t: 'place', id: 'd1' })).toBe(true)
    expect(pathText(pathOf(indexPlaces(h), h.things[1].at))).toContain('Gaveta 1 > Caixa de brocas')
  })
  it('keeps the things when their furniture goes away', () => {
    const h = garage(); removeFurniture(h, h.floors[0], 'blue')
    expect(h.places).toEqual([]); expect(h.things).toHaveLength(4); expect(h.things[1].at).toBeNull()
    const g = garage(); removePlaces(g, ['d2']); expect(g.places.map(p => p.id)).toEqual(['d1']); expect(g.things[1].at).toBeNull()
  })
  it('lays out drawers by column and height', () => {
    const cells = layoutFront([place('a', '', { t: 'furniture', id: 'x' }, { height: 50 }), place('b', '', { t: 'furniture', id: 'x' }, { order: 1 }), place('c', '', { t: 'furniture', id: 'x' }, { col: 1 })], 200)
    expect(cells.map(c => [c.x0, c.x1, c.y0, c.y1])).toEqual([[0, 0.5, 0, 0.25], [0, 0.5, 0.25, 1], [0.5, 1, 0, 1]])
  })
})

describe('search', () => {
  const h = garage(), ix = indexPlaces(h)
  it('ignores accents and letter case', () => {
    expect(searchHome(h, ix, 'FURADEIRA')[0].id).toBe('t1'); expect(searchHome(h, ix, 'eletrica')[0].id).toBe('t1'); expect(searchHome(h, ix, 'videa')[0].id).toBe('t2')
  })
  it('needs every word, also from the path', () => {
    expect(searchHome(h, ix, 'broca azul').map(f => f.id)).toEqual(['t2', 'b']); expect(searchHome(h, ix, 'broca cozinha')).toEqual([])
  })
  it('finds plurals, furniture and lent things', () => {
    expect(searchHome(h, ix, 'furadeiras')[0].id).toBe('t1'); expect(searchHome(h, ix, 'armario')[0].id).toBe('blue'); expect(searchHome(h, ix, 'broca de')[0].lentTo).toBe('Vizinho')
  })
})

describe('undo', () => {
  it('goes back and forward', () => {
    const h = garage(); const log = new History(h)
    h.name = 'B'; expect(log.push(h)).toBe(true); expect(log.push(h)).toBe(false)
    h.things.pop(); log.push(h)
    expect(log.undo<Home>()!.things).toHaveLength(4); expect(log.undo<Home>()!.name).toBe('Casa'); expect(log.undo()).toBeNull()
    expect(log.redo<Home>()!.name).toBe('B'); log.push({ ...h, name: 'C' }); expect(log.redo()).toBeNull()
  })
  it('keeps a limit', () => { const log = new History(0, 3); for (let i = 1; i < 10; i++) log.push(i); let n = 0; while (log.undo() !== null) n++; expect(n).toBe(3) })
})

describe('export and import', () => {
  it('loses nothing, photos included', async () => {
    const h = demoHome('pt')
    const bytes = new Uint8Array(70000).map((_, i) => (i * 31) % 256)
    h.photos.push({ id: 'ph', name: 'parede.jpg', mime: 'image/jpeg', w: 10, h: 10, added: '2026-01-01' })
    h.floors[0].walls[0].photos.push('ph')
    const { parts, missing } = await exportHome(h, async id => (id === 'ph' ? new Blob([bytes], { type: 'image/jpeg' }) : null))
    expect(missing).toEqual([])
    const back = importHome(parts.join(''))
    expect(back.home).toEqual(JSON.parse(JSON.stringify(h)))
    expect(back.photos.get('ph')!.type).toBe('image/jpeg')
    expect(new Uint8Array(await back.photos.get('ph')!.arrayBuffer())).toEqual(bytes)
  })
  it('leaves out photos that nobody uses, and names the missing ones', async () => {
    const h = garage(); h.photos.push({ id: 'old', name: '', mime: 'image/png', w: 1, h: 1, added: '' }); h.things[0].photos.push('gone')
    const { parts, missing } = await exportHome(h, async () => null)
    expect(missing).toEqual(['gone']); expect(importHome(parts.join('')).home.photos).toEqual([])
  })
  it('reads version 1', () => {
    const old = JSON.parse(JSON.stringify(garage()))
    delete old.floors[0].slab
    old.floors[0].routes = [{ id: 'r', kind: 'cold', name: '', diameter: 2, circuit: null, source: { how: 'measured', note: '' }, photos: [], points: [{ wall: 'n', s: 1, z: 2, depth: 3 }, { x: 1, y: 2, z: 3 }] }]
    for (const t of old.things) { delete t.loans; t.lentTo = t.id === 't2' ? 'Ana' : null; t.lentSince = '2025-05-05' }
    const { home, from } = importHome(JSON.stringify({ format: 'planta', version: 1, home: old, photos: {} }))
    expect(from).toBe(1); expect(home.floors[0].slab).toBe(15)
    expect(home.floors[0].routes[0].points).toEqual([{ wall: 'n', s: 1, z: 2, side: 'L', depth: 3 }, { x: 1, y: 2, z: 3 }])
    expect(openLoan(home.things[1])).toMatchObject({ to: 'Ana', since: '2025-05-05' }); expect(home.things[0].loans).toEqual([])
    expect(old.things[1].lentTo).toBe('Ana')
  })
  it('refuses wrong files with a reason', () => {
    const problem = (text: string) => { try { importHome(text); return 'ok' } catch (e) { return (e as FileError).problem } }
    const file = (h: unknown, version = 2) => JSON.stringify({ format: 'planta', version, home: h, photos: {} })
    expect(problem('{')).toBe('not-json'); expect(problem('{"a":1}')).toBe('not-planta'); expect(problem(file(garage(), 99))).toBe('newer')
    const h = garage(); h.floors[0].walls[0].a.x = NaN; expect(problem(file(h))).toBe('broken')
    const g = garage(); g.things[0].at = { t: 'place', id: 'nowhere' }; expect(problem(file(g))).toBe('broken')
    const k = garage(); k.places[1].parent = { t: 'place', id: 'b' }; expect(problem(file(k))).toBe('broken')
    expect(problem(JSON.stringify({ format: 'planta', version: 2, home: garage(), photos: { x: { mime: 'text/html', data: '' } } }))).toBe('broken')
    expect(() => migrate({}, 0)).toThrow(FileError)
  })
})

describe('storage', () => {
  it('saves, loads and stops a second writer', async () => {
    const s = new MemoryStorage(), h = garage()
    expect(await s.save(h, 0)).toBe(1); expect((await s.load(h.id))!.home).toEqual(readHome(JSON.parse(JSON.stringify(h))))
    expect(await s.save(h, 1)).toBe(2); await expect(s.save(h, 1)).rejects.toThrow(ConflictError); await expect(s.save(h, 0)).rejects.toThrow(ConflictError)
  })
  it('replaces a home with its photos', async () => {
    const s = new MemoryStorage(), h = garage()
    await s.save(h, 0); await s.putPhoto(h.id, 'a', new Blob(['1'])); await s.putPhoto('other', 'a', new Blob(['2']))
    expect(await s.replace(h, new Map([['b', new Blob(['3'])]]))).toBe(2)
    expect(await s.listPhotos(h.id)).toEqual(['b']); expect(await s.listPhotos('other')).toEqual(['a'])
  })
})

describe('units', () => {
  it('reads lengths', () => {
    expect(['350', '3,5m', '3.5 m', '35 mm', '12,5', ' 80 cm ', 'x', '', '1,2,3'].map(parseLength)).toEqual([350, 350, 350, 3.5, 12.5, 80, null, null, null])
    expect(parseSize('350 x 3m')).toEqual([350, 300]); expect(parseSize('350')).toBeNull()
  })
  it('writes lengths', () => {
    expect(formatLength(85)).toBe('85 cm'); expect(formatLength(345.5)).toBe('3,455 m'); expect(formatLength(300, 'en')).toBe('3.00 m'); expect(formatArea(123456)).toBe('12,35 m²')
  })
})

describe('furniture', () => {
  const door = { id: 'o', wall: 'n', kind: 'door' as const, s: 100, w: 80, h: 210, sill: 0, hinge: 'a' as const, swing: 'R' as const, sliding: false }
  it('finds overlaps, but not for things at another height', () => {
    const f = box(); f.furniture = [furniture({ x: 200, y: 100 }), furniture({ id: 'x', x: 240, y: 100 })]
    expect(allClashes(f)).toEqual([{ type: 'furniture', id: 'blue', other: 'x' }])
    f.furniture[1].z = 180; f.furniture[1].h = 50; expect(allClashes(f)).toEqual([])
  })
  it('lets furniture touch a wall but not go into it', () => {
    const f = box(); expect(clashesOf(f, furniture({ x: 300, y: 5 + 22.5 }))).toEqual([]); expect(clashesOf(f, furniture({ x: 300, y: 20 }))).toMatchObject([{ type: 'wall', wall: 'n' }])
  })
  it('warns about a blocked door, on the side where it opens', () => {
    const f = box(); f.openings = [door]
    expect(doorSweep(f, door)![0]).toEqual({ x: 60, y: 5 })
    expect(clashesOf(f, furniture({ x: 100, y: 80 }))).toMatchObject([{ type: 'door' }])
    f.openings = [{ ...door, swing: 'L' }]; expect(clashesOf(f, furniture({ x: 100, y: 60 }))).toMatchObject([{ type: 'passage' }]); expect(clashesOf(f, furniture({ x: 100, y: 80 }))).toEqual([])
  })
  it('answers if a wardrobe fits', () => {
    const f = box(); f.openings = [door]
    const face = namedFaces(f)[0]
    const ok = fitInRoom(f, face, { w: 180, d: 60, h: 220 })
    expect(ok.result).toBe('wall'); expect(ok.throughDoor).toBe(true)
    expect(clashesOf(f, furniture({ w: 180, d: 60, h: 220, ...ok.spot! }))).toEqual([])
    expect(fitInRoom(f, face, { w: 390, d: 60, h: 220 }).result).toBe('wall'); expect(fitInRoom(f, face, { w: 391, d: 60, h: 220 }).result).toBe('no'); expect(fitInRoom(f, face, { w: 391, d: 291, h: 50 }).result).toBe('no')
    expect(fitInRoom(f, face, { w: 180, d: 60, h: 270 })).toMatchObject({ result: 'no', tooTall: true })
    expect(fitInRoom(f, face, { w: 180, d: 60, h: 255 }).cannotTilt).toBe(true); expect(fitInRoom(f, face, { w: 180, d: 60, h: 220 }).cannotTilt).toBe(false)
    expect(fitInRoom(f, face, { w: 180, d: 90, h: 220 }).throughDoor).toBe(false)
    f.furniture = [furniture({ x: 200, y: 150, w: 300, d: 260, h: 50 })]; expect(fitInRoom(f, face, { w: 180, d: 60, h: 220 }).result).toBe('moved')
  })
})

describe('demo home', () => {
  it('has no clashes and shows every kind of record', () => {
    const h = demoHome('pt')
    expect(h.floors.flatMap(f => allClashes(f))).toEqual([])
    expect(readHome(JSON.parse(JSON.stringify(h)))).toEqual(h)
    const all = h.floors.flatMap(f => [...f.routes, ...f.points])
    expect(new Set(all.map(e => e.source.how)).size).toBe(4)
    expect(new Set(h.floors.flatMap(f => f.routes.map(r => r.kind))).size).toBe(7)
    const ix = indexPlaces(h); for (const f of ix.furniture.values()) expect(f.room, f.item.name).not.toBeNull()
  })
})

describe('routes and openings', () => {
  const door = { id: 'd', wall: 'n', kind: 'door' as const, s: 200, w: 80, h: 210, sill: 0, hinge: 'a' as const, swing: 'L' as const, sliding: false }
  const at = (s: number, z: number) => ({ wall: 'n', s, z, side: 'L' as const, depth: null })
  it('sees a pipe that crosses a door', () => {
    const f = { ...box(), openings: [door] }
    expect(crossedOpenings(f, [at(100, 30), at(300, 30)])).toEqual([door])
    expect(crossedOpenings(f, [at(100, 30), at(100, 240), at(300, 240)])).toEqual([])
    expect(crossedOpenings(f, [at(160, 0), at(160, 260)])).toEqual([])
    expect(crossedOpenings(f, [at(200, 260), at(200, 100)])).toEqual([door])
    expect(crossedOpenings(f, [at(150, 200), at(170, 240)])).toEqual([])
  })
  it('finds none in the example home', () => {
    for (const f of demoHome('pt').floors) for (const r of f.routes) expect(crossedOpenings(f, r.points), r.name).toEqual([])
  })
})
