import { randomBytes } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

export const ID = /^[\w-]{1,80}$/
/** Photos and PDFs, one folder for each home. A file never changes, so nothing is written twice. */
export class Files {
  private root: string
  constructor(root: string) { this.root = root }
  private path(home: string, id = '') {
    if (!ID.test(home) || (id && !ID.test(id))) throw new Error('not an id')
    return join(this.root, home, id)
  }
  async sizes(home: string): Promise<Record<string, number>> {
    const names = await readdir(this.path(home)).catch(() => [])
    return Object.fromEntries(await Promise.all(names.filter(n => ID.test(n)).map(async n => [n, (await stat(this.path(home, n))).size] as const)))
  }
  /** The homes that have a folder. */
  async homes(): Promise<string[]> { return (await readdir(this.root).catch(() => [])).filter(n => ID.test(n)) }
  /** The size of all files of all homes. */
  async total(): Promise<number> { let n = 0; for (const h of await this.homes()) for (const x of Object.values(await this.sizes(h))) n += x; return n }
  /** Deletes what a broken upload left behind. */
  async sweep(home: string, before: Date): Promise<void> {
    for (const n of await readdir(this.path(home)).catch(() => [])) if (!ID.test(n) && (await stat(join(this.path(home), n))).mtime < before) await rm(join(this.path(home), n), { force: true })
  }
  async remove(home: string, id = '') { await rm(this.path(home, id), { recursive: true, force: true }) }
  /** When a file came in. */
  async added(home: string, id: string): Promise<Date> { return (await stat(this.path(home, id))).mtime }
  async read(home: string, id: string): Promise<Buffer | null> { return readFile(this.path(home, id)).catch((e: NodeJS.ErrnoException) => { if (e.code === 'ENOENT') return null; throw e }) }
  async write(home: string, id: string, data: Buffer): Promise<void> {
    await mkdir(this.path(home), { recursive: true })
    // A name with a dot is never served. The file gets its real name when it is complete.
    const part = join(this.path(home), `${id}.${randomBytes(4).toString('hex')}`)
    try { await writeFile(part, data, { flush: true }); await rename(part, this.path(home, id)) } catch (e) { await rm(part, { force: true }); throw e }
  }
}
