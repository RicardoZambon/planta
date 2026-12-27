import { ref } from 'vue'

/** True when a new version of the app is on the device and waits for the person. */
export const updateReady = ref(false)
/** True when the page opens without a connection. */
export const worksOffline = ref(false)
/** The question of the browser to install the page. Null when the browser does not offer it. */
export const installer = ref<{ prompt: () => Promise<unknown> } | null>(null)

let waiting: ServiceWorker | null = null

/** Only for the hosted page. The file on a disk has no worker and needs none. */
export async function startOffline(): Promise<void> {
  if (!import.meta.env.PROD || !location.protocol.startsWith('http')) return
  for (const [rel, href] of [['manifest', 'manifest.webmanifest'], ['apple-touch-icon', 'icon-apple.png']]) document.head.append(Object.assign(document.createElement('link'), { rel, href }))
  window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installer.value = e as unknown as { prompt: () => Promise<unknown> } })
  window.addEventListener('appinstalled', () => { installer.value = null })
  if (!('serviceWorker' in navigator)) return
  try {
    const reg = await navigator.serviceWorker.register('sw.js')
    const look = () => {
      worksOffline.value = !!reg.active
      waiting = reg.waiting
      // Without an active worker this is the first install, not an update.
      updateReady.value = !!reg.waiting && !!reg.active
    }
    look()
    reg.addEventListener('updatefound', () => reg.installing?.addEventListener('statechange', look))
    reg.installing?.addEventListener('statechange', look)
    // An installed app can stay open for days.
    let last = Date.now()
    document.addEventListener('visibilitychange', () => {
      if (document.hidden || Date.now() - last < 36e5) return
      last = Date.now()
      void reg.update().catch(() => {})
    })
  } catch { /* A plain web server without the extra files. The page still works. */ }
}

/** Changes to the new version. Save everything before. */
export function useNewVersion(): void {
  // Another tab can have changed to it already.
  if (!waiting || waiting.state !== 'installed') { location.reload(); return }
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload(), { once: true })
  waiting.addEventListener('statechange', () => { if (waiting?.state === 'activated') location.reload() })
  waiting.postMessage('use-new-version')
}
