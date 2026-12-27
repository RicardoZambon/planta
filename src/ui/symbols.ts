/** Plan drawings of furniture, around the centre. The back is at -d/2. `soft` parts are only thin lines. */
export function planSymbol(kind: string, w: number, d: number): { body: string; soft: string } {
  const x = w / 2, y = d / 2
  const rect = (a: number, b: number, c: number, e: number, r = 0) => {
    r = Math.min(r, (c - a) / 2, (e - b) / 2)
    return r > 0.5 ? `M${a + r} ${b}H${c - r}Q${c} ${b} ${c} ${b + r}V${e - r}Q${c} ${e} ${c - r} ${e}H${a + r}Q${a} ${e} ${a} ${e - r}V${b + r}Q${a} ${b} ${a + r} ${b}Z` : `M${a} ${b}H${c}V${e}H${a}Z`
  }
  const oval = (cx: number, cy: number, rx: number, ry: number) => `M${cx - rx} ${cy}A${rx} ${ry} 0 1 0 ${cx + rx} ${cy}A${rx} ${ry} 0 1 0 ${cx - rx} ${cy}Z`
  const all = rect(-x, -y, x, y)
  switch (kind) {
    case 'wardrobe': return { body: all, soft: `M${-x + 4} 0H${x - 4}` + Array.from({ length: Math.max(2, Math.floor(w / 14)) }, (_, i, n = Math.max(2, Math.floor(w / 14))) => { const c = -x + (w * (i + 0.5)) / n; return `M${c - 2} ${-y * 0.7}L${c + 2} ${y * 0.7}` }).join('') }
    case 'cabinet': case 'counter': case 'box': return { body: all, soft: `M${-x} ${y - 3}H${x}M0 ${y - 3}V${y}` }
    case 'wallCabinet': return { body: all, soft: `M${-x} ${-y}L${x} ${y}M${x} ${-y}L${-x} ${y}` }
    case 'drawers': case 'nightstand': return { body: all, soft: `M${-x} ${y - 4}H${x}M${-w * 0.12} ${y - 1.5}H${w * 0.12}` }
    case 'shelf': return { body: all, soft: `M${-x + 2} ${-y + 2}V${y}M${x - 2} ${-y + 2}V${y}M0 ${-y}V${y}` }
    case 'desk': case 'workbench': return { body: all, soft: `M${-x + 5} ${-y + 5}H${x - 5}V${y - 5}H${-x + 5}Z` }
    case 'table': return { body: rect(-x, -y, x, y, 6), soft: '' }
    case 'chair': return { body: rect(-x, -y, x, y, 6), soft: `M${-x + 3} ${-y + 7}H${x - 3}` }
    case 'tv': return { body: all, soft: `M${-x * 0.75} -1H${x * 0.75}V2H${-x * 0.75}Z` }
    case 'sofa': { const a = Math.min(18, w * 0.12), b = d * 0.27; return { body: rect(-x, -y, x, y, 8), soft: `M${-x + a} ${y}V${-y + b}H${x - a}V${y}M0 ${-y + b}V${y}` } }
    case 'bedDouble': case 'bedSingle': {
      const two = kind === 'bedDouble', p = two ? w / 2 - 12 : w - 20
      return { body: rect(-x, -y, x, y, 4), soft: (two ? rect(-x + 8, -y + 10, -x + 8 + p, -y + 45, 6) + rect(x - 8 - p, -y + 10, x - 8, -y + 45, 6) : rect(-p / 2, -y + 10, p / 2, -y + 45, 6)) + `M${-x} ${-y + 62}H${x}` }
    }
    case 'fridge': return { body: rect(-x, -y, x, y, 3), soft: `M${-x} ${y - 6}H${x}M${x - 8} ${y - 3}H${x - 24}M0 ${-y + 10}V${y - 16}M${-x * 0.5} ${-6}L${x * 0.5} ${6}M${x * 0.5} ${-6}L${-x * 0.5} ${6}` }
    case 'stove': { const r = Math.min(w, d) * 0.15; return { body: all, soft: [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([a, b]) => oval(a * w * 0.23, b * d * 0.21 - 2, r, r)).join('') + `M${-x} ${y - 6}H${x}` } }
    case 'kitchenSink': return { body: rect(-x, -y, x, y, 5), soft: rect(-x + 5, -y + 9, x - 5, y - 4, 7) + `M0 ${-y + 3}V${-y + 15}` }
    case 'laundryTank': return { body: rect(-x, -y, x, y, 3), soft: rect(-x + 5, -y + 9, x - 5, y - 5, 4) + `M${-x + 9} ${y - 12}H${x - 9}M${-x + 9} ${y - 17}H${x - 9}M0 ${-y + 3}V${-y + 13}` }
    case 'sink': return { body: rect(-x, -y, x, y, 10), soft: oval(0, 3, w * 0.36, d * 0.3) + `M0 ${-y + 2}V${-y + 13}` }
    case 'washer': return { body: rect(-x, -y, x, y, 3), soft: oval(0, 3, w * 0.33, w * 0.33) + `M${-x} ${-y + 9}H${x}` }
    case 'toilet': { const t = d * 0.3; return { body: rect(-x, -y, x, -y + t, 3) + oval(0, (-y + t + y) / 2, x * 0.94, (d - t) / 2), soft: oval(0, (-y + t + y) / 2 + 1, x * 0.62, (d - t) * 0.34) } }
    case 'shower': return { body: all, soft: `M${-x} ${-y}L${x} ${y}M${x} ${-y}L${-x} ${y}` + oval(0, 0, 6, 6) }
    default: return { body: all, soft: '' }
  }
}
export const FILLS = ['#efdcbb', '#d9e4f2', '#f4f7f6', '#a9c4dc', '#c9dfc5', '#e9c3b8', '#d8cde6']
export const ROOM_FILLS = ['#ffffff', '#f7faf3', '#f1f7fb', '#fbf6ee', '#f8f3f9', '#eff8f5']
