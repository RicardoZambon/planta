import type { Care, CareTarget, CareTask, Home, Service } from './types'
import { uid } from './types'

/** Dates are plain days, such as 2026-12-27. They have no time and no time zone. */
export type Day = string

const parts = (d: Day) => d.split('-').map(Number) as [number, number, number]
const write = (t: number): Day => new Date(t).toISOString().slice(0, 10)
const time = (d: Day) => { const [y, m, n] = parts(d); return Date.UTC(y, m - 1, n) }

export function isDay(v: unknown): v is Day {
  return typeof v === 'string' && /^\d{4}-\d\d-\d\d$/.test(v) && !Number.isNaN(time(v)) && write(time(v)) === v
}
/** The day on the clock of this device. */
export const today = (now = new Date()): Day =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
export const addDays = (d: Day, n: number): Day => write(time(d) + n * 864e5)
/** One month after 31 January is the last day of February. */
export function addMonths(d: Day, n: number): Day {
  const [y, m, day] = parts(d)
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate()
  return write(Date.UTC(y, m - 1 + n, Math.min(day, last)))
}
export const daysBetween = (a: Day, b: Day) => Math.round((time(b) - time(a)) / 864e5)

const step = (d: Day, t: CareTask) => (t.unit === 'day' ? addDays(d, t.every!) : addMonths(d, t.every! * (t.unit === 'year' ? 12 : 1)))

/** The last time that a task was done. */
export const lastDone = (c: Care, t: CareTask): Day | null =>
  c.log.filter(s => s.task === t.id).reduce<Day | null>((m, s) => (m === null || s.date > m ? s.date : m), null)

/** When a task is due. Null for a task without repetition that was done. */
export function nextDue(c: Care, t: CareTask): Day | null {
  const last = lastDone(c, t)
  if (last === null) return t.first
  return t.every === null ? null : step(last, t)
}

export interface Due { care: Care; task: CareTask | null; date: Day; days: number }
/** Tasks that are due and warranties that did not end yet, the first ones first. `task` is null for a warranty. */
export function dueList(home: Pick<Home, 'care'>, now: Day): Due[] {
  const out: Due[] = []
  for (const care of home.care) {
    for (const task of care.tasks) {
      const date = nextDue(care, task)
      if (date) out.push({ care, task, date, days: daysBetween(now, date) })
    }
    if (care.warranty && care.warranty >= now) out.push({ care, task: null, date: care.warranty, days: daysBetween(now, care.warranty) })
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.care.name.localeCompare(b.care.name))
}
/** Tasks for today or earlier. */
export const lateCount = (home: Pick<Home, 'care'>, now: Day) => dueList(home, now).filter(d => d.task && d.days <= 0).length

export function newCare(at: CareTarget | null, name: string): Care {
  return { id: uid(), at, name, bought: null, warranty: null, tasks: [], log: [], files: [], note: '' }
}
export function markDone(c: Care, t: CareTask, date: Day): Service {
  const s: Service = { id: uid(), date, task: t.id, text: t.name, files: [] }
  c.log.push(s)
  return s
}

export function targetName(home: Home, at: CareTarget | null): string | null {
  if (!at) return null
  const list: { id: string; name: string }[] = at.t === 'thing' ? home.things
    : home.floors.flatMap(f => (at.t === 'furniture' ? f.furniture : at.t === 'room' ? f.rooms : at.t === 'route' ? f.routes : f.points) as { id: string; name: string }[])
  return list.find(x => x.id === at.id)?.name ?? null
}

// --- Calendar file ---

const escape = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
/** A line of a calendar file has at most 75 bytes. A letter with an accent has two and must stay whole. */
export function fold(line: string): string {
  const size = (c: string) => new TextEncoder().encode(c).length
  let out = '', n = 0
  for (const c of line) {
    if (n + size(c) > 75) { out += '\r\n '; n = 1 }
    out += c; n += size(c)
  }
  return out
}
const compact = (d: Day) => d.replace(/-/g, '')

function rule(t: CareTask, start: Day): string | null {
  if (t.every === null) return null
  if (t.unit === 'day') return `RRULE:FREQ=DAILY;INTERVAL=${t.every}`
  const day = parts(start)[2]
  const base = `RRULE:FREQ=MONTHLY;INTERVAL=${t.every * (t.unit === 'year' ? 12 : 1)}`
  // A plain rule for day 31 skips the short months. This one takes the last day that exists.
  return day <= 28 ? base : `${base};BYMONTHDAY=${Array.from({ length: day - 27 }, (_, i) => 28 + i).join(',')};BYSETPOS=-1`
}

/** Every open task and warranty as whole-day events, with an alarm at 9 in the morning. */
export function calendarFile(home: Pick<Home, 'care' | 'name'>, now: Day, words: { warranty: string; late: string }, stamp = new Date()): string {
  const at = stamp.toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z'
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Planta//Home care//EN', 'CALSCALE:GREGORIAN', `X-WR-CALNAME:${escape(home.name)}`]
  const event = (id: string, date: Day, title: string, note: string, repeat: string | null, alarm: string) => {
    lines.push('BEGIN:VEVENT', `UID:${id}@planta`, `DTSTAMP:${at}`, `SEQUENCE:${Math.floor(stamp.getTime() / 1000) % 2 ** 31}`, `DTSTART;VALUE=DATE:${compact(date)}`, `DTEND;VALUE=DATE:${compact(addDays(date, 1))}`,
      `SUMMARY:${escape(title)}`, ...(note ? [`DESCRIPTION:${escape(note)}`] : []), ...(repeat ? [repeat] : []), 'TRANSP:TRANSPARENT',
      'BEGIN:VALARM', 'ACTION:DISPLAY', `DESCRIPTION:${escape(title)}`, `TRIGGER:${alarm}`, 'END:VALARM', 'END:VEVENT')
  }
  const rung = stamp.getHours() >= 9
  for (const d of dueList(home, now)) {
    if (!d.task) {
      // Two weeks before, or as early as an alarm can still ring.
      const lead = Math.max(0, Math.min(14, d.days - (rung ? 1 : 0)))
      event(`${d.care.id}-warranty`, d.date, `${words.warranty}: ${d.care.name}`, d.care.note, null, lead ? `-P${lead - 1}DT15H` : 'PT9H')
      continue
    }
    // An alarm in the past would never ring. So a late task gets the next morning that comes.
    const soon = rung ? addDays(now, 1) : now, date = d.date < soon ? soon : d.date
    event(d.task.id, date, `${d.task.name}: ${d.care.name}`, d.days < 0 ? `${words.late} ${d.date}` : d.care.note, rule(d.task, date), 'PT9H')
  }
  lines.push('END:VCALENDAR')
  return lines.map(fold).join('\r\n') + '\r\n'
}
