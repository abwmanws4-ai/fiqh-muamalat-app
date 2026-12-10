import { useEffect, useState } from 'react'

interface OfflineBannerProps {
  lastSynced: number | null
}

function formatSyncTime(ts: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000))
  if (diffSec < 60) return 'الآن'
  if (diffSec < 3600) return `قبل ${Math.floor(diffSec / 60)} دقيقة`
  if (diffSec < 86400) return `قبل ${Math.floor(diffSec / 3600)} ساعة`
  return new Date(ts).toLocaleDateString('ar-SA')
}

export default function OfflineBanner({ lastSynced }: OfflineBannerProps) {
  const [online, setOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine
  )

  useEffect(() => {
    const onOnline = () => setOnline(true)
    const onOffline = () => setOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  if (!online) {
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning bg-warning-soft px-4 py-2.5 text-sm font-semibold text-ink">
        <span>📡 وضع عدم الاتصال — يتم عرض البيانات المحفوظة محليًا على جهازك</span>
        {lastSynced && (
          <span className="text-xs text-ink-muted">آخر مزامنة: {formatSyncTime(lastSynced)}</span>
        )}
      </div>
    )
  }

  if (!lastSynced) return null

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-secondary/25 bg-secondary-soft/60 px-4 py-2 text-xs font-semibold text-secondary">
      <span>✅ الدروس والمواد محفوظة للعمل بدون إنترنت</span>
      <span>آخر مزامنة: {formatSyncTime(lastSynced)}</span>
    </div>
  )
}