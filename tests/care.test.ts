import { describe, expect, it } from 'vitest'
import { addMonths, calendarFile, daysBetween, dueList, fold, isDay, lateCount, markDone, newCare, nextDue } from '../src/core/care.ts'
import { differences, relation } from '../src/core/compare.ts'
import { demoHome } from '../src/core/demo.ts'
import { FileError, clearLostLinks, exportHome, importHome, migrate, readHome, usedPhotos } from '../src/core/file.ts'
import type { Care, CareTask, Home } from '../src/core/types.ts'
import { newHome } from '../src/core/types.ts'

const task = (o: Partial<CareTask> = {}): CareTask => ({ id: 't', name: 'Filtro', every: 6, unit: 'month', first: '2026-01-31', ...o })
const care = (o: Partial<Care> = {}): Care => ({ ...newCare(null, 'Geladeira'), id: 'c', ...o })
const words = { warranty: 'Garantia', late: 'Venceu' }

describe('dates', () => {
  it('stays inside short months and leap years', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28'); expect(addMonths('2028-02-29', 12)).toBe('2029-02-28'); expect(addMonths('2026-11-15', 3)).toBe('2027-02-15'); expect(addMonths('2026-03-31', -1)).toBe('2026-02-28')
    expect(daysBetween('2026-10-01', '2026-11-01')).toBe(31); expect(isDay('2026-02-30')).toBe(false); expect(isDay('2026-2-3')).toBe(false)
  })
})

describe('tasks', () => {
  it('counts from the first date, then from the last service', () => {
    const t = task(), c = care({ tasks: [t] })
    expect(nextDue(c, t)).toBe('2026-01-31')
    markDone(c, t, '2026-03-10'); expect(nextDue(c, t)).toBe('2026-09-10')
    // An older service that is written down later does not move the date back.
    markDone(c, t, '2025-03-10'); expect(nextDue(c, t)).toBe('2026-09-10')
  })
  it('ends a task that is done only once', () => {
    const t = task({ every: null }), c = care({ tasks: [t] })
    expect(nextDue(c, t)).toBe('2026-01-31'); markDone(c, t, '2026-01-20'); expect(nextDue(c, t)).toBeNull(); expect(dueList({ care: [c] }, '2026-02-01')).toEqual([])
  })
  it('lists what is late first, and forgets a warranty that ended', () => {
    const h = { care: [care({ warranty: '2026-06-01', tasks: [task(), task({ id: 'u', first: '2026-02-10' })] }), care({ id: 'd', warranty: '2025-01-01' })] }
    expect(dueList(h, '2026-02-10').map(d => [d.task?.id, d.days])).toEqual([['t', -10], ['u', 0], [undefined, 111]])
    expect(lateCount(h, '2026-02-10')).toBe(2)
  })
})

describe('calendar', () => {
  const file = (c: Care, now = '2026-01-10', hour = 8) => calendarFile({ name: 'Casa; minha', care: [c] }, now, words, new Date(2026, 0, 10, hour))
  it('writes whole days, a repeat and an alarm', () => {
    const s = file(care({ tasks: [task({ first: '2026-01-15' })] }))
    for (const line of ['UID:t@planta', 'DTSTART;VALUE=DATE:20260115', 'DTEND;VALUE=DATE:20260116', 'RRULE:FREQ=MONTHLY;INTERVAL=6', 'TRIGGER:PT9H', 'SUMMARY:Filtro: Geladeira', 'X-WR-CALNAME:Casa\\; minha', `DTSTAMP:${new Date(2026, 0, 10, 8).toISOString().replace(/[-:]/g, '').slice(0, 15)}Z`]) expect(s.split('\r\n')).toContain(line)
  })
  it('does not skip short months', () => {
    expect(file(care({ tasks: [task({ every: 1 })] }))).toContain('RRULE:FREQ=MONTHLY;INTERVAL=1;BYMONTHDAY=28,29,30,31;BYSETPOS=-1')
    expect(file(care({ tasks: [task({ every: 2, unit: 'year', first: '2028-02-29' })] }))).toContain('INTERVAL=24;BYMONTHDAY=28,29;BYSETPOS=-1')
  })
  it('puts a late task on today, so that the alarm rings', () => {
    const s = file(care({ tasks: [task({ first: '2025-12-01' })] })); expect(s).toContain('DTSTART;VALUE=DATE:20260110'); expect(s).toContain('DESCRIPTION:Venceu 2025-12-01')
  })
  it('never puts an alarm in the past', () => {
    // At ten in the morning the alarm of today is over.
    expect(file(care({ tasks: [task({ first: '2026-01-10' })] }), '2026-01-10', 10)).toContain('DTSTART;VALUE=DATE:20260111')
    expect(file(care({ warranty: '2026-01-13' }), '2026-01-10', 10)).toContain('TRIGGER:-P1DT15H')
    expect(file(care({ warranty: '2026-01-13' }))).toContain('TRIGGER:-P2DT15H')
    expect(file(care({ warranty: '2026-01-11' }), '2026-01-10', 10)).toContain('TRIGGER:PT9H')
  })
  it('keeps lines to 75 bytes and letters whole', () => {
    const line = `SUMMARY:${'ção á€😀'.repeat(30)}`, out = fold(line)
    for (const l of out.split('\r\n')) expect(new TextEncoder().encode(l).length).toBeLessThanOrEqual(75)
    expect(out.replace(/\r\n /g, '')).toBe(line)
  })
})

