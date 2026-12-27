import type { PlaceKind, PointKind, RouteKind } from './types'

export interface FurnitureKind {
  kind: string
  pt: string
  en: string
  w: number
  d: number
  h: number
  z?: number
  /** Can hold places and things. */
  storage?: boolean
  /** Other kinds that can share the same space, such as a chair under a table. */
  shares?: string[]
  color: number
}

/** Starting sizes only. The user changes them to the real ones. */
export const FURNITURE: FurnitureKind[] = [
  { kind: 'wardrobe', pt: 'Guarda-roupa', en: 'Wardrobe', w: 180, d: 60, h: 220, storage: true, color: 0 },
  { kind: 'cabinet', pt: 'Armário', en: 'Cabinet', w: 90, d: 45, h: 180, storage: true, color: 0 },
  { kind: 'counter', pt: 'Gabinete', en: 'Base cabinet', w: 120, d: 55, h: 85, storage: true, shares: ['kitchenSink', 'sink'], color: 0 },
  { kind: 'wallCabinet', pt: 'Armário aéreo', en: 'Wall cabinet', w: 120, d: 35, h: 60, z: 145, storage: true, color: 0 },
  { kind: 'drawers', pt: 'Cômoda / gaveteiro', en: 'Chest of drawers', w: 100, d: 45, h: 85, storage: true, color: 0 },
  { kind: 'shelf', pt: 'Estante', en: 'Shelves', w: 90, d: 35, h: 180, storage: true, color: 0 },
  { kind: 'desk', pt: 'Escrivaninha', en: 'Desk', w: 120, d: 60, h: 75, storage: true, shares: ['chair'], color: 0 },
  { kind: 'workbench', pt: 'Bancada', en: 'Workbench', w: 150, d: 60, h: 90, storage: true, shares: ['chair'], color: 0 },
  { kind: 'nightstand', pt: 'Criado-mudo', en: 'Bedside table', w: 45, d: 40, h: 55, storage: true, color: 0 },
  { kind: 'bedDouble', pt: 'Cama de casal', en: 'Double bed', w: 138, d: 198, h: 55, storage: true, color: 1 },
  { kind: 'bedSingle', pt: 'Cama de solteiro', en: 'Single bed', w: 88, d: 198, h: 55, storage: true, color: 1 },
  { kind: 'sofa', pt: 'Sofá', en: 'Sofa', w: 200, d: 90, h: 85, color: 1 },
  { kind: 'table', pt: 'Mesa', en: 'Table', w: 140, d: 80, h: 76, shares: ['chair'], color: 0 },
  { kind: 'chair', pt: 'Cadeira', en: 'Chair', w: 45, d: 48, h: 88, shares: ['table', 'desk', 'workbench'], color: 0 },
  { kind: 'tv', pt: 'Rack de TV', en: 'TV stand', w: 160, d: 40, h: 50, storage: true, color: 0 },
  { kind: 'fridge', pt: 'Geladeira', en: 'Fridge', w: 70, d: 70, h: 180, storage: true, color: 2 },
  { kind: 'stove', pt: 'Fogão', en: 'Stove', w: 58, d: 62, h: 90, color: 2 },
  { kind: 'kitchenSink', pt: 'Pia de cozinha', en: 'Kitchen sink', w: 60, d: 45, h: 20, z: 72, shares: ['counter'], color: 2 },
  { kind: 'washer', pt: 'Máquina de lavar', en: 'Washing machine', w: 62, d: 66, h: 105, color: 2 },
  { kind: 'laundryTank', pt: 'Tanque', en: 'Laundry sink', w: 55, d: 50, h: 85, color: 2 },
  { kind: 'sink', pt: 'Lavatório', en: 'Washbasin', w: 50, d: 40, h: 85, shares: ['counter'], color: 2 },
  { kind: 'toilet', pt: 'Vaso sanitário', en: 'Toilet', w: 38, d: 66, h: 78, color: 2 },
  { kind: 'shower', pt: 'Box de chuveiro', en: 'Shower', w: 90, d: 90, h: 200, color: 2 },
  { kind: 'box', pt: 'Caixa / baú', en: 'Box / chest', w: 60, d: 40, h: 40, storage: true, color: 0 },
]
const byKind = new Map(FURNITURE.map(f => [f.kind, f]))
export const furnitureKind = (kind: string): FurnitureKind => byKind.get(kind) ?? { kind, pt: 'Móvel', en: 'Furniture', w: 60, d: 60, h: 80, storage: true, color: 0 }

