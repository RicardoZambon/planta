// Draws the app icons. Run it again only when the sign changes: node scripts/icons.mjs
import { writeFileSync } from 'node:fs'
import { crc32, deflateSync } from 'node:zlib'

// The sign on a 32 x 32 grid: an outline of a home with one inner wall. Each line is x0, y0, x1, y1.
const LINES = [[7, 7, 7, 25], [7, 7, 25, 7], [25, 7, 25, 25], [19, 25, 25, 25], [7, 16, 16, 16]], HALF = 1.7
const GREEN = [29, 90, 78], YELLOW = [246, 199, 34]

function png(size, scale) {
  const rows = Buffer.alloc((size * 3 + 1) * size)
  const covered = (x, y) => LINES.some(([a, b, c, d]) => x >= a - HALF && x <= c + HALF && y >= b - HALF && y <= d + HALF)
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    let n = 0
    for (let k = 0; k < 16; k++) if (covered(16 + (((i + (k % 4) / 4 + 0.125) / size) * 32 - 16) / scale, 16 + (((j + (k >> 2) / 4 + 0.125) / size) * 32 - 16) / scale)) n++
    for (let c = 0; c < 3; c++) rows[j * (size * 3 + 1) + 1 + i * 3 + c] = Math.round(GREEN[c] + ((YELLOW[c] - GREEN[c]) * n) / 16)
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8)
    out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4)
    return out
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 2
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows, { level: 9 })), chunk('IEND', Buffer.alloc(0))])
}
const at = new URL('../public/', import.meta.url)
writeFileSync(new URL('icon-192.png', at), png(192, 1))
writeFileSync(new URL('icon-512.png', at), png(512, 1))
writeFileSync(new URL('icon-maskable.png', at), png(512, 0.78))
writeFileSync(new URL('icon-apple.png', at), png(180, 0.95))
