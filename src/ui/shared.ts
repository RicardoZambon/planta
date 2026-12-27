import { computed, reactive } from 'vue'
import type { Home } from '../core/types'
import { contentOf, relation } from '../core/compare'
import { uid, VERSION } from '../core/types'
import { migrate, readHome, usedPhotos } from '../core/file'
import { join } from '../core/join'
import { copyToJoin, deleteHome, filesHere, home, hooks, isBusy, isHere, openHome, readFileHere, refreshHomes, saveHomeFile, saveNow, say, storedHome, storeFile, storeHome, switchHome, takeJoined, tr, ui, watchPointers } from './app'

/**
 * The shared home of a household. All of this sleeps when the page does not come from a Planta server.
 *
 * The device keeps the last copy that it and the server both had, the base. With it, each round joins the changes
 * of both sides. The copy on the device is always stored before the base. In the other order, a page that closes
 * between the two would later take the changes of the others for things that this person removed.
 */
export interface Base {
  id: string
  /** The version of the server that has everything of `home`. '' when there is none. */
  tag: string
  home: Home | null
  /** True when `home` is exactly that version. */
  exact: boolean
  /** Copies that were sent, the newest last. Without an answer nobody knows yet whether one arrived. */
  sent?: Sent[]
  /** The joined copy that this device was about to store. The page can close before or after that. */
  next?: Home
}
interface Sent { tag: string; home: Home }
export interface Bases { load(id: string): Promise<Base | null>; save(b: Base): Promise<void>; remove(id: string): Promise<void>; ids(): Promise<string[]> }

export interface RemoteHome { id: string; name: string; rev: number; tag: string; saved: string; by: string }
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