export interface LayerStyle {
  kind: RouteKind
  pt: string
  en: string
  color: string
  /** Line pattern in cm on the drawing. */
  dash: string
  /** Letter inside the sign, so that colour is not the only clue. */
  pt1: string
  en1: string
  /** Shape of the sign. */
  shape: 'drop' | 'flame' | 'square' | 'hex' | 'bolt' | 'diamond' | 'star'
  diameter: number
}
export const LAYERS: LayerStyle[] = [
  { kind: 'cold', pt: 'Água fria', en: 'Cold water', color: '#1f6fc4', dash: '', pt1: 'F', en1: 'C', shape: 'drop', diameter: 2.5 },
  { kind: 'hot', pt: 'Água quente', en: 'Hot water', color: '#c8322b', dash: '14 4', pt1: 'Q', en1: 'H', shape: 'flame', diameter: 2.2 },
  { kind: 'sewage', pt: 'Esgoto', en: 'Sewage', color: '#76502f', dash: '26 5 4 5', pt1: 'E', en1: 'S', shape: 'square', diameter: 5 },
  { kind: 'gas', pt: 'Gás', en: 'Gas', color: '#9a7400', dash: '16 5 2 5 2 5', pt1: 'G', en1: 'G', shape: 'hex', diameter: 2 },
  { kind: 'conduit', pt: 'Conduíte elétrico', en: 'Electrical conduit', color: '#7a35a8', dash: '7 5', pt1: 'Z', en1: 'Z', shape: 'bolt', diameter: 2.5 },
  { kind: 'network', pt: 'Rede e dados', en: 'Network', color: '#0b7f7a', dash: '2 4', pt1: 'R', en1: 'N', shape: 'diamond', diameter: 2 },
  { kind: 'ac', pt: 'Ar-condicionado', en: 'Air conditioning', color: '#47607a', dash: '20 4 8 4', pt1: 'A', en1: 'A', shape: 'star', diameter: 6 },
]
const layerMap = new Map(LAYERS.map(l => [l.kind, l]))
export const layerOf = (k: RouteKind) => layerMap.get(k)!

export interface PointStyle {
  kind: PointKind
  pt: string
  en: string
  layer: RouteKind
  w: number
  h: number
  /** Usual heights in cm that the user can start from. They are habits, not a norm. */
  heights: { z: number; pt: string; en: string }[]
  /** Where it usually is. */
  on: 'wall' | 'floor' | 'ceiling'
}
export const POINTS: PointStyle[] = [
  { kind: 'socket', pt: 'Tomada', en: 'Socket', layer: 'conduit', w: 7.5, h: 12, on: 'wall', heights: [{ z: 30, pt: 'baixa', en: 'low' }, { z: 110, pt: 'média', en: 'middle' }, { z: 220, pt: 'alta', en: 'high' }] },
  { kind: 'switch', pt: 'Interruptor', en: 'Switch', layer: 'conduit', w: 7.5, h: 12, on: 'wall', heights: [{ z: 110, pt: 'usual', en: 'usual' }] },
  { kind: 'box4x2', pt: 'Caixinha 4x2', en: '4x2 box', layer: 'conduit', w: 5.5, h: 10, on: 'wall', heights: [{ z: 30, pt: 'baixa', en: 'low' }, { z: 110, pt: 'média', en: 'middle' }] },
  { kind: 'box4x4', pt: 'Caixinha 4x4', en: '4x4 box', layer: 'conduit', w: 10, h: 10, on: 'wall', heights: [{ z: 30, pt: 'baixa', en: 'low' }, { z: 110, pt: 'média', en: 'middle' }] },
  { kind: 'light', pt: 'Ponto de luz', en: 'Light point', layer: 'conduit', w: 10, h: 10, on: 'ceiling', heights: [{ z: 200, pt: 'arandela', en: 'wall lamp' }] },
  { kind: 'panel', pt: 'Quadro de luz', en: 'Electrical panel', layer: 'conduit', w: 35, h: 45, on: 'wall', heights: [{ z: 150, pt: 'usual', en: 'usual' }] },
  { kind: 'tap', pt: 'Ponto de água', en: 'Water point', layer: 'cold', w: 5, h: 5, on: 'wall', heights: [{ z: 20, pt: 'vaso', en: 'toilet' }, { z: 60, pt: 'lavatório', en: 'basin' }, { z: 110, pt: 'pia ou máquina', en: 'sink or washer' }, { z: 210, pt: 'chuveiro', en: 'shower' }] },
  { kind: 'valve', pt: 'Registro', en: 'Shut-off valve', layer: 'cold', w: 8, h: 8, on: 'wall', heights: [{ z: 110, pt: 'chuveiro', en: 'shower' }, { z: 180, pt: 'geral', en: 'main' }] },
  { kind: 'drain', pt: 'Ralo', en: 'Floor drain', layer: 'sewage', w: 10, h: 10, on: 'floor', heights: [] },
  { kind: 'sewagePoint', pt: 'Saída de esgoto', en: 'Waste outlet', layer: 'sewage', w: 6, h: 6, on: 'wall', heights: [{ z: 50, pt: 'pia', en: 'sink' }, { z: 75, pt: 'máquina', en: 'washer' }] },
  { kind: 'gasPoint', pt: 'Ponto de gás', en: 'Gas point', layer: 'gas', w: 5, h: 5, on: 'wall', heights: [{ z: 70, pt: 'fogão', en: 'stove' }] },
  { kind: 'netSocket', pt: 'Tomada de rede', en: 'Network socket', layer: 'network', w: 7.5, h: 12, on: 'wall', heights: [{ z: 30, pt: 'baixa', en: 'low' }] },
  { kind: 'acPoint', pt: 'Espera de ar-condicionado', en: 'Air conditioner outlet', layer: 'ac', w: 25, h: 10, on: 'wall', heights: [{ z: 210, pt: 'usual', en: 'usual' }] },
]
const pointMap = new Map(POINTS.map(p => [p.kind, p]))
export const pointStyle = (k: PointKind) => pointMap.get(k)!

export const PLACE_KINDS: { kind: PlaceKind; pt: string; en: string }[] = [
  { kind: 'shelf', pt: 'Prateleira', en: 'Shelf' },
  { kind: 'drawer', pt: 'Gaveta', en: 'Drawer' },
  { kind: 'door', pt: 'Porta', en: 'Door' },
  { kind: 'box', pt: 'Caixa', en: 'Box' },
]
