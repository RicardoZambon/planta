import { computed, reactive } from 'vue'
import type { Home } from '../core/types'
import { VERSION } from '../core/types'
import { contentOf, relation } from '../core/compare'
import { migrate, readHome, usedPhotos } from '../core/file'
import { join } from '../core/join'
import { copyToJoin, deleteHome, filesHere, home, hooks, isDragging, isHere, openHome, readFileHere, refreshHomes, saveHomeFile, say, storeFile, storeHome, switchHome, takeJoined, tr, ui } from './app'

/**
 * The shared home of a household. All of this sleeps when the page does not come from a Planta server.
 *
 * The device keeps the last copy that it and the server both had, the base. With it, each round joins the changes
 * of both sides. The copy on the device is always stored before the base. In the other order, a page that closes
 * between the two would later take the changes of the others for things that this person removed.
 */
export interface Base { id: string; rev: number; home: Home | null }
export interface Bases { load(id: string): Promise<Base | null>; save(b: Base): Promise<void>; remove(id: string): Promise<void>; ids(): Promise<string[]> }

export interface RemoteHome { id: string; name: string; rev: number; saved: string; by: string }
/** 'login': nobody is signed in. 'old': the server needs a newer page. 'gone': somebody removed the home from the server. */
export type SharedState = 'ok' | 'offline' | 'login' | 'old' | 'gone' | 'full' | 'error'

const read = (k: string) => { try { return localStorage.getItem(k) } catch { return null } }
const write = (k: string, v: string | null) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v) } catch { /* Only the age is lost. */ } }

export const shared = reactive({
  /** True when the page comes from a Planta server. */
  server: false,
  user: read('planta.user') as string | null,
  /** True when the server has no account yet. */
  first: false,
  state: 'ok' as SharedState,
  /** The homes of this device that are shared. */
  linked: [] as string[],
  homes: [] as RemoteHome[],
  people: [] as string[],
  /** When the open home was last compared with the server, in milliseconds. 0 means never. */
  checked: 0,
  /** True when changes of this device are not on the server yet. */
  unsent: false,
  busy: false,
  now: Date.now(),
})
export const isShared = computed(() => shared.server && shared.linked.includes(home.value.id))
/** After this time the app says that its copy is old. */
export const FRESH = 2 * 6e4
export const isOld = computed(() => isShared.value && shared.now - shared.checked > FRESH)

// --- The base copies ---

class MemoryBases implements Bases {
  private rows = new Map<string, string>()
  async load(id: string) { const r = this.rows.get(id); return r ? (JSON.parse(r) as Base) : null }
  async save(b: Base) { this.rows.set(b.id, JSON.stringify(b)) }
  async remove(id: string) { this.rows.delete(id) }
  async ids() { return [...this.rows.keys()] }
}
const ask = <T>(r: IDBRequest<T>) => new Promise<T>((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error) })
/** A database of its own, so that the homes stay as older versions of the app know them. */
class BrowserBases implements Bases {
  private async table(mode: IDBTransactionMode) {
    const r = indexedDB.open('planta-shared', 1)
    r.onupgradeneeded = () => r.result.createObjectStore('bases', { keyPath: 'id' })
    const db = await ask(r), t = db.transaction('bases', mode)
    const end = new Promise<void>((ok, no) => { t.oncomplete = () => { db.close(); ok() }; t.onabort = () => { db.close(); no(t.error) } })
    return { s: t.objectStore('bases'), end }
  }
  private async run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> { const { s, end } = await this.table(mode), v = ask(f(s)); await Promise.all([v, end]); return v }
  async load(id: string) { return (await this.run('readonly', s => s.get(id) as IDBRequest<Base | undefined>)) ?? null }
  async save(b: Base) { await this.run('readwrite', s => s.put(JSON.parse(JSON.stringify(b)))) }
  async remove(id: string) { await this.run('readwrite', s => s.delete(id)) }
  async ids() { return (await this.run('readonly', s => s.getAllKeys())).map(String) }
}
let bases: Bases = new MemoryBases()

// --- The server ---

