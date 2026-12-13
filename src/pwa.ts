import { registerSW } from 'virtual:pwa-register'

let registration: ServiceWorkerRegistration | undefined
const check = () => { void registration?.update().catch(() => { /* offline: try again next time */ }) }

/**
 * Registers the service worker. With autoUpdate, a new version activates as soon as it has
 * downloaded and the page reloads into it. We also look for one whenever the app returns to
 * the foreground (an installed PWA on a phone is often resumed rather than reopened) and hourly.
 */
export function startPwa() {
  if (!('serviceWorker' in navigator)) return
  registerSW({
    immediate: true,
    onRegisteredSW(_url, r) {
      registration = r
      if (!r) return
      document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check() })
      setInterval(check, 60 * 60 * 1000)
    }
  })
}

/** Looks for a newer version, waits for it to finish downloading, then reloads into it. */
export async function updateApp() {
  const r = registration ?? await navigator.serviceWorker?.getRegistration()
  if (r) {
    try { await r.update() } catch { /* offline: a reload still refreshes from cache */ }
    if (r.installing || r.waiting) {
      await new Promise<void>(resolve => {
        const timer = setTimeout(resolve, 15000)
        navigator.serviceWorker.addEventListener('controllerchange', () => { clearTimeout(timer); resolve() }, { once: true })
      })
    }
  }
  window.location.reload()
}