describe('care in a home', () => {
  it('opens a home of version 2 without a loss', () => {
    const now = JSON.parse(JSON.stringify(demoHome('pt'))) as Home, old = JSON.parse(JSON.stringify(now)); delete old.care; delete old.seen; delete old.changed
    const { home, from } = importHome(JSON.stringify({ format: 'planta', version: 2, home: old, photos: {} }))
    expect(from).toBe(2); expect(home).toEqual({ ...now, care: [], seen: {}, changed: '' })
    expect(readHome(migrate(old, 2))).toEqual(home)
  })
  it('exports papers and receipts, also PDF files', async () => {
    const h = demoHome('pt'), pdf = new Blob(['%PDF-1.7 x'], { type: 'application/pdf' })
    h.photos.push({ id: 'a', name: 'nota.pdf', mime: 'application/pdf', w: 0, h: 0, added: '' }, { id: 'b', name: 'recibo.pdf', mime: 'application/pdf', w: 0, h: 0, added: '' })
    h.care[0].files.push('a'); h.care[0].log[0].files.push('b')
    expect([...usedPhotos(h)].sort()).toEqual(['a', 'b'])
    const { parts, missing } = await exportHome(h, async () => pdf), back = importHome(parts.join(''))
    expect(missing).toEqual([]); expect(back.home).toEqual(JSON.parse(JSON.stringify(h))); expect(await back.photos.get('b')!.text()).toBe('%PDF-1.7 x'); expect(back.photos.get('a')!.type).toBe('application/pdf')
  })
  it('keeps the record when the thing goes away', () => {
    const h = demoHome('pt'), c = h.care.find(x => x.at?.t === 'furniture')!
    h.floors[0].furniture = h.floors[0].furniture.filter(f => f.id !== c.at!.id); clearLostLinks(h)
    expect(h.care).toHaveLength(2); expect(c.at).toBeNull(); expect(() => readHome(JSON.parse(JSON.stringify(h)))).not.toThrow()
  })
  it('refuses a wrong date', () => {
    const h = JSON.parse(JSON.stringify(demoHome('pt'))); h.care[0].tasks[0].first = '2026-13-01'; expect(() => readHome(h)).toThrow(FileError)
  })
})

describe('two copies of one home', () => {
  const at = (seen: Record<string, number>, name = 'x'): Home => ({ ...newHome(name, 'T'), id: 'h', floors: [], seen })
  it('knows the newer one from the marks of the devices', () => {
    expect(relation(at({ pc: 1 }), at({ pc: 1, phone: 2 }, 'y'))).toBe('fileNewer'); expect(relation(at({ pc: 3, phone: 2 }), at({ pc: 1, phone: 2 }, 'y'))).toBe('hereNewer')
    expect(relation(at({ pc: 3 }), at({ pc: 1, phone: 2 }, 'y'))).toBe('both'); expect(relation(at({}), at({ pc: 1 }, 'y'))).toBe('unknown'); expect(relation(at({ pc: 1 }), at({ pc: 1 }, 'y'))).toBe('unknown')
    expect(relation(at({ pc: 1 }), at({ phone: 9 }))).toBe('same')
  })
  it('names the differences', () => {
    const a = demoHome('pt'), b = JSON.parse(JSON.stringify(a)) as Home
    b.things.push({ ...b.things[0], id: 'new', name: 'Alicate' }); b.things[1].at = null; b.things.shift(); b.floors[0].furniture[0].x += 5; b.care[0].note = 'x'
    expect(differences(a, b)).toEqual([
      { group: 'furniture', onlyHere: [], onlyFile: [], changed: [a.floors[0].furniture[0].name] },
      { group: 'things', onlyHere: [a.things[0].name], onlyFile: ['Alicate'], changed: [a.things[1].name] },
      { group: 'care', onlyHere: [], onlyFile: [], changed: [a.care[0].name] },
    ])
    expect(differences(a, JSON.parse(JSON.stringify(a)))).toEqual([])
  })
})
