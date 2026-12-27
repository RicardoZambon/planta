import type { How } from '../core/types'
export const HOWS: { how: How; pt: string; en: string; ptShort: string; enShort: string }[] = [
  { how: 'measured', pt: 'Medido no lugar', en: 'Measured on site', ptShort: 'medido', enShort: 'measured' },
  { how: 'photo', pt: 'Visto em foto', en: 'Seen in a photo', ptShort: 'visto em foto', enShort: 'seen in a photo' },
  { how: 'project', pt: 'Tirado do projeto', en: 'Taken from the plans', ptShort: 'tirado do projeto', enShort: 'taken from the plans' },
  { how: 'guess', pt: 'Suposto', en: 'Guessed', ptShort: 'suposto', enShort: 'guessed' },
]
export const howText = (h: How, lang: 'pt' | 'en') => { const x = HOWS.find(v => v.how === h)!; return lang === 'pt' ? x.ptShort : x.enShort }
