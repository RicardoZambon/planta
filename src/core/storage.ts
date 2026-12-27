import type { Home } from './types'
import { VERSION } from './types'
import { migrate, readHome, usedPhotos } from './file'

export interface HomeInfo { id: string; name: string; saved: string }
export interface Loaded { home: Home; rev: number }

/** Somebody else, such as another tab, saved this home after it was loaded. */
export class ConflictError extends Error {}

/**
 * The only door to saved data. The app does not know what is behind it.
 * A later version can put a home server here.
 */
export interface HomeStorage {
  list(): Promise<HomeInfo[]>
  load(id: string): Promise<Loaded | null>
  /** Saves over revision `rev` and returns the new revision. 0 means a new home. Throws ConflictError. */
  save(home: Home, rev: number): Promise<number>
  remove(id: string): Promise<void>
  putPhoto(home: string, id: string, data: Blob): Promise<void>
  getPhoto(home: string, id: string): Promise<Blob | null>
  listPhotos(home: string): Promise<string[]>
  removePhotos(home: string, ids: string[]): Promise<void>
  /** The size of each photo and PDF of a home, in bytes. */
  sizes(home: string): Promise<Map<string, number>>
  /**
   * Saves a home with all its photos in one step, over any older copy.
   * A stored photo that the home uses stays when `photos` does not have it.
   * With `rev` it throws ConflictError when the saved copy is not that one. 0 means that there must be none.
   */
  replace(home: Home, photos: Map<string, Blob>, rev?: number): Promise<number>
}

interface Row { id: string; name: string; saved: string; rev: number; version: number; home: unknown }
const photoKey = (home: string, id: string) => `${home}/${id}`

/** Keeps data in memory. For tests, and for a browser that has no storage. */
export class MemoryStorage implements HomeStorage {
  readonly rows = new Map<string, Row>()
  private photos = new Map<string, Blob>()
  async list() { return [...this.rows.values()].map(({ id, name, saved }) => ({ id, name, saved })) }
  async load(id: string) {
    const r = this.rows.get(id)
    return r ? { home: readHome(migrate(r.home as Record<string, unknown>, r.version), true), rev: r.rev } : null
  }
  async save(home: Home, rev: number) {
    const old = this.rows.get(home.id)
    if ((old?.rev ?? 0) !== rev) throw new ConflictError()
    this.rows.set(home.id, row(home, rev + 1))
    return rev + 1
  }
  async remove(id: string) {
    this.rows.delete(id)
    for (const k of [...this.photos.keys()]) if (k.startsWith(`${id}/`)) this.photos.delete(k)
  }
  async putPhoto(home: string, id: string, data: Blob) { this.photos.set(photoKey(home, id), data) }
  async getPhoto(home: string, id: string) { return this.photos.get(photoKey(home, id)) ?? null }
  async listPhotos(home: string) { return [...this.photos.keys()].filter(k => k.startsWith(`${home}/`)).map(k => k.slice(home.length + 1)) }
  async removePhotos(home: string, ids: string[]) { for (const id of ids) this.photos.delete(photoKey(home, id)) }
  async sizes(home: string) { return new Map([...this.photos].filter(([k]) => k.startsWith(`${home}/`)).map(([k, b]) => [k.slice(home.length + 1), b.size])) }
  async replace(home: Home, photos: Map<string, Blob>, was?: number) {
    if (was !== undefined && (this.rows.get(home.id)?.rev ?? 0) !== was) throw new ConflictError()
    const rev = (this.rows.get(home.id)?.rev ?? 0) + 1
    const used = usedPhotos(home)
    await this.removePhotos(home.id, (await this.listPhotos(home.id)).filter(id => !used.has(id)))
    this.rows.set(home.id, row(home, rev))
    for (const [id, b] of photos) await this.putPhoto(home.id, id, b)
    return rev
  }
}

function row(home: Home, rev: number): Row {
  return { id: home.id, name: home.name, saved: new Date().toISOString(), rev, version: VERSION, home: JSON.parse(JSON.stringify(home)) }
}

const ask = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
const done = (t: IDBTransaction) => new Promise<void>((ok, no) => { t.oncomplete = () => ok(); t.onerror = () => no(t.error); t.onabort = () => no(t.error ?? new Error('aborted')) })
const range = (home: string) => IDBKeyRange.bound(`${home}/`, `${home}/\uffff`)

