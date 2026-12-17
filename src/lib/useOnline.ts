import { useEffect, useState } from 'react'

let networkFailed = false
const listeners = new Set<() => void>()

function emit() {
  for (const fn of listeners) fn()
}

export function isNetworkError(err: unknown): boolean {
  if (!err) return false
  if (typeof navigator !== 'undefined' && !navigator.onLine) return true
  const e = err as { code?: string; name?: string; message?: string; details?: string }
  // أي خطأ يحمل رمز Postgres/PostgREST يُعدّ استجابة من الخادم لا خطأ شبكة
  if (typeof e.code === 'string' && (/^[0-9A-Z]{5}$/.test(e.code) || /^PGRST\d+$/i.test(e.code))) {
    return false
  }
  const msg = `${e.name ?? ''} ${e.message ?? ''} ${e.details ?? ''} ${typeof err === 'string' ? err : ''}`.toLowerCase()
  return (
    msg.includes('unable to resolve host') ||
    msg.includes('no address associated') ||
    msg.includes('unknownhost') ||
    msg.includes('failed to fetch') ||
    msg.includes('network request failed') ||
    msg.includes('networkerror') ||
    msg.includes('load failed') ||
    msg.includes('timeout') ||
    msg.includes('timed out') ||
    msg.includes('econn') ||
    msg.includes('aborterror') ||
    msg.includes('err_internet') ||
    msg.includes('err_name_not_resolved')
  )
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