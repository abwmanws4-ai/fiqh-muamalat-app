interface Props {
  online: boolean
  savedAt: number | null
}

export default function SyncStatus({ online, savedAt }: Props) {
  const when = savedAt ? new Date(savedAt).toLocaleString('ar-SA-u-nu-latn', { dateStyle: 'medium', timeStyle: 'short' }) : null

  if (!online) {
    return (
      <p className="rounded-xl border border-warning bg-warning-soft px-4 py-2.5 text-sm font-semibold text-ink">
        📡 أنت غير متصل. {when ? `تعرض النسخة المحفوظة، آخر مزامنة: ${when}.` : 'لم يُحفظ هذا القسم بعد، افتحه مرة وأنت متصل.'} الإرسال والتعديل متوقفان حتى يعود الإنترنت.
      </p>
    )
  }
  return when ? <p className="text-xs font-semibold text-ink-muted">آخر مزامنة: {when}</p> : null
}
