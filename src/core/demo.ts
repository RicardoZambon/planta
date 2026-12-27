import { addDays, addMonths, newCare, today, type Day } from './care'
import type { Care, CareTarget, CareTask, Furniture, Home, How, InWall, OpeningKind, Parent, PlaceKind, PointKind, RouteKind, Side, Spot } from './types'
import { newFloor, newHome, uid } from './types'
import { furnitureKind, layerOf, pointStyle } from './catalog'
import { addRoomRect, routeStep } from './edit'
import { sideOf, toWall, frameOf, wallNear } from './walls'

/** An invented home. It shows every feature and belongs to nobody. */
export function demoHome(lang: 'pt' | 'en', now: Day = today()): Home {
  const t = (pt: string, en: string) => (lang === 'pt' ? pt : en)
  const home = newHome(t('Casa de exemplo', 'Example home'), t('Térreo', 'Ground floor'))
  const g = home.floors[0]
  const up = newFloor(t('Andar de cima', 'Upper floor'), 1)
  home.floors.push(up)

  const T = 15
  addRoomRect(g, { x: 0, y: 0 }, { x: 420, y: 400 }, T, t('Sala', 'Living room'))
  addRoomRect(g, { x: 435, y: 0 }, { x: 735, y: 300 }, T, t('Cozinha', 'Kitchen'))
  addRoomRect(g, { x: 435, y: 315 }, { x: 615, y: 545 }, T, t('Banheiro', 'Bathroom'))
  addRoomRect(g, { x: 630, y: 315 }, { x: 735, y: 545 }, T, t('Corredor', 'Hall'))
  addRoomRect(g, { x: 750, y: 0 }, { x: 1080, y: 545 }, T, t('Garagem', 'Garage'))
  addRoomRect(g, { x: 0, y: 415 }, { x: 420, y: 735 }, T, t('Quarto', 'Bedroom'))
  addRoomRect(up, { x: 0, y: 0 }, { x: 420, y: 400 }, T, t('Escritório', 'Office'))

  type F = typeof g
  /** A spot on the wall that is nearest to a point in a room. The side is the side of that point. */
  const on = (f: F, x: number, y: number, z: number, depth: number | null = 4): InWall => {
    const hit = wallNear(f, { x, y }, 30)!
    return { wall: hit.wall.id, s: hit.s, z, side: sideOf(hit.wall, { x, y }), depth }
  }
  const open = (f: F, kind: OpeningKind, x: number, y: number, w: number, h: number, sill: number, swingTo: { x: number; y: number }, hinge: { x: number; y: number }, sliding = false) => {
    const { wall } = wallNear(f, { x, y }, 30)!
    const fr = frameOf(wall)
    const s = toWall(fr, { x, y }).s
    const swing: Side = sideOf(wall, swingTo)
    f.openings.push({ id: uid(), wall: wall.id, kind, s, w, h, sill, hinge: toWall(fr, hinge).s < s ? 'a' : 'b', swing, sliding })
  }
  const zero = { x: 0, y: 0 }
  open(g, 'door', 60, -7, 90, 210, 0, { x: 60, y: 50 }, { x: 0, y: 0 })
  open(g, 'gap', 427, 200, 100, 215, 0, zero, zero)
  open(g, 'door', 350, 407, 80, 210, 0, { x: 350, y: 450 }, { x: 420, y: 407 })
  open(g, 'gap', 682, 307, 80, 210, 0, zero, zero)
  open(g, 'door', 622, 360, 70, 210, 0, { x: 580, y: 360 }, { x: 622, y: 315 })
  open(g, 'door', 742, 490, 80, 210, 0, { x: 800, y: 490 }, { x: 742, y: 545 })
  open(g, 'door', 915, -7, 260, 220, 0, zero, zero, true)
  open(g, 'window', -7, 200, 200, 120, 100, zero, zero, true)
  open(g, 'window', 560, -7, 120, 100, 110, zero, zero, true)
  open(g, 'window', 578, 552, 50, 60, 160, zero, zero)
  open(g, 'window', 210, 742, 160, 120, 100, zero, zero, true)
  open(up, 'door', 350, 407, 80, 210, 0, { x: 350, y: 350 }, { x: 420, y: 407 })
  open(up, 'window', 210, -7, 160, 120, 100, zero, zero, true)

  const BACK = { t: 0, r: 90, b: 180, l: 270 }
  /** Puts furniture with its back on a wall. `along` is its centre on that wall, `face` is the wall face. */
  const put = (f: F, kind: string, name: string, back: keyof typeof BACK, along: number, face: number, size: Partial<Furniture> = {}): Furniture => {
    const k = furnitureKind(kind)
    const w = size.w ?? k.w, d = size.d ?? k.d
    const at = { t: { x: along, y: face + d / 2 }, b: { x: along, y: face - d / 2 }, l: { x: face + d / 2, y: along }, r: { x: face - d / 2, y: along } }[back]
    const item: Furniture = { id: uid(), kind, name, ...at, z: size.z ?? k.z ?? 0, rot: BACK[back], w, d, h: size.h ?? k.h, color: k.color, photos: [], note: '' }
    f.furniture.push(item)
    return item
  }
  put(g, 'sofa', t('Sofá', 'Sofa'), 'b', 150, 400)
  const rack = put(g, 'tv', t('Rack da TV', 'TV stand'), 't', 230, 0)
  const book = put(g, 'shelf', t('Estante', 'Bookcase'), 'r', 70, 420, { w: 100 })
  const sinkBase = put(g, 'counter', t('Gabinete da pia', 'Sink cabinet'), 't', 560, 0, { w: 150 })
  put(g, 'kitchenSink', t('Pia da cozinha', 'Kitchen sink'), 't', 560, 5)
  put(g, 'stove', t('Fogão', 'Stove'), 't', 700, 0)
  put(g, 'fridge', t('Geladeira', 'Fridge'), 'l', 100, 435)
  const air = put(g, 'wallCabinet', t('Armário aéreo', 'Wall cabinet'), 'r', 130, 735, { w: 110 })
  put(g, 'table', t('Mesa da cozinha', 'Kitchen table'), 'b', 550, 295, { w: 100, d: 60 })
  put(g, 'toilet', t('Vaso sanitário', 'Toilet'), 'l', 420, 435)
  put(g, 'sink', t('Lavatório', 'Washbasin'), 'l', 350, 435)
  put(g, 'shower', t('Box do chuveiro', 'Shower'), 'b', 525, 545, { w: 178, d: 80 })
  const bed = put(g, 'bedDouble', t('Cama de casal', 'Double bed'), 'b', 210, 735)
  const night = put(g, 'nightstand', t('Criado-mudo', 'Bedside table'), 'b', 310, 735)
  const dresser = put(g, 'drawers', t('Cômoda', 'Chest of drawers'), 'l', 500, 0)
  const blue = put(g, 'cabinet', t('Armário azul', 'Blue cabinet'), 'r', 120, 1080, { w: 120 })
  blue.color = 3
  const bench = put(g, 'workbench', t('Bancada', 'Workbench'), 'r', 300, 1080)
  put(g, 'washer', t('Máquina de lavar', 'Washing machine'), 'b', 1040, 545)
  put(g, 'laundryTank', t('Tanque', 'Laundry sink'), 'b', 975, 545)
  const desk = put(up, 'desk', t('Escrivaninha', 'Desk'), 't', 200, 0)
  put(up, 'chair', t('Cadeira', 'Chair'), 'b', 200, 105)
  const files = put(up, 'shelf', t('Estante do escritório', 'Office shelves'), 'l', 200, 0)

  // --- Circuits ---
  const circuit = (name: string, breaker: string, amps: number) => { const c = { id: uid(), name, breaker, amps }; home.circuits.push(c); return c.id }
  const light = circuit(t('Iluminação', 'Lights'), '1', 10)
  const living = circuit(t('Tomadas sala e quarto', 'Living and bedroom sockets'), '2', 20)
  const kitchen = circuit(t('Tomadas cozinha', 'Kitchen sockets'), '3', 20)
  const shower = circuit(t('Chuveiro', 'Electric shower'), '4', 40)
  const cooling = circuit(t('Ar-condicionado', 'Air conditioning'), '5', 16)

  const SRC: Record<How, string> = {
    measured: t('Medido com trena antes do reboco', 'Measured with a tape before plaster'), photo: t('Visto em foto da obra', 'Seen in a photo of the works'),
    project: t('Projeto da obra', 'Building plans'), guess: t('Suposto pela posição da tomada', 'Guessed from the socket'),
  }
  const point = (f: F, kind: PointKind, at: Spot, how: How, circ: string | null = null, layer?: RouteKind, name = '') => {
    const p = pointStyle(kind)
    f.points.push({ id: uid(), kind, name, layer: layer ?? p.layer, at, w: p.w, h: p.h, circuit: circ, source: { how, note: SRC[how] }, photos: [] })
    return at
  }
  const route = (f: F, kind: RouteKind, name: string, spots: Spot[], how: How, circ: string | null = null, diameter?: number) => {
    const points: Spot[] = []
    for (const s of spots) points.push(...routeStep(f, points.at(-1) ?? null, s))
    f.routes.push({ id: uid(), kind, name, diameter: diameter ?? layerOf(kind).diameter, circuit: circ, points: points.map(p => ({ ...p })), source: { how, note: SRC[how] }, photos: [] })
  }
  const CEIL = 265
  const panel = point(g, 'panel', on(g, 730, 400, 150, 5), 'measured', null, undefined, t('Quadro de luz', 'Electrical panel'))
  // Living room and bedroom sockets, on one circuit
  const s1 = point(g, 'socket', on(g, 180, 5, 30), 'measured', living), s2 = point(g, 'socket', on(g, 280, 5, 30), 'measured', living)
  const s3 = point(g, 'socket', on(g, 300, 405, 30), 'photo', living), s4 = point(g, 'socket', on(g, 330, 730, 60), 'guess', living)
  route(g, 'conduit', t('Quadro até a sala', 'Panel to living room'), [panel, { x: 280, y: 200, z: CEIL }, s2], 'photo', living)
  route(g, 'conduit', t('Entre as tomadas da TV', 'Between the TV sockets'), [s2, s1], 'measured', living)
  route(g, 'conduit', t('Tomada do sofá', 'Sofa socket'), [{ x: 280, y: 200, z: CEIL }, s3], 'photo', living)
  void s4
  const k1 = point(g, 'socket', on(g, 480, 5, 110), 'project', kitchen), k2 = point(g, 'socket', on(g, 640, 5, 110), 'project', kitchen), k3 = point(g, 'socket', on(g, 440, 80, 110), 'project', kitchen)
  route(g, 'conduit', t('Tomadas da cozinha', 'Kitchen sockets'), [panel, { x: 640, y: 200, z: CEIL }, k2, k1, k3], 'project', kitchen, 2)
  const lamp1 = point(g, 'light', { x: 210, y: 200, z: 260 }, 'measured', light), sw1 = point(g, 'switch', on(g, 130, 5, 110), 'measured', light)
  route(g, 'conduit', t('Luz da sala', 'Living room light'), [panel, lamp1, sw1], 'photo', light, 2)
  point(g, 'light', { x: 585, y: 150, z: 260 }, 'project', light); point(g, 'light', { x: 525, y: 430, z: 260 }, 'project', light)
  point(g, 'switch', on(g, 610, 420, 110), 'measured', light); point(g, 'box4x4', on(g, 1075, 400, 110), 'measured', living)
  const sh = point(g, 'socket', on(g, 435, 520, 220), 'measured', shower, undefined, t('Ponto do chuveiro', 'Shower outlet'))
  route(g, 'conduit', t('Fio do chuveiro', 'Shower wiring'), [panel, { x: 600, y: 430, z: CEIL }, { x: 470, y: 520, z: CEIL }, sh], 'measured', shower)

  // Bathroom water
  const main = point(g, 'valve', on(g, 440, 500, 180, 5), 'measured', null, 'cold', t('Registro geral do banheiro', 'Bathroom main valve'))
  const basin = point(g, 'tap', on(g, 435, 350, 60), 'measured', null, 'cold'), wc = point(g, 'tap', on(g, 435, 455, 20), 'measured', null, 'cold')
  const rain = point(g, 'tap', on(g, 500, 540, 210), 'measured', null, 'cold', t('Chuveiro', 'Shower')), mix = point(g, 'valve', on(g, 500, 540, 110), 'measured', null, 'cold', t('Registro do chuveiro', 'Shower valve'))
  route(g, 'cold', t('Água do banheiro', 'Bathroom water'), [{ x: 427, y: 500, z: CEIL }, main, { ...on(g, 435, 500, 60) }, basin], 'measured')
  route(g, 'cold', t('Água do vaso', 'Toilet water'), [on(g, 435, 455, 60), wc], 'measured')
  route(g, 'cold', t('Água do chuveiro', 'Shower water'), [on(g, 435, 500, 60), on(g, 500, 540, 60), mix, rain], 'measured')
  const heater = on(g, 1075, 470, 150)
  route(g, 'hot', t('Água quente do chuveiro', 'Shower hot water'), [heater, on(g, 1075, 470, CEIL), { x: 560, y: 500, z: CEIL }, on(g, 520, 540, CEIL), on(g, 520, 540, 110)], 'photo')
  // Kitchen water, gas and waste
  const tap = point(g, 'tap', on(g, 560, 5, 60), 'photo', null, 'cold')
  route(g, 'cold', t('Água da pia', 'Sink water'), [{ x: 632, y: 150, z: CEIL }, on(g, 632, 5, CEIL), on(g, 632, 5, 60), tap], 'photo')
  const gas = point(g, 'gasPoint', on(g, 700, 5, 70), 'project')
  route(g, 'gas', t('Gás do fogão', 'Stove gas'), [on(g, 1060, 5, 70), on(g, 1060, 5, 240), { ...(gas as InWall), z: 240 }, gas], 'project')
  const out = point(g, 'sewagePoint', on(g, 545, 5, 50), 'photo')
  route(g, 'sewage', t('Esgoto da pia', 'Sink waste'), [out, on(g, 545, 5, -10), { x: 545, y: -60, z: -12 }], 'photo')
  const drain = point(g, 'drain', { x: 525, y: 500, z: 0 }, 'measured')
  route(g, 'sewage', t('Ralo do box', 'Shower drain'), [{ ...drain, z: -10 }, { x: 480, y: 440, z: -12 }], 'measured', null, 5)
  route(g, 'sewage', t('Esgoto do vaso', 'Toilet waste'), [{ x: 470, y: 420, z: 0 }, { x: 470, y: 420, z: -15 }, { x: 480, y: 600, z: -18 }], 'project', null, 10)
  // Laundry
  point(g, 'tap', on(g, 975, 540, 110), 'measured', null, 'cold'); point(g, 'tap', on(g, 1040, 540, 90), 'measured', null, 'cold')
  route(g, 'cold', t('Água da lavanderia', 'Laundry water'), [on(g, 1040, 540, CEIL), on(g, 1040, 540, 90), on(g, 975, 540, 90), on(g, 975, 540, 110)], 'measured')
  // Network and air conditioning
  const n1 = point(g, 'netSocket', on(g, 230, 5, 30), 'measured'), n2 = point(up, 'netSocket', on(up, 260, 5, 30), 'measured')
  route(g, 'network', t('Rede até o escritório', 'Network to the office'), [n1, on(g, 230, 5, 275), on(g, 260, 5, 275), on(g, 260, 5, 300)], 'measured')
  route(up, 'network', t('Rede do escritório', 'Office network'), [on(up, 260, 5, 0), n2], 'measured')
  const ac = point(g, 'acPoint', on(g, 5, 640, 210), 'measured', cooling)
  route(g, 'ac', t('Linha do ar-condicionado', 'Air conditioner line'), [ac, on(g, 5, 640, 30)], 'measured')
  point(up, 'light', { x: 210, y: 200, z: 260 }, 'project', light); point(up, 'socket', on(up, 160, 5, 30), 'project', living)

  // --- Places and things ---
  let order = 0
  const place = (kind: PlaceKind, name: string, parent: Parent, col = 0, height: number | null = null): Parent => {
    const p = { id: uid(), kind, name, parent, col, height, order: order++, photos: [] }
    home.places.push(p)
    return { t: 'place', id: p.id }
  }
  const inside = (f: Furniture): Parent => ({ t: 'furniture', id: f.id })
  const thing = (name: string, at: Parent | null, tags: string[] = [], qty = 1, note = '', lent = '') => {
    home.things.push({ id: uid(), name, qty, at, tags, note, photos: [], loans: lent ? [{ id: uid(), to: lent, since: '2026-11-20', back: null }] : [] })
  }
  const tool = t('ferramenta', 'tool'), paint = t('pintura', 'painting'), doc = t('documento', 'document')
  const top = place('shelf', t('Prateleira de cima', 'Top shelf'), inside(blue), 0, 50), mid = place('shelf', t('Prateleira do meio', 'Middle shelf'), inside(blue))
  const d1 = place('drawer', t('Gaveta 1', 'Drawer 1'), inside(blue), 0, 25), d2 = place('drawer', t('Gaveta 2', 'Drawer 2'), inside(blue), 0, 25)
  const tall = place('door', t('Porta alta', 'Tall door'), inside(blue), 1)
  const bits = place('box', t('Maleta de brocas', 'Drill bit case'), d2)
  const wood = place('box', t('Divisória de madeira', 'Wood section'), bits)
  thing(t('Furadeira', 'Drill'), d2, [tool, t('elétrica', 'electric')], 1, t('Bivolt. O mandril fica na maleta.', 'The chuck key is in the case.'))
  thing(t('Broca de vídea 6 mm', 'Masonry bit 6 mm'), bits, [tool], 4); thing(t('Broca de vídea 8 mm', 'Masonry bit 8 mm'), bits, [tool], 2); thing(t('Broca de madeira 5 mm', 'Wood bit 5 mm'), wood, [tool], 3)
  thing(t('Bucha 8 mm', 'Wall plug 8 mm'), d1, [tool], 40); thing(t('Parafuso 5 x 50', 'Screw 5 x 50'), d1, [tool], 60); thing(t('Trena 5 m', 'Tape measure 5 m'), d1, [tool])
  thing(t('Lixadeira', 'Sander'), mid, [tool], 1, '', t('Vizinho do lado', 'Next-door neighbour')); thing(t('Serra tico-tico', 'Jigsaw'), mid, [tool])
  thing(t('Lata de tinta branca', 'White paint'), top, [paint], 2, t('Tinta das paredes da sala', 'Living room walls')); thing(t('Rolo de pintura', 'Paint roller'), top, [paint], 2)
  thing(t('Vassoura', 'Broom'), tall); thing(t('Escada de alumínio', 'Aluminium ladder'), { t: 'room', id: g.rooms[4].id }, [tool])
  const bd = place('drawer', t('Gaveta da bancada', 'Bench drawer'), inside(bench), 0, 20); thing(t('Martelo', 'Hammer'), bd, [tool]); thing(t('Chave de fenda', 'Screwdriver'), bd, [tool], 6); place('shelf', t('Embaixo da bancada', 'Under the bench'), inside(bench))
  const a1 = place('door', t('Porta esquerda', 'Left door'), inside(air)), a2 = place('door', t('Porta direita', 'Right door'), inside(air), 1); thing(t('Formas de bolo', 'Cake tins'), a1, [], 3); thing(t('Copos', 'Glasses'), a2, [], 12)
  const sb = place('door', t('Embaixo da pia', 'Under the sink'), inside(sinkBase)), cut = place('drawer', t('Gaveta de talheres', 'Cutlery drawer'), inside(sinkBase), 1); thing(t('Detergente', 'Washing-up liquid'), sb, [], 3); thing(t('Saca-rolhas', 'Corkscrew'), cut); place('drawer', t('Gaveta de panos', 'Cloth drawer'), inside(sinkBase), 1)
  for (let i = 1; i <= 4; i++) place('drawer', t(`Gaveta ${i}`, `Drawer ${i}`), inside(dresser))
  thing(t('Pilhas AA', 'AA batteries'), place('drawer', t('Gaveta', 'Drawer'), inside(night)), [], 8); thing(t('Cobertor', 'Blanket'), inside(bed), [], 2)
  for (let i = 1; i <= 4; i++) place('shelf', t(`Prateleira ${i}`, `Shelf ${i}`), inside(book)); thing(t('Jogos de tabuleiro', 'Board games'), inside(book), [], 5); thing(t('Controle do videogame', 'Game controller'), inside(rack), [], 2)
  const pasta = place('shelf', t('Prateleira das pastas', 'Folder shelf'), inside(files)); place('shelf', t('Prateleira dos livros', 'Book shelf'), inside(files)); thing(t('Manual da geladeira', 'Fridge manual'), pasta, [doc]); thing(t('Notas fiscais', 'Receipts'), pasta, [doc])
  thing(t('Grampeador', 'Stapler'), place('drawer', t('Gaveta da escrivaninha', 'Desk drawer'), inside(desk), 0, 20)); thing(t('Chave reserva', 'Spare key'), null)

  // --- Care: the dates move with the day, so that the example always shows something late and something soon. ---
  const care = (at: CareTarget, name: string, more: Partial<Care>) => { const c = { ...newCare(at, name), ...more }; home.care.push(c); return c }
  const task = (name: string, every: number, first: Day): CareTask => ({ id: uid(), name, every, unit: 'month', first })
  const clean = task(t('Limpar o ar-condicionado', 'Clean the air conditioner'), 6, addMonths(now, -12))
  care({ t: 'point', id: g.points.find(p => p.kind === 'acPoint')!.id }, t('Ar-condicionado do quarto', 'Bedroom air conditioner'), {
    bought: addMonths(now, -20), warranty: addMonths(now, 4), tasks: [clean],
    log: [{ id: uid(), date: addDays(addMonths(now, -6), -4), task: clean.id, text: t('Limpeza com técnico', 'Cleaned by a technician'), files: [] }],
  })
  const fridge = g.furniture.find(f => f.kind === 'fridge')
  if (fridge) care({ t: 'furniture', id: fridge.id }, fridge.name, { bought: addMonths(now, -10), warranty: addMonths(now, 2), tasks: [task(t('Trocar o filtro de água', 'Change the water filter'), 6, addDays(now, 12))] })
  return home
}
