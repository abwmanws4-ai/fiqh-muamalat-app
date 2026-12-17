import { useCallback, useEffect, useRef, useState } from 'react'
import { supabase } from '../../lib/supabase'
import { loadCache, saveCache } from '../../lib/offlineDb'
import OfflineBanner from '../../components/OfflineBanner'
import {
  downloadMaterialOffline,
  openOfflineFile,
  getSavedFilesMap,
  isNativeAndroid,
  removeOfflineFile,
  saveAllMaterials,
  type OfflineFileMeta,
  type SaveAllProgress,
  type SaveAllResult,
} from '../../lib/offlineFiles'
import { isNetworkError, reportNetworkError, reportNetworkSuccess, useOnline } from '../../lib/useOnline'
import { card } from '../../components/ui'

interface Week { id: string; number: number; title: string; summary: string | null }
interface Lesson { id: string; week_id: string; title: string; body: string | null; position: number }
type Kind = 'slides' | 'document' | 'link'
interface Material {
  id: string
  week_id: string
  lesson_id: string | null
  title: string
  kind: Kind
  view_path: string | null
  download_path: string | null
  url: string | null
  position: number
}

interface ViewState {
  material: Material
  url: string
  downloadUrl: string
}

const BUCKET = 'course-files'

function getExternalUrl(m: Pick<Material, 'url' | 'view_path' | 'download_path'>): string | null {
  for (const candidate of [m.url, m.view_path, m.download_path]) {
    if (candidate && /^https?:\/\//i.test(candidate.trim())) return candidate.trim()
  }
  return null
}

function extFromPath(path: string): string {
  const i = path.lastIndexOf('.')
  return i > 0 ? path.slice(i + 1).toLowerCase() : ''
}

function isOffice(ext: string): boolean {
  return ['doc', 'docx', 'ppt', 'pptx', 'xls', 'xlsx', 'odt', 'ods', 'odp'].includes(ext)
}
function isImage(ext: string): boolean {
  return ['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp'].includes(ext)
}

export default function WeekPacksView() {
  const [weeks, setWeeks] = useState<Week[]>([])
  const [lessons, setLessons] = useState<Lesson[]>([])
  const [materials, setMaterials] = useState<Material[]>([])
  const [viewUrls, setViewUrls] = useState<Record<string, string | null>>({})
  const [downloadUrls, setDownloadUrls] = useState<Record<string, string | null>>({})
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [viewing, setViewing] = useState<ViewState | null>(null)
  const [openWeekId, setOpenWeekId] = useState<string | null>(null)
  const [lastSynced, setLastSynced] = useState<number | null>(null)
  const [savedFiles, setSavedFiles] = useState<Record<string, OfflineFileMeta>>(() => getSavedFilesMap())
  const [downloadingId, setDownloadingId] = useState<string | null>(null)
  const [offlineMsg, setOfflineMsg] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [syncError, setSyncError] = useState<string | null>(null)
  const online = useOnline()
  const [bulkRunning, setBulkRunning] = useState(false)
  const [bulkProgress, setBulkProgress] = useState<SaveAllProgress | null>(null)
  const [bulkResult, setBulkResult] = useState<SaveAllResult | null>(null)
  const [bulkError, setBulkError] = useState<string | null>(null)
  const cancelBulkRef = useRef(false)

  interface SyncResult {
    ok: boolean
    materials?: Material[]
    viewUrls?: Record<string, string | null>
    downloadUrls?: Record<string, string | null>
  }

  const syncData = useCallback(async (forceRefresh = false): Promise<SyncResult> => {
    if (!supabase) return { ok: false }
    interface WeekPacksCache {
      weeks: Week[]
      lessons: Lesson[]
      materials: Material[]
      viewUrls: Record<string, string | null>
      downloadUrls: Record<string, string | null>
    }

    if (forceRefresh) {
      setRefreshing(true)
      setSyncError(null)
    }

    // لا يُمسح الكاش قبل نجاح الجلب، حتى لا تضيع الدروس المحفوظة عند انقطاع الشبكة
    const cached = await loadCache<WeekPacksCache>('week_packs_v1')
    if (cached) {
      setWeeks(cached.data.weeks)
      setLessons(cached.data.lessons)
      setMaterials(cached.data.materials)
      setViewUrls(cached.data.viewUrls)
      setDownloadUrls(cached.data.downloadUrls)
      setLastSynced(cached.savedAt)
      setLoading(false)
    }

    if (typeof navigator !== 'undefined' && !navigator.onLine) {
      if (!cached) {
        setError('أنت غير متصل بالإنترنت ولا توجد دروس محفوظة محليًا بعد. اتصل بالإنترنت مرة واحدة لحفظها.')
        setLoading(false)
      } else {
        setSyncError('أنت غير متصل بالإنترنت حاليًا — يتم عرض آخر نسخة محفوظة.')
      }
      setRefreshing(false)
      return { ok: false }
    }

    try {
      // دون جلسة صالحة تعيد القاعدة قوائم فارغة، فلا نكتبها فوق الكاش
      const { data: auth } = await supabase.auth.getSession()
      if (!auth.session) {
        if (!cached) {
          setError('تعذّر الاتصال بالخادم ولا توجد دروس محفوظة محليًا بعد.')
          setLoading(false)
        } else {
          setSyncError('تعذّر الاتصال بالخادم — يتم عرض آخر نسخة محفوظة.')
        }
        return { ok: false }
      }

      const [w, l, m] = await Promise.all([
        supabase.from('weeks').select('id,number,title,summary').order('number'),
        supabase.from('lessons').select('id,week_id,title,body,position').order('position'),
        supabase.from('materials').select('id,week_id,lesson_id,title,kind,view_path,download_path,url,position').order('position'),
      ])
      if (w.error || l.error || m.error) {
        const firstErr = w.error ?? l.error ?? m.error
        if (isNetworkError(firstErr)) reportNetworkError()
        const msg = firstErr?.message || 'خطأ غير معروف'
        if (!cached) {
          setError('تعذّر تحميل المحتوى: ' + msg)
          setLoading(false)
        } else {
          setSyncError('تعذّر تحديث الدروس من الخادم: ' + msg)
        }
        setRefreshing(false)
        return { ok: false }
      }
      reportNetworkSuccess()

      const nextWeeks = (w.data ?? []) as Week[]
      const nextLessons = (l.data ?? []) as Lesson[]
      const mats = (m.data ?? []) as Material[]
      setWeeks(nextWeeks)
      setLessons(nextLessons)
      setMaterials(mats)
      setError(null)
      setSyncError(null)
      setLoading(false)

      // حفظ البيانات الأساسية فورًا في الكاش قبل انتظار روابط الملفات
      const initialView: Record<string, string | null> = { ...(cached?.data.viewUrls ?? {}) }
      const initialDownload: Record<string, string | null> = { ...(cached?.data.downloadUrls ?? {}) }
      const earlySync = await saveCache<WeekPacksCache>('week_packs_v1', {
        weeks: nextWeeks,
        lessons: nextLessons,
        materials: mats,
        viewUrls: initialView,
        downloadUrls: initialDownload,
      })
      setLastSynced(earlySync)

      // توليد الروابط الموقّعة بالتوازي وبشكل آمن لكل ملف على حدة
      const nextView: Record<string, string | null> = {}
      const nextDownload: Record<string, string | null> = {}

      await Promise.all(mats.map(async (mat) => {
        const extUrl = getExternalUrl(mat)
        if (extUrl) {
          nextView[mat.id] = extUrl
          nextDownload[mat.id] = null
          return
        }
        if (mat.kind === 'link') {
          nextView[mat.id] = mat.url
          nextDownload[mat.id] = null
          return
        }
        const path = mat.view_path ?? mat.download_path
        if (!path || !supabase) {
          nextView[mat.id] = null
          nextDownload[mat.id] = null
          return
        }
        try {
          const [viewRes, dlRes] = await Promise.all([
            supabase.storage.from(BUCKET).createSignedUrl(path, 86400),
            supabase.storage.from(BUCKET).createSignedUrl(path, 86400, { download: true }),
          ])
          nextView[mat.id] = viewRes.data?.signedUrl ?? null
          nextDownload[mat.id] = dlRes.data?.signedUrl ?? null
        } catch {
          nextView[mat.id] = initialView[mat.id] ?? null
          nextDownload[mat.id] = initialDownload[mat.id] ?? null
        }
      }))

      setViewUrls(nextView)
      setDownloadUrls(nextDownload)
      const syncedAt = await saveCache<WeekPacksCache>('week_packs_v1', {
        weeks: nextWeeks,
        lessons: nextLessons,
        materials: mats,
        viewUrls: nextView,
        downloadUrls: nextDownload,
      })
      setLastSynced(syncedAt)
      return { ok: true, materials: mats, viewUrls: nextView, downloadUrls: nextDownload }
    } catch (err) {
      if (isNetworkError(err)) reportNetworkError()
      const msg = err instanceof Error ? err.message : 'تعذّر الاتصال بالخادم'
      if (!cached) {
        setError('تعذّر الاتصال بالخادم ولا توجد دروس محفوظة محليًا بعد.')
        setLoading(false)
      } else {
        setSyncError('تعذّر تحديث الدروس: ' + msg)
      }
      return { ok: false }
    } finally {
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void syncData(false)
  }, [syncData])

  async function openViewer(m: Material) {
    const view = viewUrls[m.id]
    const path = m.view_path ?? m.download_path ?? ''

    if (isNativeAndroid() && savedFiles[m.id]) {
      setOfflineMsg(null)
      try {
        await openOfflineFile(m.id, path, m.kind === 'slides')
      } catch {
        if (view && navigator.onLine) {
          setOfflineMsg('تعذّر فتح النسخة المحفوظة، فُتحت النسخة السحابية.')
          window.open(view, '_blank', 'noopener,noreferrer')
        } else {
          setOfflineMsg('❌ تعذّر فتح الملف. تأكد من وجود تطبيق على الهاتف يقرأ PDF أو Office.')
        }
      }
      return
    }

    if (!view) return
    // عارض أندرويد المدمج لا يعرض PDF
    if (isNativeAndroid() && extFromPath(path) === 'pdf') {
      window.open(view, '_blank', 'noopener,noreferrer')
      return
    }
    setViewing({ material: m, url: view, downloadUrl: downloadUrls[m.id] ?? view })
  }

  async function handleSaveOffline(m: Material) {
    const src = downloadUrls[m.id] ?? viewUrls[m.id]
    if (!src) return
    setDownloadingId(m.id)
    setOfflineMsg(null)
    try {
      const meta = await downloadMaterialOffline(m.id, m.title, src)
      if (meta) {
        setSavedFiles(getSavedFilesMap())
        setOfflineMsg(`✅ تم حفظ «${m.title}» للعمل بدون إنترنت.`)
      } else {
        setOfflineMsg(`⬇ تم بدء تنزيل «${m.title}» إلى جهازك.`)
      }
    } catch (err) {
      setOfflineMsg(err instanceof Error ? `❌ ${err.message}` : '❌ تعذّر حفظ الملف محليًا.')
    } finally {
      setDownloadingId(null)
    }
  }

  async function handleRemoveOffline(m: Material) {
    await removeOfflineFile(m.id)
    setSavedFiles(getSavedFilesMap())
    setOfflineMsg(`🗑 تم حذف النسخة المحلية من «${m.title}».`)
  }

  async function handleSaveAll() {
    if (!online) {
      setBulkError('يتطلب اتصالًا بالإنترنت.')
      return
    }
    cancelBulkRef.current = false
    setBulkRunning(true)
    setBulkProgress(null)
    setBulkResult(null)
    setBulkError(null)

    const refreshed = await syncData(true)
    if (!refreshed.ok || !refreshed.materials || !refreshed.viewUrls || !refreshed.downloadUrls) {
      setBulkError('تعذّر تجديد روابط الملفات من الخادم. تأكد من الاتصال بالإنترنت وحاول مرة أخرى.')
      setBulkRunning(false)
      return
    }

    const res = await saveAllMaterials(
      refreshed.materials,
      (m) => refreshed.downloadUrls![m.id] ?? refreshed.viewUrls![m.id],
      (p) => setBulkProgress(p),
      () => cancelBulkRef.current
    )
    setSavedFiles(getSavedFilesMap())
    setBulkResult(res)
    setBulkProgress(null)
    setBulkRunning(false)
  }

  if (loading) return <section className={card}><p className="text-ink-muted text-lg">جارٍ التحميل...</p></section>
  if (error) return <section className={card}><p className="text-sm font-semibold text-error">{error}</p></section>
  if (weeks.length === 0) return <section className={card}><p className="text-ink-muted">لم يُنشر أي أسبوع بعد.</p></section>

  return (
    <div className="space-y-5">
      <OfflineBanner lastSynced={lastSynced} />
      {offlineMsg && (
        <div className="rounded-xl border border-primary/25 bg-primary-soft px-4 py-2.5 text-sm font-semibold text-primary">{offlineMsg}</div>
      )}
      {syncError && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-warning bg-warning/15 px-4 py-2.5 text-sm font-semibold text-ink">
          <span>⚠️ {syncError}</span>
          <button
            type="button"
            disabled={refreshing}
            onClick={() => void syncData(true)}
            className="rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-white hover:bg-primary-hover disabled:opacity-50"
          >
            إعادة المحاولة
          </button>
        </div>
      )}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-2xl font-bold text-primary">📚 دروس الأسابيع</h2>
        <div className="flex flex-wrap items-center gap-2">
          {isNativeAndroid() && (
            <div className="flex flex-col items-end gap-1">
              <button
                type="button"
                disabled={!online || bulkRunning || refreshing}
                onClick={() => void handleSaveAll()}
                className="rounded-xl bg-secondary px-4 py-2 text-sm font-semibold text-white shadow-sm transition hover:bg-secondary-hover disabled:opacity-50"
              >
                {bulkRunning ? '⏳ جارٍ حفظ الملفات...' : '⬇ حفظ كل ملفات المقرر'}
              </button>
              {!online && <span className="text-xs text-ink-muted">يتطلب اتصالًا بالإنترنت</span>}
            </div>
          )}
          <button
            type="button"
            disabled={refreshing || bulkRunning}
            onClick={() => void syncData(true)}
            className="rounded-xl border border-primary bg-white px-4 py-2 text-sm font-semibold text-primary shadow-sm transition hover:bg-primary-soft disabled:opacity-50"
          >
            {refreshing ? '⏳ جارٍ التحديث...' : '🔄 تحديث الدروس'}
          </button>
        </div>
      </div>

      {isNativeAndroid() && bulkRunning && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-secondary/30 bg-secondary-soft/40 px-4 py-3 text-sm">
          <div>
            <div className="font-bold text-secondary">
              {bulkProgress
                ? `تقدم: ${bulkProgress.current} من ${bulkProgress.total}`
                : 'جارٍ تحديث روابط الملفات...'}
            </div>
            {bulkProgress && (
              <div className="mt-0.5 text-xs text-ink-muted">{bulkProgress.title}</div>
            )}
          </div>
          <button
            type="button"
            onClick={() => { cancelBulkRef.current = true }}
            className="rounded-lg border border-error bg-white px-3 py-1.5 text-xs font-semibold text-error hover:bg-error-soft"
          >
            إيقاف
          </button>
        </div>
      )}

      {isNativeAndroid() && bulkError && (
        <div className="rounded-xl border border-error/40 bg-error-soft px-4 py-3 text-sm font-semibold text-error">
          ❌ {bulkError}
        </div>
      )}

      {isNativeAndroid() && bulkResult && (
        <div className="space-y-2 rounded-xl border border-light-blue bg-white p-4 text-sm shadow-sm">
          {bulkResult.stoppedByOffline && (
            <p className="font-bold text-error">📡 انقطع الاتصال — تم الاحتفاظ بما حُفظ قبل الانقطاع.</p>
          )}
          {bulkResult.cancelled && (
            <p className="font-bold text-ink">⏹ تم إيقاف الحفظ — تم الاحتفاظ بما حُفظ.</p>
          )}
          <p className="font-semibold text-ink">
            ✅ حُفظ: {bulkResult.saved} | ⏭ تُخطي (محفوظ أو رابط): {bulkResult.skipped} | ❌ فشل: {bulkResult.failed.length}
          </p>
          {bulkResult.failed.length > 0 && (
            <ul className="list-disc space-y-1 ps-5 text-xs text-error">
              {bulkResult.failed.map((f, idx) => (
                <li key={idx}>
                  <span className="font-bold">{f.title}:</span> {f.reason}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {weeks.map((w) => {
        const wLessons = lessons.filter((l) => l.week_id === w.id)
        const isOpen = openWeekId === w.id
        return (
          <section key={w.id} className="overflow-hidden rounded-2xl border border-light-blue bg-white shadow-sm">
            <button
              className={`flex w-full items-center justify-between gap-3 px-5 py-4 text-start transition ${
                isOpen
                  ? 'bg-gradient-to-l from-primary to-primary-hover text-white'
                  : 'bg-white hover:bg-primary-soft'
              }`}
              onClick={() => setOpenWeekId(isOpen ? null : w.id)}
            >
              <div className="flex flex-wrap items-center gap-3">
                <span className={`text-2xl ${isOpen ? 'text-white' : 'text-primary'}`}>
                  {isOpen ? '▼' : '▶'}
                </span>
                <span className={`text-lg font-bold ${isOpen ? 'text-white' : 'text-primary'}`}>
                  الأسبوع {w.number}: {w.title}
                </span>
                <span className={`rounded-lg px-2 py-0.5 text-xs font-semibold ${
                  isOpen ? 'bg-white/20 text-white' : 'bg-primary-soft text-primary'
                }`}>
                  {wLessons.length} درس
                </span>
              </div>
              <span className={`text-sm ${isOpen ? 'text-white/80' : 'text-ink-muted'}`}>
                {isOpen ? 'إغلاق' : 'عرض'}
              </span>
            </button>

            {isOpen && (
              <div className="border-t border-light-blue bg-bg p-4">
                {w.summary && (
                  <p className="mb-4 rounded-xl bg-white p-4 text-sm leading-7 text-ink-muted">
                    {w.summary}
                  </p>
                )}

                <div className="space-y-4">
                  {wLessons.length === 0 ? (
                    <p className="rounded-xl bg-white p-4 text-center text-sm text-ink-muted">
                      لا دروس في هذا الأسبوع بعد.
                    </p>
                  ) : (
                    wLessons.map((l) => (
                      <LessonView
                        key={l.id}
                        lesson={l}
                        materials={materials.filter((m) => m.lesson_id === l.id)}
                        viewUrls={viewUrls}
                        downloadUrls={downloadUrls}
                        savedFiles={savedFiles}
                        downloadingId={downloadingId}
                        onOpen={(m) => { void openViewer(m) }}
                        onSaveOffline={(m) => { void handleSaveOffline(m) }}
                        onRemoveOffline={(m) => { void handleRemoveOffline(m) }}
                      />
                    ))
                  )}
                </div>
              </div>
            )}
          </section>
        )
      })}

      {viewing && (
        <FileViewerModal
          material={viewing.material}
          url={viewing.url}
          downloadUrl={viewing.downloadUrl}
          onClose={() => setViewing(null)}
        />
      )}
    </div>
  )
}

/* ============================================================
   قسم الدرس — مطوي بخلفية خضراء خفيفة
   ============================================================ */
function LessonView({ lesson, materials, viewUrls, downloadUrls, savedFiles, downloadingId, onOpen, onSaveOffline, onRemoveOffline }: {
  lesson: Lesson
  materials: Material[]
  viewUrls: Record<string, string | null>
  downloadUrls: Record<string, string | null>
  savedFiles: Record<string, OfflineFileMeta>
  downloadingId: string | null
  onOpen: (m: Material) => void
  onSaveOffline: (m: Material) => void
  onRemoveOffline: (m: Material) => void
}) {
  const [open, setOpen] = useState(false)

  const docs = materials.filter((m) => m.kind === 'document')
  const slides = materials.filter((m) => m.kind === 'slides')
  const links = materials.filter((m) => m.kind === 'link')
  const totalCount = docs.length + slides.length + links.length

  return (
    <section className="overflow-hidden rounded-xl border-2 border-secondary/25 border-s-4 border-s-secondary shadow-sm">
      <button
        className="flex w-full items-center justify-between gap-3 bg-secondary-soft/60 px-4 py-3 text-start transition hover:bg-secondary-soft/90"
        onClick={() => setOpen(!open)}
      >
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xl text-secondary">{open ? '▼' : '▶'}</span>
          <span className="text-base font-bold text-secondary">
            {(() => {
              const isDefaultTitle = !lesson.title || lesson.title === `الدرس ${lesson.position}`
              return `📖 ${isDefaultTitle ? `الدرس ${lesson.position}` : `الدرس ${lesson.position}: ${lesson.title}`}`
            })()}
          </span>
          <span className="rounded-lg bg-white/80 px-2 py-0.5 text-xs font-semibold text-secondary ring-1 ring-secondary/20">
            {totalCount} مادة
          </span>
        </div>
        <span className="text-sm font-semibold text-secondary/80">{open ? 'إغلاق' : 'عرض'}</span>
      </button>

      {open && (
        <div className="space-y-4 border-t border-secondary/15 bg-secondary-soft/20 p-4">
          {lesson.body && (
            <div className="whitespace-pre-wrap rounded-xl bg-white p-4 text-base leading-8 text-ink">
              {lesson.body}
            </div>
          )}

          {docs.length > 0 && (
            <MaterialGroup title="📄 المادة الخام (الدروس والشرح)" items={docs} viewUrls={viewUrls} downloadUrls={downloadUrls} savedFiles={savedFiles} downloadingId={downloadingId} onOpen={onOpen} onSaveOffline={onSaveOffline} onRemoveOffline={onRemoveOffline} />
          )}
          {slides.length > 0 && (
            <MaterialGroup title="📊 العرض التقديمي (باوربوينت)" items={slides} viewUrls={viewUrls} downloadUrls={downloadUrls} savedFiles={savedFiles} downloadingId={downloadingId} onOpen={onOpen} onSaveOffline={onSaveOffline} onRemoveOffline={onRemoveOffline} />
          )}
          {links.length > 0 && (
            <MaterialGroup title="🔗 روابط خارجية (فيديوهات ومواد مساندة)" items={links} viewUrls={viewUrls} downloadUrls={downloadUrls} savedFiles={savedFiles} downloadingId={downloadingId} onOpen={onOpen} onSaveOffline={onSaveOffline} onRemoveOffline={onRemoveOffline} />
          )}
        </div>
      )}
    </section>
  )
}

/* ============================================================
   مجموعة مواد
   ============================================================ */
function MaterialGroup({ title, items, viewUrls, downloadUrls, savedFiles, downloadingId, onOpen, onSaveOffline, onRemoveOffline }: {
  title: string
  items: Material[]
  viewUrls: Record<string, string | null>
  downloadUrls: Record<string, string | null>
  savedFiles: Record<string, OfflineFileMeta>
  downloadingId: string | null
  onOpen: (m: Material) => void
  onSaveOffline: (m: Material) => void
  onRemoveOffline: (m: Material) => void
}) {
  const nativeAndroid = isNativeAndroid()
  return (
    <div className="rounded-xl border border-light-blue bg-white p-4">
      <h5 className="mb-3 text-base font-bold text-primary">{title}</h5>
      <ul className="space-y-2">
        {items.map((m) => {
          const view = viewUrls[m.id]
          const dl = downloadUrls[m.id]
          const isSaved = Boolean(savedFiles[m.id])
          const isBusy = downloadingId === m.id
          const canView = !!view || isSaved
          const extUrl = getExternalUrl(m)
          const isExternal = m.kind === 'link' || !!extUrl
          const canSaveOffline = m.kind !== 'link' && !!(dl ?? view)
          return (
            <li key={m.id} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between rounded-lg border border-light-blue p-3 transition hover:border-primary/40 hover:shadow-sm">
              <div className="min-w-0 sm:flex-1">
                <div className="flex flex-wrap items-center gap-2 font-semibold text-ink">
                  <span>
                    {m.kind === 'link' && '🔗 '}{m.kind === 'slides' && '📊 '}{m.kind === 'document' && '📄 '}
                    {m.title}
                  </span>
                  {isSaved && (
                    <span className="rounded-md bg-secondary-soft px-2 py-0.5 text-xs font-bold text-secondary ring-1 ring-secondary/25">
                      ✅ محفوظ بدون إنترنت
                    </span>
                  )}
                </div>
                {m.kind === 'link' && m.url && (
                  <div className="mt-1 break-all text-xs text-ink-muted" dir="ltr">{m.url}</div>
                )}
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={!canView}
                  onClick={() => isSaved
                    ? onOpen(m)
                    : (isExternal && view ? window.open(view, '_blank', 'noreferrer') : onOpen(m))}
                  className={
                    'inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-sm font-semibold transition ' +
                    (canView
                      ? 'border-primary bg-white text-primary hover:bg-primary-soft'
                      : 'cursor-not-allowed border-ink/20 text-ink/40')
                  }
                >
                  {isSaved ? '📂 فتح بدون إنترنت' : (isExternal ? (m.kind === 'link' ? '🔗 فتح الرابط ↗' : '📖 فتح ↗') : '📖 عرض')}
                </button>

                {canSaveOffline && !isSaved && (
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => onSaveOffline(m)}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-secondary px-4 py-2 text-sm font-semibold text-white transition hover:bg-secondary-hover disabled:opacity-60"
                  >
                    {isBusy ? '⏳ جارٍ الحفظ...' : (nativeAndroid ? '⬇ حفظ بدون إنترنت' : '⬇ تنزيل للجهاز')}
                  </button>
                )}

                {isSaved && (
                  <button
                    type="button"
                    onClick={() => onRemoveOffline(m)}
                    title="حذف النسخة المحفوظة محليًا"
                    className="inline-flex items-center rounded-xl border border-error/40 bg-white px-3 py-2 text-sm font-semibold text-error transition hover:bg-error-soft"
                  >
                    🗑
                  </button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/* ============================================================
   نافذة العرض المدمج
   ============================================================ */
function FileViewerModal({ material, url, downloadUrl, onClose }: {
  material: Material
  url: string
  downloadUrl: string
  onClose: () => void
}) {
  const path = material.view_path ?? material.download_path ?? ''
  const ext = extFromPath(path)
  const office = isOffice(ext)
  const image = isImage(ext)
  const pdf = ext === 'pdf'

  const officeViewerUrl = office
    ? `https://view.officeapps.live.com/op/embed.aspx?src=${encodeURIComponent(url)}`
    : url

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-2 md:p-6" onClick={onClose}>
      <div className="flex h-[95vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-light-blue bg-gradient-to-l from-primary-soft/40 to-white px-4 py-3">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-2xl">
              {material.kind === 'slides' ? '📊' : material.kind === 'document' ? '📄' : '🔗'}
            </span>
            <h3 className="truncate text-base font-bold text-primary md:text-lg">{material.title}</h3>
            {office && <span className="rounded bg-primary-soft px-2 py-0.5 text-xs font-semibold text-primary">Office Viewer</span>}
            {pdf && <span className="rounded bg-error-soft px-2 py-0.5 text-xs font-semibold text-error">PDF</span>}
            {image && <span className="rounded bg-secondary-soft px-2 py-0.5 text-xs font-semibold text-secondary">صورة</span>}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <a
              href={downloadUrl}
              download
              className="inline-flex items-center gap-1.5 rounded-xl bg-secondary px-4 py-2 text-sm font-semibold text-white transition hover:bg-secondary-hover"
            >
              ⬇ تحميل
            </a>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex items-center gap-1.5 rounded-xl border border-error bg-white px-4 py-2 text-sm font-semibold text-error transition hover:bg-error-soft"
            >
              ✕ إغلاق
            </button>
          </div>
        </header>

        <div className="flex-1 overflow-hidden bg-bg">
          {image ? (
            <div className="flex h-full items-center justify-center overflow-auto p-4">
              <img src={url} alt={material.title} className="max-h-full max-w-full object-contain" />
            </div>
          ) : (
            <iframe
              src={officeViewerUrl}
              title={material.title}
              className="h-full w-full border-0"
              allow="fullscreen"
            />
          )}
        </div>

        <footer className="border-t border-light-blue bg-white px-4 py-2 text-xs text-ink-muted">
          {pdf && 'يُعرض الملف عبر قارئ PDF المدمج في المتصفح.'}
          {office && 'يُعرض الملف عبر Microsoft Office Viewer.'}
          {image && 'صورة معروضة بالحجم الكامل.'}
        </footer>
      </div>
    </div>
  )
}