import { randomBytes } from 'node:crypto'

/** Everything that the server keeps, apart from the files. */
export interface Store {
  /** Makes the tables. It can run again at each start. */
  prepare(): Promise<void>
  ping(): Promise<void>
  users(): Promise<string[]>
  password(name: string): Promise<string | null>
  /** With `replace` false it returns false when the name exists. */
  setUser(name: string, password: string, replace: boolean): Promise<boolean>
  removeUser(name: string): Promise<void>
  addSession(token: string, user: string, until: Date): Promise<void>
  /** The user of a session that has not ended. */
  session(token: string, now: Date): Promise<string | null>
  removeSession(token: string): Promise<void>
  removeSessions(user: string): Promise<void>
  homes(): Promise<HomeRow[]>
  home(id: string): Promise<(HomeRow & { version: number; body: unknown }) | null>
  /**
   * Saves over the version with the tag `was`. Returns null when another version is the newest one. '' means a new home.
   * `tag` is the name of the new version. The device makes it up, so it can ask later whether the version arrived.
   */
  saveHome(id: string, was: string, tag: string, data: { name: string; version: number; body: unknown; by: string }): Promise<HomeRow | null>
  /** True when this home had a version with this tag. A home that was removed forgets its tags. */
  hasTag(id: string, tag: string): Promise<boolean>
  /** The ids of all homes, also the removed ones. */
  ids(): Promise<string[]>
  /** Hides a home. Its data stays, so that a mistake can be undone. */
  removeHome(id: string): Promise<void>
  versions(id: string): Promise<{ rev: number; saved: string; by: string }[]>
  /** Deletes the homes that were hidden before a day, and returns their ids. */
  purge(before: Date): Promise<string[]>
  version(id: string, rev: number): Promise<{ version: number; body: unknown } | null>
}
/** `rev` only counts. A database from a backup can use a number twice, so `tag` tells which version it is. */
export interface HomeRow { id: string; name: string; rev: number; tag: string; saved: string; by: string }

/** How many versions stay. Older ones stay once a day for DAYS. */
export const KEEP = 50, DAYS = 60
export const newToken = () => randomBytes(32).toString('base64url')

interface Saved extends HomeRow { version: number; body: string }
/** For tests, and to try the server without a database. Nothing stays after a restart. */
export class MemoryStore implements Store {
  private people = new Map<string, string>()
  private tokens = new Map<string, { user: string; until: Date }>()
  private rows = new Map<string, Saved[]>()
  private hidden = new Map<string, Date>()
  private tags = new Map<string, Set<string>>()
  async prepare() {}
  async ping() {}
  async users() { return [...this.people.keys()].sort() }
  async password(name: string) { return this.people.get(name) ?? null }
  async setUser(name: string, password: string, replace: boolean) {
    if (!replace && this.people.has(name)) return false
    this.people.set(name, password)
    return true
  }
  async removeUser(name: string) { this.people.delete(name); await this.removeSessions(name) }
  async addSession(token: string, user: string, until: Date) { this.tokens.set(token, { user, until }) }
  async session(token: string, now: Date) { const s = this.tokens.get(token); return s && s.until > now ? s.user : null }
  async removeSession(token: string) { this.tokens.delete(token) }
  async removeSessions(user: string) { for (const [k, s] of this.tokens) if (s.user === user) this.tokens.delete(k) }
  private last(id: string) { return this.hidden.has(id) ? undefined : this.rows.get(id)?.at(-1) }
  async homes() { return [...this.rows.keys()].flatMap(id => { const r = this.last(id); return r ? [head(r)] : [] }) }
  async home(id: string) { const r = this.last(id); return r ? { ...head(r), version: r.version, body: JSON.parse(r.body) as unknown } : null }
  async hasTag(id: string, tag: string) { return this.tags.get(id)?.has(tag) ?? false }
  async ids() { return [...this.rows.keys()] }
  async saveHome(id: string, was: string, tag: string, d: { name: string; version: number; body: unknown; by: string }) {
    if ((this.last(id)?.tag ?? '') !== was) return null
    const r: Saved = { id, rev: (this.rows.get(id)?.at(-1)?.rev ?? 0) + 1, tag, name: d.name, version: d.version, by: d.by, saved: new Date().toISOString(), body: JSON.stringify(d.body) }
    this.hidden.delete(id)
    this.tags.set(id, (this.tags.get(id) ?? new Set()).add(tag))
    this.rows.set(id, [...(this.rows.get(id) ?? []), r].slice(-KEEP))
    return head(r)
  }
  async removeHome(id: string) { this.hidden.set(id, new Date()); this.tags.delete(id) }
  async purge(before: Date) { const old = [...this.hidden].filter(([, at]) => at < before).map(([id]) => id); for (const id of old) { this.hidden.delete(id); this.rows.delete(id) } return old }
  async versions(id: string) { return this.last(id) ? this.rows.get(id)!.map(({ rev, saved, by }) => ({ rev, saved, by })).reverse() : [] }
  async version(id: string, rev: number) { const r = this.last(id) && this.rows.get(id)!.find(x => x.rev === rev); return r ? { version: r.version, body: JSON.parse(r.body) as unknown } : null }
}
const head = ({ id, name, rev, tag, saved, by }: Saved): HomeRow => ({ id, name, rev, tag, saved, by })
