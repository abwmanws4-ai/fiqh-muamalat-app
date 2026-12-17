import { useEffect, useState } from 'react'

let networkFailed = false
const listeners = new Set<() => void>()

function emit() {
  for (const fn of listeners) fn()
}

export function isNetworkError(err: unknown): boolean {
  const msg = typeof err === 'string' ? err : (err as { message?: string } | null)?.message ?? ''
  return /failed to fetch|networkerror|load failed|network request failed|fetch/i.test(msg)
}

export function reportNetworkError(): void {
  if (!networkFailed) { networkFailed = true; emit() }
}

export function reportNetworkSuccess(): void {
  if (networkFailed) { networkFailed = false; emit() }
}

export function isOnlineNow(): boolean {
  return navigator.onLine && !networkFailed
}

export function useOnline(): boolean {
  const [online, setOnline] = useState(() => navigator.onLine && !networkFailed)
  useEffect(() => {
    const update = () => setOnline(navigator.onLine && !networkFailed)
    const onBrowserOnline = () => { networkFailed = false; update() }
    listeners.add(update)
    window.addEventListener('online', onBrowserOnline)
    window.addEventListener('offline', update)
    return () => {
      listeners.delete(update)
      window.removeEventListener('online', onBrowserOnline)
      window.removeEventListener('offline', update)
    }
  }, [])
  return online
}