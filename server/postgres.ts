import pg from 'pg'
import { DAYS, KEEP, type HomeRow, type Store } from './store'

const TABLES = `
create table if not exists users (name text primary key, password text not null, created timestamptz not null default now());
create table if not exists sessions (token text primary key, user_name text not null references users on delete cascade, until timestamptz not null);
create table if not exists homes (id text primary key, name text not null, rev integer not null, removed timestamptz);
create table if not exists versions (
  home text not null references homes on delete cascade, rev integer not null, version integer not null,
  body jsonb not null, saved timestamptz not null default now(), by_name text not null, primary key (home, rev));`

export class PostgresStore implements Store {
  private pool: pg.Pool
  constructor(config: pg.PoolConfig) {
    this.pool = new pg.Pool({ max: 5, connectionTimeoutMillis: 5000, ...config })
    // A connection that waits can break when the database restarts. The next request opens a new one.
    this.pool.on('error', () => {})
  }
  private async rows<T>(sql: string, ...values: unknown[]): Promise<T[]> { return (await this.pool.query(sql, values)).rows as T[] }
  async close() { await this.pool.end() }
  async prepare() { await this.pool.query(TABLES); await this.pool.query('delete from sessions where until < now()') }
  async ping() { await this.pool.query('select 1') }
  async users() { return (await this.rows<{ name: string }>('select name from users order by name')).map(r => r.name) }
  async password(name: string) { return (await this.rows<{ password: string }>('select password from users where name = $1', name))[0]?.password ?? null }
  async setUser(name: string, password: string, replace: boolean) {
    const end = replace ? 'do update set password = excluded.password' : 'do nothing'
    return ((await this.pool.query(`insert into users (name, password) values ($1, $2) on conflict (name) ${end}`, [name, password])).rowCount ?? 0) > 0
  }
  async removeUser(name: string) { await this.rows('delete from users where name = $1', name) }
  async addSession(token: string, user: string, until: Date) { await this.rows('insert into sessions (token, user_name, until) values ($1, $2, $3)', token, user, until) }
  async session(token: string, now: Date) { return (await this.rows<{ user_name: string }>('select user_name from sessions where token = $1 and until > $2', token, now))[0]?.user_name ?? null }
  async removeSession(token: string) { await this.rows('delete from sessions where token = $1', token) }
  async removeSessions(user: string) { await this.rows('delete from sessions where user_name = $1', user) }

  private static readonly HEAD = 'h.id, h.name, h.rev, v.saved, v.by_name as by'
  private static readonly FROM = 'from homes h join versions v on v.home = h.id and v.rev = h.rev where h.removed is null'
  async homes() { return (await this.rows<Raw>(`select ${PostgresStore.HEAD} ${PostgresStore.FROM} order by h.name`)).map(plain) }
  async home(id: string) {
    const r = (await this.rows<Raw & { version: number; body: unknown }>(`select ${PostgresStore.HEAD}, v.version, v.body ${PostgresStore.FROM} and h.id = $1`, id))[0]
    return r ? { ...plain(r), version: r.version, body: r.body } : null
  }
  async saveHome(id: string, rev: number, d: { name: string; version: number; body: unknown; by: string }): Promise<HomeRow | null> {
    const c = await this.pool.connect()
    try {
      await c.query('begin')
      // One statement decides who is first. The other one gets no row.
      const got = rev === 0
        ? await c.query(`insert into homes (id, name, rev) values ($1, $2, 1) on conflict (id) do update set name = excluded.name, rev = homes.rev + 1, removed = null where homes.removed is not null returning rev`, [id, d.name])
        : await c.query('update homes set name = $2, rev = rev + 1 where id = $1 and rev = $3 and removed is null returning rev', [id, d.name, rev])
      const next = (got.rows[0] as { rev: number } | undefined)?.rev
      if (next === undefined) { await c.query('rollback'); return null }
      const saved = (await c.query('insert into versions (home, rev, version, body, by_name) values ($1, $2, $3, $4, $5) returning saved', [id, next, d.version, JSON.stringify(d.body), d.by])).rows[0] as { saved: Date }
      await c.query(`delete from versions v where home = $1 and rev <= $2 and (saved < now() - make_interval(days => $3)
        or exists (select 1 from versions w where w.home = v.home and w.rev > v.rev and w.saved::date = v.saved::date))`, [id, next - KEEP, DAYS])
      await c.query('commit')
      return { id, name: d.name, rev: next, saved: saved.saved.toISOString(), by: d.by }
    } catch (e) {
      await c.query('rollback').catch(() => {})
      throw e
    } finally { c.release() }
  }
  async removeHome(id: string) { await this.rows('update homes set removed = now() where id = $1', id) }
  async purge(before: Date) { return (await this.rows<{ id: string }>('delete from homes where removed < $1 returning id', before)).map(r => r.id) }
  async versions(id: string) { return (await this.rows<{ rev: number; saved: Date; by: string }>('select v.rev, v.saved, v.by_name as by from versions v join homes h on h.id = v.home where h.id = $1 and h.removed is null order by v.rev desc', id)).map(r => ({ ...r, saved: r.saved.toISOString() })) }
  async version(id: string, rev: number) { return (await this.rows<{ version: number; body: unknown }>('select v.version, v.body from versions v join homes h on h.id = v.home where h.id = $1 and v.rev = $2 and h.removed is null', id, rev))[0] ?? null }
}
type Raw = Omit<HomeRow, 'saved'> & { saved: Date }
const plain = (r: Raw): HomeRow => ({ id: r.id, name: r.name, rev: r.rev, saved: r.saved.toISOString(), by: r.by })