class Failed extends Error {
  readonly status: number
  constructor(status: number, message: string) { super(message); this.status = status }
}
let root = ''
async function send(method: string, path: string, body?: unknown, wait = 20000): Promise<Response> {
  let r: Response
  try {
    r = await fetch(`${root}api/${path}`, {
      method, signal: AbortSignal.timeout(wait), credentials: 'same-origin', cache: 'no-store',
      headers: method === 'GET' ? {} : { 'x-planta': '1' }, body: body === undefined || body instanceof Blob ? body : JSON.stringify(body),
    })
  } catch { throw new Failed(0, 'no connection') }
  if (r.ok) return r
  const text = await r.json().then((j: { error?: string }) => j.error ?? '', () => '')
  // A proxy answers with its own page when the server is down.
  throw new Failed(!text && r.status >= 500 ? 0 : r.status, text)
}
const call = async <T>(method: string, path: string, body?: unknown): Promise<T> => {
  const r = await send(method, path, body)
  try { return (await r.json()) as T } catch { throw new Failed(0, 'no answer') }
}
const readRemote = (h: unknown, version: number) => readHome(migrate(h as Record<string, unknown>, version), true)

// --- One round ---

let timer = 0, running: Promise<void> | null = null, lastTyped = 0
const absent = new Set<string>()
export function syncSoon(ms = 0) {
  if (!shared.server) return
  clearTimeout(timer)
  timer = window.setTimeout(() => void syncNow(), ms)
}
/** Compares the open home with the server and joins both. Only one round runs at a time. */
export function syncNow(): Promise<void> {
  running ??= (async () => {
    shared.busy = true
    let next = 20000
    try { if (!(await round())) next = 1500 } catch (e) { shared.state = stateOf(e) } finally { shared.busy = false; running = null; shared.now = Date.now() }
    if (!globalThis.document?.hidden) syncSoon(next)
  })()
  return running
}
function stateOf(e: unknown): SharedState {
  if (!(e instanceof Failed)) { console.error(e); return 'error' }
  if (e.status === 401) { shared.user = null; return 'login' }
  return e.status === 0 ? 'offline' : e.status === 426 ? 'old' : e.status === 413 ? 'full' : 'error'
}
/** Vue writes the stored value back into a field when the home changes. So nothing changes while a person types. */
const typing = () => Date.now() - lastTyped < 8000 && !!globalThis.document?.activeElement?.closest?.('input, textarea')

/** Returns false when it must run again soon. */
async function round(): Promise<boolean> {
  const id = home.value.id
  if (!ui.ready || !shared.linked.includes(id)) return true
  if (!shared.user) { shared.state = 'login'; return true }
  if (isDragging() || typing()) return false
  for (let turn = 0; turn < 5; turn++) {
    // The base is read first. Everything in it is then also in the copy that is read after it.
    const base = await bases.load(id)
    let got: RemoteHome & { same?: boolean; version: number; home: unknown }
    try { got = await call('GET', `homes/${id}?have=${base?.rev ?? 0}`) } catch (e) {
      if (e instanceof Failed && e.status === 404 && e.message === 'home') { shared.state = 'gone'; return true }
      throw e
    }
    if (!got.same && got.version > VERSION) { shared.state = 'old'; return true }
    const me = shared.user, mine = await copyToJoin(me)
    if (!mine || mine.home.id !== id) return true
    const theirs = got.same ? base!.home! : readRemote(got.home, got.version)
    const joined = join(base?.home ?? guess(mine.home, theirs), mine.home, theirs, { me, they: got.by }).home
    let rev = got.rev
    if (contentOf(joined) !== contentOf(theirs)) {
      // The files go first. Nobody then gets a home whose photos are not there.
      await sendFiles(id, joined)
      try { rev = (await call<RemoteHome>('PUT', `homes/${id}`, { rev, version: VERSION, home: joined })).rev } catch (e) {
        // Somebody was faster. The next turn joins their changes too.
        if (e instanceof Failed && e.status === 409) continue
        throw e
      }
    }
    // A drag that started meanwhile ends first. The base stays old, and that loses nothing.
    if (isDragging()) return false
    const stored = contentOf(joined) === contentOf(mine.home) ? mine.stored : await takeJoined(joined, mine, me)
    if (!stored || home.value.id !== id) return false
    if (!base || base.rev !== rev || !got.same) await bases.save({ id, rev, home: joined })
    noteChecked(id)
    shared.state = 'ok'
    const after = await copyToJoin(me)
    shared.unsent = !!after && contentOf(after.home) !== contentOf(joined)
    await getFiles(id, joined)
    return !shared.unsent
  }
  return false
}
/** Without a base, the marks of the devices can still tell that one copy has everything of the other. */
function guess(mine: Home, theirs: Home): Home | null {
  const r = relation(mine, theirs)
  return r === 'hereNewer' || r === 'same' ? theirs : r === 'fileNewer' ? mine : null
}
function noteChecked(id: string) { shared.checked = shared.now = Date.now(); write(`planta.checked.${id}`, String(shared.checked)) }

