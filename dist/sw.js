// Keeps Planta working without a connection. The build writes the version.
// It holds only the files of the app. The homes are in IndexedDB, and this file never touches them.
const VERSION = '07344b7835c0'
const CACHE = `planta-${VERSION}`
const FILES = ['index.html', 'manifest.webmanifest', 'icon-192.png', 'icon-512.png', 'icon-maskable.png', 'icon-apple.png']
const url = name => new URL(name, self.registration.scope).href

self.addEventListener('install', e => e.waitUntil((async () => {
  const got = await Promise.all(FILES.map(f => fetch(url(f), { cache: 'reload' })))
  if (got.some(r => !r.ok)) throw new Error('a file is missing')
  // A server can still send the old page for some minutes. Then this install fails, and the browser tries again later.
  if (!(await got[0].clone().text()).includes(`content="${VERSION}"`)) throw new Error('the page is from another version')
  const cache = await caches.open(CACHE)
  await Promise.all(FILES.map((f, i) => cache.put(url(f), got[i])))
})()))

// Other pages can live on the same address. Only the caches of Planta are removed.
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(keys =>
  Promise.all(keys.filter(k => /^planta-[0-9a-f]+$/.test(k) && k !== CACHE).map(k => caches.delete(k))))))

// A new version waits until the person accepts it, or until every tab is closed.
self.addEventListener('message', e => { if (e.data === 'use-new-version') self.skipWaiting() })

self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return
  const asked = e.request.url.split(/[?#]/)[0]
  const file = asked === self.registration.scope ? url('index.html') : asked
  if (!FILES.some(f => url(f) === file)) return
  e.respondWith(caches.open(CACHE).then(c => c.match(file)).then(r => r ?? fetch(e.request)))
})
