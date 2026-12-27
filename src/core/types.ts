/** Lengths are centimetres. Plan: x grows right, y grows down. Height z starts at the finished floor. */
export interface Vec { x: number; y: number }
export interface Vec3 extends Vec { z: number }

export const FORMAT = 'planta'
export const VERSION = 4

export type Side = 'L' | 'R'
export type How = 'measured' | 'photo' | 'project' | 'guess'

/** How a hidden element is known. */
export interface Source { how: How; note: string }

export interface Wall {
  id: string
  a: Vec
  b: Vec
  thickness: number
  /** null means the ceiling height of the floor. */
  height: number | null
  photos: string[]
  note: string
}

export type OpeningKind = 'door' | 'window' | 'gap'
export interface Opening {
  id: string
  wall: string
  kind: OpeningKind
  /** Centre, along the wall from its end a. */
  s: number
  w: number
  h: number
  sill: number
  /** The wall end nearest to the hinge. */
  hinge: 'a' | 'b'
  /** The side the leaf opens to. */
  swing: Side
  sliding: boolean
}

export interface Room { id: string; name: string; at: Vec; color: number }

/**
 * A position in a wall. The depth goes from the face of `side` to the centre of the element.
 * A null depth is unknown.
 */
export interface InWall { wall: string; s: number; z: number; side: Side; depth: number | null }
/** A position in the floor, in the ceiling or in the open. */
export interface Free {
  x: number; y: number; z: number
  /** How far it can be from here, in cm. It stays when a wall goes away and the depth in it was not known. */
  spread?: number
}
export type Spot = InWall | Free

export type RouteKind = 'cold' | 'hot' | 'sewage' | 'gas' | 'conduit' | 'network' | 'ac'
export interface Route {
  id: string
  kind: RouteKind
  name: string
  /** Outside diameter in cm. */
  diameter: number
  circuit: string | null
  points: Spot[]
  source: Source
  photos: string[]
}

export type PointKind =
  | 'socket' | 'switch' | 'box4x2' | 'box4x4' | 'light' | 'panel'
  | 'tap' | 'valve' | 'drain' | 'sewagePoint' | 'gasPoint' | 'netSocket' | 'acPoint'
export interface Point {
  id: string
  kind: PointKind
  name: string
  layer: RouteKind
  at: Spot
  w: number
  h: number
  circuit: string | null
  source: Source
  photos: string[]
}

export interface Furniture {
  id: string
  kind: string
  name: string
  /** Centre of the footprint. */
  x: number
  y: number
  /** Bottom, above the floor. */
  z: number
  /** Degrees, clockwise on the plan. At 0 the back faces up (-y). */
  rot: number
  w: number
  d: number
  h: number
  color: number
  photos: string[]
  note: string
}

export interface PlanImage {
  photo: string
  x: number
  y: number
  cmPerPx: number
  w: number
  h: number
  opacity: number
  visible: boolean
}

export interface Floor {
  id: string
  name: string
  /** 0 is the ground floor. */
  level: number
  height: number
  /** Thickness of the slab above this floor. */
  slab: number
  walls: Wall[]
  openings: Opening[]
  rooms: Room[]
  furniture: Furniture[]
  routes: Route[]
  points: Point[]
  image: PlanImage | null
}

export interface Circuit { id: string; name: string; breaker: string; amps: number | null }

export type PlaceKind = 'shelf' | 'drawer' | 'door' | 'box'
export type Parent = { t: 'room' | 'furniture' | 'place'; id: string }
export interface Place {
  id: string
  kind: PlaceKind
  name: string
  parent: Parent
  /** Column in the front of the furniture, from the left. */
  col: number
  /** Height in cm, or null to share the free height. */
  height: number | null
  order: number
  photos: string[]
}

export interface Loan { id: string; to: string; since: string; back: string | null }
export interface Thing {
  id: string
  name: string
  qty: number
  /** null means that the place is not known. */
  at: Parent | null
  tags: string[]
  note: string
  photos: string[]
  loans: Loan[]
}

/** What a care record belongs to. */
export type CareTarget = { t: 'furniture' | 'thing' | 'room' | 'route' | 'point'; id: string }
export interface CareTask {
  id: string
  name: string
  /** Null for a task that is done only once. */
  every: number | null
  unit: 'day' | 'month' | 'year'
  /** When it is due for the first time. After that, the last service counts. */
  first: string
}
/** One service that was done. `task` is the id of the task that it completes. */
export interface Service { id: string; date: string; task: string | null; text: string; files: string[] }
/** Warranty, papers, tasks and services of one thing in the home. */
export interface Care {
  id: string
  /** Null when the thing is gone. The record stays, with its papers. */
  at: CareTarget | null
  name: string
  bought: string | null
  warranty: string | null
  tasks: CareTask[]
  log: Service[]
  files: string[]
  note: string
}

/** A photo or a PDF. The data is stored apart. */
export interface PhotoInfo { id: string; name: string; mime: string; w: number; h: number; added: string }

export type ClashGroup = 'home' | 'floors' | 'walls' | 'openings' | 'rooms' | 'furniture' | 'routes' | 'points' | 'circuits' | 'places' | 'things' | 'care'
/** Two people changed the same thing apart from each other. One version is in the home, and this is the other one. */
export interface Clash {
  id: string
  at: string
  group: ClashGroup
  floor: string | null
  item: string
  name: string
  /** Who made the version that was set aside, or who removed the thing. */
  by: string
  /** The fields that are different. */
  fields: string[]
  /** The whole other version. Null when the other person removed the thing. */
  other: unknown
  /** Pipes and points of the other version, with their walls. The drill check reads them. */
  hidden: { walls: Wall[]; routes: Route[]; points: Point[] }
}

export interface Home {
  id: string
  name: string
  floors: Floor[]
  circuits: Circuit[]
  places: Place[]
  things: Thing[]
  care: Care[]
  clashes: Clash[]
  photos: PhotoInfo[]
  /** The last change that each device made. Two copies are compared with it. */
  seen: Record<string, number>
  /** When it was last changed, for people to read. */
  changed: string
}

export const inWall = (p: Spot): p is InWall => 'wall' in p

let counter = 0
export function uid(): string {
  counter = (counter + 1) % 1296
  return Date.now().toString(36) + counter.toString(36).padStart(2, '0') + Math.random().toString(36).slice(2, 6)
}

export function newFloor(name: string, level = 0): Floor {
  return { id: uid(), name, level, height: 260, slab: 15, walls: [], openings: [], rooms: [], furniture: [], routes: [], points: [], image: null }
}

export function newHome(name: string, floorName: string): Home {
  return { id: uid(), name, floors: [newFloor(floorName)], circuits: [], places: [], things: [], care: [], clashes: [], photos: [], seen: {}, changed: '' }
}