async function sendFiles(id: string, h: Home) {
  const there = await call<Record<string, number>>('GET', `homes/${id}/files`), here = new Set(await filesHere())
  for (const f of usedPhotos(h)) {
    if (f in there || !here.has(f)) continue
    const b = await readFileHere(f)
    if (b?.size) await send('PUT', `homes/${id}/files/${f}`, b, 180000)
  }
}
async function fetchFile(id: string, h: Home, f: string): Promise<Blob | null> {
  try {
    const b = await (await send('GET', `homes/${id}/files/${f}`, undefined, 180000)).blob()
    return new Blob([b], { type: h.photos.find(p => p.id === f)?.mime ?? 'image/jpeg' })
  } catch (e) { if (e instanceof Failed && e.status === 404) return null; throw e }
}
async function getFiles(id: string, h: Home) {
  const here = new Set(await filesHere())
  for (const f of usedPhotos(h)) {
    if (here.has(f) || absent.has(f)) continue
    const b = await fetchFile(id, h, f)
    if (home.value.id !== id) return
    if (b) await storeFile(id, f, b); else absent.add(f)
  }
}

// --- What a person can do ---

const linkedAgain = async () => { shared.linked = await bases.ids() }
function problem(e: unknown): string {
  const f = e instanceof Failed ? e : new Failed(-1, '')
  if (f.status === 0) return tr('O servidor não respondeu. Veja a conexão e tente de novo.', 'The server did not answer. Check the connection and try again.')
  if (f.status === 429) return tr(`Muitas tentativas. Espere ${/\d+/.exec(f.message)?.[0] ?? 60} segundos.`, `Too many tries. Wait ${/\d+/.exec(f.message)?.[0] ?? 60} seconds.`)
  if (f.message === 'wrong') return tr('Nome ou senha errados.', 'Wrong name or password.')
  if (f.message === 'code') return tr('O código do servidor está errado.', 'The code of the server is wrong.')
  if (f.message === 'password') return tr('A senha precisa ter 8 letras ou mais.', 'The password needs 8 letters or more.')
  if (f.message === 'name') return f.status === 409 ? tr('Já existe uma pessoa com este nome.', 'There is already a person with this name.') : tr('Escreva um nome.', 'Write a name.')
  if (f.status === 401) { shared.user = null; return tr('Entre de novo.', 'Sign in again.') }
  if (f.status === 426) return tr('Esta página é antiga. Atualize e tente de novo.', 'This page is old. Update it and try again.')
  return tr('O servidor não conseguiu fazer isso.', 'The server could not do this.')
}
/** Runs an action. Returns null, and says why, when it fails. */
async function act<T>(f: () => Promise<T>): Promise<T | null> { try { return await f() } catch (e) { say(problem(e)); return null } }

function signedIn(user: string) { shared.user = user; shared.first = false; write('planta.user', user); shared.state = 'ok'; syncSoon() }
export async function refreshShared(): Promise<void> {
  try {
    const me = await call<{ user: string | null; first: boolean }>('GET', 'me')
    shared.first = me.first
    if (!me.user) { shared.user = null; shared.state = 'login'; return }
    shared.user = me.user; write('planta.user', me.user)
    shared.homes = await call('GET', 'homes'); shared.people = await call('GET', 'people')
    if (shared.state === 'login' || shared.state === 'offline') shared.state = 'ok'
  } catch (e) { shared.state = stateOf(e) }
}
export const login = (name: string, password: string) => act(async () => { signedIn((await call<{ user: string }>('POST', 'login', { name, password })).user); await refreshShared(); return true })
/** Makes an account with the code of the server, or gives an account a new password. */
export const enroll = (name: string, password: string, code: string) => act(async () => { signedIn((await call<{ user: string }>('POST', 'people', { name, password, code })).user); await refreshShared(); return true })
export const addPerson = (name: string, password: string) => act(async () => { await call('POST', 'people', { name, password }); await refreshShared(); return true })
export const removePerson = (name: string) => act(async () => { await call('DELETE', `people/${encodeURIComponent(name)}`); await refreshShared(); return true })
export async function logout(forget: boolean): Promise<void> {
  if (forget) {
    // What the server does not have yet would be lost for good.
    await syncNow()
    if (isShared.value && (shared.state !== 'ok' || shared.unsent)) { say(tr('As últimas mudanças ainda não estão no servidor. Nada foi apagado. Conecte e tente de novo.', 'The last changes are not on the server yet. Nothing was deleted. Connect and try again.')); return }
    for (const id of [...shared.linked]) {
      if (id !== home.value.id) { await openHome(id); await syncNow(); if (shared.state !== 'ok' || shared.unsent) { say(tr('Uma casa ainda tem mudanças que não estão no servidor. Ela não foi apagada.', 'One home still has changes that are not on the server. It was not deleted.')); return } }
      await deleteHome(id)
    }
  }
  if ((await act(async () => { await call('POST', 'logout', {}); return true })) === null) return
  shared.user = null; shared.homes = []; shared.people = []; shared.state = 'login'; write('planta.user', null)
}