export class BrowserStorage implements HomeStorage {
  private db: IDBDatabase
  private name: string
  private constructor(db: IDBDatabase, name: string) { this.db = db; this.name = name }
  /** Browsers can close a database, for example on a phone that was asleep. Then it opens again. */
  private async start(stores: string | string[], mode: IDBTransactionMode = 'readonly'): Promise<IDBTransaction> {
    try { return this.db.transaction(stores, mode) } catch (e) {
      if ((e as Error).name !== 'InvalidStateError') throw e
      this.db = (await BrowserStorage.open(this.name)).db
      return this.db.transaction(stores, mode)
    }
  }

  static async open(name = 'planta'): Promise<BrowserStorage> {
    const r = indexedDB.open(name, 1)
    r.onupgradeneeded = () => { r.result.createObjectStore('homes', { keyPath: 'id' }); r.result.createObjectStore('photos') }
    const db = await ask(r)
    db.onversionchange = () => db.close()
    return new BrowserStorage(db, name)
  }
  async list() {
    const rows = await ask((await this.start('homes')).objectStore('homes').getAll() as IDBRequest<Row[]>)
    return rows.map(({ id, name, saved }) => ({ id, name, saved })).sort((a, b) => b.saved.localeCompare(a.saved))
  }
  async load(id: string) {
    const r = await ask((await this.start('homes')).objectStore('homes').get(id) as IDBRequest<Row | undefined>)
    return r ? { home: readHome(migrate(r.home as Record<string, unknown>, r.version), true), rev: r.rev } : null
  }
  async save(home: Home, rev: number) {
    const next = row(home, rev + 1)
    const t = await this.start('homes', 'readwrite'), s = t.objectStore('homes')
    const end = done(t)
    // The read and the write are in one transaction, so two tabs cannot mix.
    const old = await ask(s.get(home.id) as IDBRequest<Row | undefined>)
    if ((old?.rev ?? 0) !== rev) { t.abort(); await end.catch(() => {}); throw new ConflictError() }
    s.put(next)
    await end
    return rev + 1
  }
  async remove(id: string) {
    const t = await this.start(['homes', 'photos'], 'readwrite')
    t.objectStore('homes').delete(id); t.objectStore('photos').delete(range(id))
    await done(t)
  }
  async putPhoto(home: string, id: string, data: Blob) {
    const t = await this.start('photos', 'readwrite')
    t.objectStore('photos').put(data, photoKey(home, id))
    await done(t)
  }
  async getPhoto(home: string, id: string) {
    return (await ask((await this.start('photos')).objectStore('photos').get(photoKey(home, id)) as IDBRequest<Blob | undefined>)) ?? null
  }
  async listPhotos(home: string) {
    const keys = await ask((await this.start('photos')).objectStore('photos').getAllKeys(range(home)))
    return keys.map(k => String(k).slice(home.length + 1))
  }
  async removePhotos(home: string, ids: string[]) {
    const t = await this.start('photos', 'readwrite')
    for (const id of ids) t.objectStore('photos').delete(photoKey(home, id))
    await done(t)
  }
  async sizes(home: string) {
    const out = new Map<string, number>()
    const r = (await this.start('photos')).objectStore('photos').openCursor(range(home))
    await new Promise<void>((ok, no) => {
      r.onerror = () => no(r.error)
      r.onsuccess = () => {
        const c = r.result
        if (!c) { ok(); return }
        out.set(String(c.key).slice(home.length + 1), (c.value as Blob).size)
        c.continue()
      }
    })
    return out
  }
  async replace(home: Home, photos: Map<string, Blob>, was?: number) {
    const t = await this.start(['homes', 'photos'], 'readwrite')
    const end = done(t)
    const homes = t.objectStore('homes'), store = t.objectStore('photos')
    const old = await ask(homes.get(home.id) as IDBRequest<Row | undefined>)
    if (was !== undefined && (old?.rev ?? 0) !== was) { t.abort(); await end.catch(() => {}); throw new ConflictError() }
    const rev = (old?.rev ?? 0) + 1
    homes.put(row(home, rev))
    const used = usedPhotos(home)
    for (const k of await ask(store.getAllKeys(range(home.id)))) if (!used.has(String(k).slice(home.id.length + 1))) store.delete(k)
    for (const [id, b] of photos) store.put(b, photoKey(home.id, id))
    await end
    return rev
  }
}
