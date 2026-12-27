import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { clean, createApp } from '../server/app.ts'
import { Files } from '../server/files.ts'
import { PostgresStore } from '../server/postgres.ts'
import { MemoryStore, type Store } from '../server/store.ts'
import { VERSION, newHome, type Home } from '../src/core/types.ts'

const CODE = 'setup-code-for-tests', WORD = 'a long password'
// `npm run check` uses the memory. With PLANTA_TEST_DB the same tests run on a real database.
const db = process.env.PLANTA_TEST_DB
const kinds: [string, () => Promise<Store>][] = [['memory', async () => new MemoryStore()], ...(db ? [['PostgreSQL', async () => new PostgresStore({ connectionString: db })] as [string, () => Promise<Store>]] : [])]

describe.each(kinds)('the server on %s', (_kind, make) => {
  let server: Server, dir: string, url: string, store: Store, clock = Date.now()
  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'planta-')); store = await make(); await store.prepare(); await store.prepare()
    const page = Buffer.from('<html><meta name="planta-version" content="1" /></html>')
    const app = createApp({ store, files: new Files(dir), code: CODE, site: new Map([['/index.html', { type: 'text/html', body: page }]]), now: () => new Date(clock) })
    server = createServer((q, s) => void app(q, s)); await new Promise<void>(r => server.listen(0, '127.0.0.1', r))
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`
  })
  afterAll(async () => { server.close(); await (store as Partial<PostgresStore>).close?.(); await rm(dir, { recursive: true, force: true }) })
  const send = (method: string, path: string, body?: unknown, cookie = '', headers: Record<string, string> = {}) => fetch(`${url}${path}`, {
    method, headers: { ...(method === 'GET' ? {} : { 'x-planta': '1' }), cookie, ...headers }, body: body === undefined ? undefined : body instanceof Uint8Array ? (body as unknown as BodyInit) : JSON.stringify(body) })
  const cookieOf = (r: Response) => r.headers.get('set-cookie')!.split(';')[0]
  let count = 0
  /** Saves over the version `was`. Each new version gets the next tag: v1, v2 and so on. */
  const put = (h: Home, was: string, cookie: string) => send('PUT', `/api/homes/${h.id}`, { was, tag: `v${++count}`, version: VERSION, home: h }, cookie)
  let ana = '', bia = ''

  it('tells the page that a server is there, and shows no data without a login', async () => {
    const page = await send('GET', '/'); expect(await page.text()).toContain('name="planta-server"'); expect(page.headers.get('x-frame-options')).toBe('DENY')
    expect(await (await send('GET', '/health')).text()).toBe('ok')
    expect(await (await send('GET', '/api/me')).json()).toEqual({ user: null, first: true, version: VERSION })
    for (const [m, p] of [['GET', 'homes'], ['GET', 'people'], ['GET', 'homes/x'], ['PUT', 'homes/x'], ['DELETE', 'homes/x'], ['GET', 'homes/x/files'], ['GET', 'homes/x/files/y'], ['PUT', 'homes/x/files/y'], ['GET', 'homes/x/versions'], ['DELETE', 'people/x']]) expect((await send(m, `/api/${p}`, m === 'PUT' ? {} : undefined)).status, `${m} ${p}`).toBe(401)
    expect((await send('GET', '/../package.json')).status).toBe(404)
  })
  it('makes the first account only with the code', async () => {
    expect((await send('POST', '/api/people', { name: 'Ana', password: WORD })).status).toBe(401)
    expect((await send('POST', '/api/people', { name: 'Ana', password: WORD, code: 'wrong' })).status).toBe(401)
    expect((await send('POST', '/api/people', { name: 'Ana', password: 'short', code: CODE })).status).toBe(400)
    const r = await send('POST', '/api/people', { name: ' Ana ', password: WORD, code: CODE }); expect(r.status).toBe(200)
    expect(r.headers.get('set-cookie')).toMatch(/HttpOnly; SameSite=Strict/); expect(r.headers.get('set-cookie')).not.toContain('Secure')
    ana = cookieOf(r); expect((await (await send('GET', '/api/me', undefined, ana)).json()).user).toBe('Ana')
  })
  it('lets a person add another one, but not take over an account', async () => {
    expect((await send('POST', '/api/people', { name: 'Bia', password: WORD }, ana)).status).toBe(200)
    expect((await send('POST', '/api/people', { name: 'Bia', password: 'another password' }, ana)).status).toBe(409)
    const r = await send('POST', '/api/login', { name: 'Bia', password: WORD }, '', { 'x-forwarded-proto': 'https' })
    expect(r.headers.get('set-cookie')).toContain('Secure'); bia = cookieOf(r)
    expect(await (await send('GET', '/api/people', undefined, ana)).json()).toEqual(['Ana', 'Bia'])
  })
  it('refuses a request that another web page sends', async () => {
    expect((await fetch(`${url}/api/logout`, { method: 'POST', headers: { cookie: ana } })).status).toBe(403)
    expect((await send('POST', '/api/logout', {}, ana, { origin: 'https://evil.example' })).status).toBe(403)
    expect((await (await send('GET', '/api/me', undefined, ana)).json()).user).toBe('Ana')
  })
  it('keeps the newest home, and never lets an old copy write over it', async () => {
    const h = newHome('Casa', 'Térreo'); h.id = 'casa'
    const first = await (await put(h, '', ana)).json(); expect(first).toMatchObject({ rev: 1, tag: 'v1', by: 'Ana', name: 'Casa' })
    expect((await put(h, '', bia)).status).toBe(409)
    // Two people save at the same time. One of them must hear that it was too late.
    const both = await Promise.all([put({ ...h, name: 'A' }, 'v1', ana), put({ ...h, name: 'B' }, 'v1', bia)])
    expect(both.map(r => r.status).sort()).toEqual([200, 409])
    const now = await (await send('GET', '/api/homes/casa', undefined, bia)).json()
    expect(now.rev).toBe(2); expect(now.home.name).toBe(both[0].status === 200 ? 'A' : 'B'); expect(now.home.floors[0].name).toBe('Térreo')
    expect(await (await send('GET', `/api/homes/casa?have=${now.tag}`, undefined, ana)).json()).toMatchObject({ same: true, rev: 2 })
    expect(await (await send('GET', `/api/homes/casa?base=v1&sent=nothing`, undefined, ana)).json()).toMatchObject({ known: true, arrived: null })
    expect(await (await send('GET', `/api/homes/casa?base=v1&sent=v1+nothing`, undefined, ana)).json()).toMatchObject({ arrived: 'v1' })
    const old = await (await send('GET', '/api/homes/casa/versions', undefined, ana)).json(); expect(old.map((v: { rev: number }) => v.rev)).toEqual([2, 1])
    expect((await (await send('GET', '/api/homes/casa/versions/1', undefined, ana)).json()).home.name).toBe('Casa')
  })
  it('refuses a home from another version of the app, or a damaged one', async () => {
    const h = { ...newHome('Casa', 'T'), id: 'casa' }
    expect((await send('PUT', '/api/homes/casa', { was: 'v3', tag: 'x', version: VERSION - 1, home: h }, ana)).status).toBe(426)
    expect((await send('PUT', '/api/homes/casa', { was: 'v3', tag: 'x', version: VERSION, home: { ...h, floors: 'x' } }, ana)).status).toBe(400)
    expect((await send('PUT', '/api/homes/other', { was: '', tag: 'x', version: VERSION, home: h }, ana)).status).toBe(400)
    expect((await (await send('GET', '/api/homes/casa', undefined, ana)).json()).rev).toBe(2)
  })
  it('stores files once, and never shows them as a page', async () => {
    const data = new TextEncoder().encode('<script>alert(1)</script>')
    expect((await send('PUT', '/api/homes/casa/files/foto-1', data, ana)).status).toBe(200)
    expect((await send('PUT', '/api/homes/casa/files/foto-1', new TextEncoder().encode('other'), bia)).status).toBe(200)
    const r = await send('GET', '/api/homes/casa/files/foto-1', undefined, bia)
    expect(r.headers.get('content-type')).toBe('application/octet-stream'); expect(r.headers.get('content-disposition')).toBe('attachment'); expect(await r.text()).toContain('alert')
    expect(await (await send('GET', '/api/homes/casa/files', undefined, ana)).json()).toEqual({ 'foto-1': data.length })
    for (const bad of ['..%2F..%2Fx', '%2e%2e', 'a.b', 'a%00b', 'C%3A']) expect([400, 404], bad).toContain((await send('PUT', `/api/homes/casa/files/${bad}`, data, ana)).status)
    expect((await send('PUT', '/api/homes/..%2Fx/files/y', data, ana)).status).toBe(400)
    expect((await send('GET', '/api/homes/%E0%A4%A/files', undefined, ana)).status).toBe(400)
    expect(await readdir(dir)).toEqual(['casa'])
  })
  it('keeps a removed home, and forgets its versions for the devices', async () => {
    const h = { ...newHome('Outra', 'T'), id: 'outra' }
    const { tag } = await (await put(h, '', ana)).json(); await send('DELETE', '/api/homes/outra', undefined, ana)
    expect((await send('GET', '/api/homes/outra', undefined, ana)).status).toBe(404); expect((await (await send('GET', '/api/homes', undefined, ana)).json()).map((x: { id: string }) => x.id)).toEqual(['casa'])
    expect((await put(h, tag, ana)).status).toBe(409); expect((await (await put(h, '', ana)).json()).rev).toBe(2)
    expect(await (await send('GET', `/api/homes/outra?base=${tag}`, undefined, ana)).json()).toMatchObject({ known: false })
  })
  it('ends the sessions of a person whose password changed or who was removed', async () => {
    const r = await send('POST', '/api/people', { name: 'Bia', password: 'a new password', code: CODE }); expect(r.status).toBe(200)
    expect((await send('GET', '/api/homes', undefined, bia)).status).toBe(401); bia = cookieOf(r); expect((await send('GET', '/api/homes', undefined, bia)).status).toBe(200)
    await send('DELETE', '/api/people/Bia', undefined, ana); expect((await send('GET', '/api/homes', undefined, bia)).status).toBe(401)
    expect((await send('DELETE', '/api/people/Ana', undefined, ana)).status).toBe(400)
  })
  it('deletes old files that no version uses, and removed homes, only after 60 days', async () => {
    const files = new Files(dir), day = (n: number) => ({ store, files, now: () => new Date(Date.now() + n * 864e5) })
    const h = (await (await send('GET', '/api/homes/casa', undefined, ana)).json()) as { tag: string; home: Home }, data = new Uint8Array([1])
    h.home.things.push({ id: 't', name: 'x', qty: 1, at: null, tags: [], note: '', photos: ['foto-1'], loans: [] }); expect((await put(h.home, h.tag, ana)).status).toBe(200)
    await send('PUT', '/api/homes/casa/files/loose', data, ana); await send('PUT', '/api/homes/outra/files/o', data, ana); await send('PUT', '/api/homes/nobody/files/o', data, ana); await send('DELETE', '/api/homes/outra', undefined, ana)
    await clean(day(59)); expect(Object.keys(await files.sizes('casa')).sort()).toEqual(['foto-1', 'loose']); expect(await files.sizes('outra')).toEqual({ o: 1 }); expect(await files.sizes('nobody')).toEqual({ o: 1 })
    await clean(day(61)); expect(await files.sizes('casa')).toHaveProperty('foto-1'); expect(await files.sizes('casa')).not.toHaveProperty('loose'); expect(await files.sizes('nobody')).toEqual({}); expect(await readdir(dir)).not.toContain('outra')
  })
  it('stores text that a database does not like', async () => {
    const h = { ...newHome('Zero \0 half \ud83d', 'T\0\ud83d'), id: 'odd' }; expect((await put(h, '', ana)).status).toBe(200)
    expect((await (await send('GET', '/api/homes/odd', undefined, ana)).json()).home.floors[0].name).toBe('T\0\ud83d')
    for (const name of ['.', '..', '\0']) expect((await send('POST', '/api/people', { name, password: WORD }, ana)).status).toBe(400)
  })
  it('slows down guesses, and forgets a session after half a year', async () => {
    const guess = () => send('POST', '/api/login', { name: 'Ana', password: 'wrong wrong' })
    // All at once does not help.
    const all = await Promise.all(Array.from({ length: 40 }, guess)); expect(all.filter(r => r.status === 401)).toHaveLength(5); expect(all.filter(r => r.status === 429)).toHaveLength(35)
    expect((await guess()).status).toBe(429); expect((await send('POST', '/api/login', { name: 'Ana', password: WORD })).status).toBe(429)
    clock += 11e3; expect((await send('POST', '/api/login', { name: 'Ana', password: WORD })).status).toBe(200)
    clock += 181 * 864e5; expect((await send('GET', '/api/homes', undefined, ana)).status).toBe(401)
  })
})