/** Puts the open home on the server. */
export const shareHome = () => act(async () => {
  const me = shared.user!, copy = await copyToJoin(me)
  if (!copy) return null
  const { id } = copy.home
  await sendFiles(id, copy.home)
  let rev = 0
  try { rev = (await call<RemoteHome>('PUT', `homes/${id}`, { rev: 0, version: VERSION, home: copy.home })).rev } catch (e) {
    // It is there already, for example from another device. The next round joins both.
    if (!(e instanceof Failed && e.status === 409)) throw e
  }
  if (rev) await bases.save({ id, rev, home: copy.home })
  else await bases.save({ id, rev: 0, home: null })
  await linkedAgain(); await syncNow(); await refreshShared()
  return true
})

/** Brings a home of the server to this device, or opens it when it is here. */
export const openShared = (id: string) => act(async () => {
  if (await isHere(id)) {
    await switchHome(id)
    if (home.value.id === id && !shared.linked.includes(id)) await shareHome()
    return true
  }
  const r = await call<RemoteHome & { version: number; home: unknown }>('GET', `homes/${id}`)
  if (r.version > VERSION) throw new Failed(426, 'version')
  const h = readRemote(r.home, r.version)
  await storeHome(h)
  await bases.save({ id, rev: r.rev, home: h })
  await linkedAgain()
  noteChecked(id)
  await switchHome(id); await refreshHomes(); ui.ready = true; ui.dialog = null
  await syncNow()
  return true
})
/** This device stops following the server. Its copy stays. */
export async function unlink(id: string) { await bases.remove(id); await linkedAgain(); write(`planta.checked.${id}`, null); shared.state = 'ok'; shared.unsent = false }
export const removeShared = (id: string) => act(async () => { await call('DELETE', `homes/${id}`); await unlink(id); await refreshShared(); return true })

export interface OldVersion { rev: number; saved: string; by: string }
export const oldVersions = (id: string) => act(() => call<OldVersion[]>('GET', `homes/${id}/versions`))
/** Downloads an older version as a file. Opening that file shows the differences first. */
export const saveOldVersion = (id: string, v: OldVersion) => act(async () => {
  const r = await call<{ version: number; home: unknown }>('GET', `homes/${id}/versions/${v.rev}`), h = readRemote(r.home, r.version)
  await saveHomeFile(h, f => fetchFile(id, h, f), v.saved.slice(0, 10))
  return true
})

// --- Start ---

/** Without a connection the app still knows that changes wait. */
async function findUnsent() {
  const { id } = home.value, b = await bases.load(id)
  if (b?.home && home.value.id === id && contentOf(b.home) !== contentOf(home.value)) shared.unsent = true
}

export async function startShared(options: { root?: string; bases?: Bases } = {}): Promise<void> {
  if (!options.root && !document.querySelector?.('meta[name="planta-server"]')) return
  shared.server = true
  root = options.root ?? new URL('.', document.baseURI).href
  if (options.bases) bases = options.bases
  else if (ui.save !== 'memory') { const b = new BrowserBases(); try { await b.ids(); bases = b } catch { /* Then nothing stays shared after the page closes. */ } }
  await linkedAgain()
  hooks.changed = () => { if (shared.linked.includes(home.value.id)) { shared.unsent = true; syncSoon(3000) } }
  hooks.removing = unlink
  hooks.opened = () => { shared.checked = Number(read(`planta.checked.${home.value.id}`) ?? 0); shared.unsent = false; if (shared.state !== 'login') shared.state = 'ok'; void findUnsent(); syncSoon() }
  hooks.opened()
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncSoon() })
  document.addEventListener('input', () => { lastTyped = Date.now() })
  window.addEventListener('online', () => syncSoon())
  setInterval(() => { shared.now = Date.now() }, 15000)
  void refreshShared().then(() => syncSoon())
}
