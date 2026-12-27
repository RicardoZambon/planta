/** Undo and redo with full copies. The copies are small, because photos are not in the model. */
export class History {
  private past: string[] = []
  private future: string[] = []
  private now: string
  private limit: number
  constructor(start: unknown, limit = 200) {
    this.now = JSON.stringify(start)
    this.limit = limit
  }

  /** Keeps the new state. Returns false when nothing changed. */
  push(state: unknown): boolean {
    const next = JSON.stringify(state)
    if (next === this.now) return false
    this.past.push(this.now)
    if (this.past.length > this.limit) this.past.shift()
    this.now = next
    this.future = []
    return true
  }
  get canUndo() { return this.past.length > 0 }
  get canRedo() { return this.future.length > 0 }
  current<T>(): T { return JSON.parse(this.now) as T }
  undo<T>(): T | null {
    const s = this.past.pop()
    if (s === undefined) return null
    this.future.push(this.now)
    this.now = s
    return JSON.parse(s) as T
  }
  redo<T>(): T | null {
    const s = this.future.pop()
    if (s === undefined) return null
    this.past.push(this.now)
    this.now = s
    return JSON.parse(s) as T
  }
  /** Every photo id that a kept state can still need. */
  mentions(id: string): boolean {
    return [this.now, ...this.past, ...this.future].some(s => s.includes(id))
  }
}