/** So many copies without an answer are remembered. */
const SENT = 5
let timer = 0, running: Promise<void> | null = null, lastTyped = 0
/** The home of the last round that ended with everything on both sides, also the files. */
let complete = ''
/** Files that the server did not have, with the time of the question. */
const absent = new Map<string, number>()
const LATER = 6e5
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
  complete = ''
  if (!ui.ready || !shared.linked.includes(id)) return true
  if (!shared.user) { shared.state = 'login'; return true }
  if (isBusy()) return false
  for (let turn = 0; turn < 5; turn++) {
    // The base is read first. Everything in it is then also in the copy that is read after it.
    let base = await bases.load(id)
    if (!base) return true
    // Version 1.2.0 kept only one copy.
    const sent = [base.sent ?? []].flat()
    const q = new URLSearchParams({ ...(base.tag && { base: base.tag }), ...(base.tag && base.exact && { have: base.tag }), ...(sent.length && { sent: sent.map(x => x.tag).join(' ') }) })
    let got: RemoteHome & { same?: boolean; known: boolean; arrived?: string | null; version: number; home: unknown }
    try { got = await call('GET', `homes/${id}?${q.toString()}`) } catch (e) {
      if (e instanceof Failed && e.status === 404 && e.message === 'home') { shared.state = 'gone'; return true }
      throw e
    }
    if (!got.same && got.version > VERSION) { shared.state = 'old'; return true }
    const me = shared.user, mine = await copyToJoin(me)
    if (mine === 'busy') return false
    if (!mine || mine.home.id !== id) return true
    const old = base.home!
    // The page closed after the joined copy was stored, and before the base was. The marks of the others tell it. Without
    // this, what came from the others would look like a change of this person, and would win when they take it back.
    if (base.next && mine.stored && reached(mine.home, base.next) && !reached(old, base.next)) { base = { id, tag: base.tag, home: base.next, exact: true }; await bases.save(base) }
    const theirs = got.same ? old : readRemote(got.home, got.version)
    // A server that does not know the version of the base was set back, or somebody put the home there again.
    // What is missing there was then not removed by a person, so the base does not count.
    const landed = sent.find(x => x.tag === got.arrived)
    const common = landed ? landed.home : got.known ? base.home : null
    // The copy that arrived is the new base at once. With the old one, a pipe that came back with undo would look like
    // a pipe that others removed, when this round breaks too.
    if (landed && mine.stored) { base = { id, tag: landed.tag, home: landed.home, exact: false }; await bases.save(base) }
    const joined = join(common ?? guess(mine.home, theirs), mine.home, theirs, { me, they: got.by }).home
    // The files go first. Nobody then gets a home whose photos are not there.
    const files = await sendFiles(id, joined)
    let { tag } = got
    if (contentOf(joined) !== contentOf(theirs)) {
      const next = uid()
      if (mine.stored) await bases.save({ ...base, sent: [...(landed ? [] : sent), { tag: next, home: mine.home }].slice(-SENT) })
      try { await call<RemoteHome>('PUT', `homes/${id}`, { was: tag, tag: next, version: VERSION, home: joined }) } catch (e) {
        // Somebody was faster. The next turn joins their changes too.
        if (e instanceof Failed && e.status === 409) continue
        throw e
      }
      tag = next
    }
    // From here the server has everything of this copy, also when the person is busy and the joined home must wait.
    const news = contentOf(joined) !== contentOf(mine.home)
    if (mine.stored && (news || tag !== base.tag)) await bases.save({ id, tag, home: mine.home, exact: false, ...(news && { next: joined }) })
    if (home.value.id !== id) return true
    const stored = !news ? mine.stored : await takeJoined(joined, mine, me)
    if (!stored) return false
    if (tag !== base.tag || !base.exact) await bases.save({ id, tag, home: joined, exact: true })
    if (home.value.id !== id) return true
    noteChecked(id)
    shared.state = files ? 'ok' : 'full'
    const after = await copyToJoin(me)
    if (after === 'busy' || !after || after.home.id !== id) return false
    shared.unsent = contentOf(after.home) !== contentOf(joined)
    await getFiles(id, joined)
    if (files && !shared.unsent && home.value.id === id) complete = id
    return !shared.unsent
  }
  return false
}
/** True when `h` has every mark of `other`. */
const reached = (h: Home, other: Home) => Object.entries(other.seen).every(([k, v]) => (h.seen[k] ?? 0) >= v)
/** Without a base, the marks of the devices can still tell that one copy has everything of the other. */
function guess(mine: Home, theirs: Home): Home | null {
  const r = relation(mine, theirs)
  return r === 'hereNewer' || r === 'same' ? theirs : r === 'fileNewer' ? mine : null
}
function noteChecked(id: string) { shared.checked = shared.now = Date.now(); write(`planta.checked.${id}`, String(shared.checked)) }

