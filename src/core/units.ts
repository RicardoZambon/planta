/** Reads a length and returns centimetres. A bare number is in centimetres. Returns null for other text. */
export function parseLength(text: string): number | null {
  const m = /^\s*(-?\d+(?:[.,]\d+)?|-?[.,]\d+)\s*(mm|cm|m)?\s*$/i.exec(text)
  if (!m) return null
  const n = Number(m[1].replace(',', '.'))
  if (!Number.isFinite(n)) return null
  const unit = m[2]?.toLowerCase()
  const cm = unit === 'm' ? n * 100 : unit === 'mm' ? n / 10 : n
  return Math.round(cm * 100) / 100
}

/** Reads "350 x 400" or "3,5m x 4m". Two small numbers without a unit are metres, because no room has a side of 4 cm. */
export function parseSize(text: string): [number, number] | null {
  const parts = text.split(/\s*[x×*]\s*/i)
  if (parts.length !== 2) return null
  const a = parseLength(parts[0]), b = parseLength(parts[1])
  if (a === null || b === null || a <= 0 || b <= 0) return null
  return a < 20 && b < 20 && !/[a-z]/i.test(text.replace(/x/gi, '')) ? [a * 100, b * 100] : [a, b]
}

const num = (n: number, digits: number, lang: string) =>
  n.toLocaleString(lang === 'en' ? 'en-GB' : 'pt-BR', { maximumFractionDigits: digits, useGrouping: false })

/** "85 cm" under one metre, "3,45 m" over it. */
export function formatLength(cm: number, lang = 'pt', unit: 'auto' | 'cm' = 'auto'): string {
  const r = Math.round(cm * 10) / 10
  if (unit === 'cm' || Math.abs(r) < 100) return `${num(r, 1, lang)} cm`
  return `${(r / 100).toLocaleString(lang === 'en' ? 'en-GB' : 'pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 3, useGrouping: false })} m`
}
export const formatNumber = (n: number, lang = 'pt') => num(Math.round(n * 10) / 10, 1, lang)
export const formatArea = (cm2: number, lang = 'pt') =>
  `${(cm2 / 10000).toLocaleString(lang === 'en' ? 'en-GB' : 'pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} m²`
