import { useEffect, useState } from 'react'
import { applyUpdate, checkForUpdate, markAppReady, NATIVE_LEVEL, updateChannel, type UpdateInfo } from '../lib/liveUpdate'

export default function UpdateBanner() {
  const [info, setInfo] = useState<UpdateInfo | null>(null)
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    markAppReady()
    const check = () => {
      if (document.visibilityState === 'visible') void checkForUpdate().then(setInfo)
    }
    check()
    document.addEventListener('visibilitychange', check)
    window.addEventListener('online', check)
    return () => {
      document.removeEventListener('visibilitychange', check)
      window.removeEventListener('online', check)
    }
  }, [])

  if (!info) return null
  const needsApk = info.native !== NATIVE_LEVEL

  async function install() {
    if (!info) return
    setBusy(true)
    setFailed(false)
    try {
      await applyUpdate(info)
    } catch {
      setFailed(true)
      setBusy(false)
    }
  }

  return (
    <div className="fixed inset-x-3 bottom-3 z-[60] flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary bg-white p-3 text-sm font-semibold text-ink shadow-2xl">
      <span>
        {needsApk ? 'يوجد إصدار جديد يحتاج إلى تثبيت APK من الأستاذ.' : failed ? 'تعذّر التحديث، حاول مرة أخرى.' : updateChannel() === 'beta' ? 'تحديث تجريبي (لجهاز الأستاذ).' : 'يوجد تحديث جديد للتطبيق.'}
      </span>
      {!needsApk && (
        <button type="button" disabled={busy} onClick={() => void install()} className="rounded-lg bg-primary px-4 py-2 text-white disabled:opacity-60">
          {busy ? 'جارٍ التحديث...' : 'تحديث الآن'}
        </button>
      )}
    </div>
  )
}