/** The files that the server has for sure, and when it said that it is full. */
const there = new Map<string, Set<string>>()
let fullAt = 0
/** Returns false when the server cannot take a file. The home itself goes on. */
async function sendFiles(id: string, h: Home): Promise<boolean> {
  const used = [...usedPhotos(h)]
  if (used.every(f => there.get(id)?.has(f))) return true
  const known = new Set(Object.keys(await call<Record<string, number>>('GET', `homes/${id}/files`))), here = new Set(await filesHere(id))
  there.set(id, known)
  for (const f of used) {
    if (known.has(f) || !here.has(f)) continue
    if (Date.now() - fullAt < LATER) return false
    const b = await readFileHere(id, f)
    if (!b?.size) continue
    try { await send('PUT', `homes/${id}/files/${f}`, b, 180000) } catch (e) {
      // Without a connection or a login the home cannot go either.
      if (e instanceof Failed && e.status !== 0 && e.status !== 401) { fullAt = Date.now(); return false }
      throw e
    }
    known.add(f)
  }
  return true
}
async function fetchFile(id: string, h: Home, f: string): Promise<Blob | null> {
  try {
    const b = await (await send('GET', `homes/${id}/files/${f}`, undefined, 180000)).blob()
    return new Blob([b], { type: h.photos.find(p => p.id === f)?.mime ?? 'image/jpeg' })
  } catch (e) { if (e instanceof Failed && e.status === 404) return null; throw e }
}
async function getFiles(id: string, h: Home) {
  const here = new Set(await filesHere(id))
  for (const f of usedPhotos(h)) {
    if (here.has(f) || Date.now() - (absent.get(f) ?? 0) < LATER) continue
    const b = await fetchFile(id, h, f)
    if (home.value.id !== id) return
    if (b) await storeFile(id, f, b); else absent.set(f, Date.now())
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
/** True when the server has everything of the open home. */
async function sentAll(id: string): Promise<boolean> {
  for (let i = 0; i < 4; i++) {
    // A round that already runs can belong to the home before.
    await running; await syncNow()
    if (complete === id) return true
    if (shared.state !== 'ok') return false
  }
  return false
}
/** With `forget`, the shared homes leave this device. Nothing goes away before the server has all of all homes. */
export async function logout(forget: boolean): Promise<void> {
  if (forget) {
    const stay = (name: string) => say(tr(`"${name}" tem mudanças ou fotos que ainda não estão no servidor. Nada foi apagado. Conecte e tente de novo.`, `"${name}" has changes or photos that are not on the server yet. Nothing was deleted. Connect and try again.`))
    const all = [...shared.linked]
    for (const id of all) {
      if (id !== home.value.id) { await saveNow(); if (ui.save !== 'saved' || !(await openHome(id))) { stay(home.value.name); return } }
      if (!(await sentAll(id))) { stay(home.value.name); return }
    }
    for (const id of all.sort((a, b) => Number(a === home.value.id) - Number(b === home.value.id))) {
      // Another tab can have saved something meanwhile.
      const b = await bases.load(id), now = await storedHome(id)
      if (now && (!b?.home || !b.exact || contentOf(b.home) !== contentOf(now))) { stay(now.name); return }
      await deleteHome(id)
    }
  }
  if ((await act(async () => { await call('POST', 'logout', {}); return true })) === null) return
  shared.user = null; shared.homes = []; shared.people = []; shared.state = 'login'; write('planta.user', null)
}

/** Puts the open home on the server. */
export const shareHome = () => act(async () => {
  const me = shared.user!, copy = await copyToJoin(me)
  if (!copy || copy === 'busy') return null
  const { id } = copy.home, first = uid()
  let tag = ''
  there.delete(id)
  await sendFiles(id, copy.home)
  try { await call<RemoteHome>('PUT', `homes/${id}`, { was: '', tag: first, version: VERSION, home: copy.home }); tag = first } catch (e) {
    // It is there already, for example from another device. The next round joins both.
    if (!(e instanceof Failed && e.status === 409)) throw e
  }
  await bases.save(tag && copy.stored ? { id, tag, home: copy.home, exact: true } : { id, tag: '', home: null, exact: false })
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
  await bases.save({ id, tag: r.tag, home: h, exact: true })
  await linkedAgain()
  await switchHome(id); await refreshHomes()
  if (home.value.id === id) noteChecked(id)
  ui.ready = true; ui.dialog = null
  await syncNow()
  return true
})
/** This device stops following the server. Its copy stays. */
export async function unlink(id: string) {
  // A round that runs would write the base again.
  await running
  await bases.remove(id); await linkedAgain(); write(`planta.checked.${id}`, null); shared.state = 'ok'; shared.unsent = false
}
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
  hooks.typing = typing
  watchPointers()
  hooks.opened = () => { shared.checked = Number(read(`planta.checked.${home.value.id}`) ?? 0); shared.unsent = false; if (shared.state !== 'login') shared.state = 'ok'; void findUnsent(); syncSoon() }
  hooks.opened()
  document.addEventListener('visibilitychange', () => { if (!document.hidden) syncSoon() })
  document.addEventListener('input', () => { lastTyped = Date.now() })
  window.addEventListener('online', () => syncSoon())
  setInterval(() => { shared.now = Date.now() }, 15000)
  void refreshShared().then(() => syncSoon())
}
