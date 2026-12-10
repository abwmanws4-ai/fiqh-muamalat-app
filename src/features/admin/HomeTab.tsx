import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../../lib/supabase'

const card = 'rounded-2xl border border-light-blue bg-white p-5 shadow-sm'
const btnOutline = 'rounded-xl border border-primary bg-white px-4 py-2 text-sm font-semibold text-primary hover:bg-primary-soft disabled:opacity-60 transition'
const btnPrimary = 'rounded-xl bg-primary px-3.5 py-1.5 text-xs font-bold text-white hover:bg-primary-hover transition whitespace-nowrap'

type ItemKind = 'quiz_grade' | 'quiz_retake' | 'asg_grade' | 'asg_retake' | 'message'
type FilterKind = 'all' | 'quiz' | 'retake' | 'asg' | 'message'

interface InboxItem {
  id: string
  kind: ItemKind
  studentName: string
  studentNo: string | null
  isTest: boolean
  title: string
  subtitle: string
  createdAt: string
  targetTab: string
  weekNumber?: number
  attemptId?: string
  focusRetakes?: boolean
}

interface ArchivedItem {
  id: string
  kind: 'quiz' | 'asg'
  studentName: string
  title: string
  completedAt: string
  targetTab: string
  weekNumber?: number
  attemptId?: string
  focusRetakes?: boolean
}

interface Stats {
  students: number
  weeks: number
  lessons: number
  materials: number
  questions: number
  attempts: number
}

export interface NavPayload {
  weekNumber?: number
  attemptId?: string
  focusRetakes?: boolean
}

interface Props {
  isActive?: boolean
  onNavigate?: (tab: string, payload?: NavPayload) => void
}

function timeAgo(iso: string): string {
  if (!iso) return '—'
  const d = new Date(iso).getTime()
  if (Number.isNaN(d)) return '—'
  const diff = Math.max(0, (Date.now() - d) / 1000)
  if (diff < 60) return 'الآن'
  if (diff < 3600) return `قبل ${Math.floor(diff / 60)} دقيقة`
  if (diff < 86400) return `قبل ${Math.floor(diff / 3600)} ساعة`
  if (diff < 604800) return `قبل ${Math.floor(diff / 86400)} يوم`
  return new Date(iso).toLocaleDateString('ar-SA')
}

function formatDateTime(iso: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return d.toLocaleString('ar-SA', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
}

const KIND_META: Record<ItemKind, { label: string; icon: string; badge: string }> = {
  quiz_grade:  { label: 'تصحيح اختبار',   icon: '📝', badge: 'bg-error-soft text-error ring-1 ring-error/25' },
  quiz_retake: { label: 'إعادة اختبار',   icon: '🔄', badge: 'bg-warning-soft text-ink ring-1 ring-warning/40' },
  asg_grade:   { label: 'تسليم تكليف',    icon: '📎', badge: 'bg-primary-soft text-primary ring-1 ring-primary/25' },
  asg_retake:  { label: 'إعادة تكليف',    icon: '🔁', badge: 'bg-warning-soft text-ink ring-1 ring-warning/40' },
  message:     { label: 'رسالة جديدة',    icon: '💬', badge: 'bg-secondary-soft text-secondary ring-1 ring-secondary/25' },
}

type AnyRec = Record<string, unknown>

export default function HomeTab({ isActive = true, onNavigate }: Props) {
  const [stats, setStats] = useState<Stats>({
    students: 0, weeks: 0, lessons: 0, materials: 0, questions: 0, attempts: 0,
  })
  const [inbox, setInbox] = useState<InboxItem[]>([])
  const [archived, setArchived] = useState<ArchivedItem[]>([])
  const [filter, setFilter] = useState<FilterKind>('all')
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const go = (tab: string, payload?: NavPayload) => {
    if (onNavigate) onNavigate(tab, payload)
  }

  const load = useCallback(async (silent = false) => {
    if (!supabase) return
    if (!silent) setLoading(true)
    else setRefreshing(true)
    setError(null)

    try {
      const { data: userRes } = await supabase.auth.getUser()
      const meId = userRes?.user?.id ?? ''

      const [
        stRes, wkRes, lsRes, msRes, qRes, atRes,
        subAttemptsRes, quizRetakesRes, asgSubsRes, asgRetakesRes, unreadMsgsRes,
        recentGradedRes,
      ] = await Promise.all([
        supabase.from('profiles').select('id, full_name, student_no, is_test, role, active'),
        supabase.from('weeks').select('id, number'),
        supabase.from('lessons').select('id'),
        supabase.from('materials').select('id'),
        supabase.from('questions').select('id'),
        supabase.from('attempts').select('id'),

        supabase.from('attempts').select('id, student_id, activity_id, status, submitted_at').eq('status', 'submitted').order('submitted_at', { ascending: false }).limit(50),
        supabase.from('retake_requests').select('id, student_id, activity_id, reason, created_at, status').eq('status', 'pending').order('created_at', { ascending: false }).limit(50),
        supabase.from('assignment_submissions').select('*').eq('status', 'submitted').order('submitted_at', { ascending: false }).limit(50),
        supabase.from('assignment_retake_requests').select('*').eq('status', 'pending').order('created_at', { ascending: false }).limit(50),
        supabase.from('messages').select('*').is('read_at', null).order('created_at', { ascending: false }).limit(50),
        supabase.from('attempts').select('id, student_id, activity_id, submitted_at, status').eq('status', 'graded').order('submitted_at', { ascending: false }).limit(6),
      ])

      const allProfiles = ((stRes.data ?? []) as AnyRec[])
      const profileMap = new Map<string, { name: string; no: string | null; isTest: boolean }>()
      let activeStudents = 0
      for (const p of allProfiles) {
        profileMap.set(String(p.id), {
          name: String(p.full_name ?? 'طالب'),
          no: (p.student_no as string | null) ?? null,
          isTest: Boolean(p.is_test),
        })
        if (p.role === 'student' && p.active) activeStudents++
      }

      // جلب عناوين الأنشطة والتكاليف المرتبطة فقط
      const actIds = new Set<string>()
      for (const r of ((subAttemptsRes.data ?? []) as AnyRec[])) if (r.activity_id) actIds.add(String(r.activity_id))
      for (const r of ((quizRetakesRes.data ?? []) as AnyRec[])) if (r.activity_id) actIds.add(String(r.activity_id))
      for (const r of ((recentGradedRes.data ?? []) as AnyRec[])) if (r.activity_id) actIds.add(String(r.activity_id))

      const asgIds = new Set<string>()
      for (const r of ((asgSubsRes.data ?? []) as AnyRec[])) if (r.assignment_id) asgIds.add(String(r.assignment_id))
      for (const r of ((asgRetakesRes.data ?? []) as AnyRec[])) if (r.assignment_id) asgIds.add(String(r.assignment_id))

      const [actRes, asgRes] = await Promise.all([
        actIds.size > 0 ? supabase.from('activities').select('id, title, week_id').in('id', Array.from(actIds)) : Promise.resolve({ data: [] }),
        asgIds.size > 0 ? supabase.from('assignments').select('id, title').in('id', Array.from(asgIds)) : Promise.resolve({ data: [] }),
      ])

      const weekNumMap = new Map<string, number>()
      for (const w of ((wkRes.data ?? []) as AnyRec[])) weekNumMap.set(String(w.id), Number(w.number ?? 0))

      const actMap = new Map<string, { title: string; weekNo: number }>()
      for (const a of ((actRes.data ?? []) as AnyRec[])) {
        actMap.set(String(a.id), {
          title: String(a.title ?? 'نشاط'),
          weekNo: weekNumMap.get(String(a.week_id)) ?? 0,
        })
      }

      const asgMap = new Map<string, string>()
      for (const a of ((asgRes.data ?? []) as AnyRec[])) asgMap.set(String(a.id), String(a.title ?? 'تكليف'))

      const items: InboxItem[] = []

      // 1) اختبارات بانتظار التصحيح
      if (!subAttemptsRes.error && subAttemptsRes.data) {
        for (const r of (subAttemptsRes.data as AnyRec[])) {
          const st = profileMap.get(String(r.student_id)) ?? { name: 'طالب', no: null, isTest: false }
          const act = actMap.get(String(r.activity_id))
          items.push({
            id: `qg-${r.id}`,
            kind: 'quiz_grade',
            studentName: st.name,
            studentNo: st.no,
            isTest: st.isTest,
            title: act ? `${act.title}${act.weekNo ? ` — الأسبوع ${act.weekNo}` : ''}` : 'اختبار أسبوعي',
            subtitle: 'محاولة مُسلَّمة بانتظار مراجعتك واعتماد الدرجة',
            createdAt: String(r.submitted_at ?? ''),
            targetTab: 'grades',
            weekNumber: act?.weekNo || undefined,
            attemptId: String(r.id),
          })
        }
      }

      // 2) طلبات إعادة الاختبارات
      if (!quizRetakesRes.error && quizRetakesRes.data) {
        for (const r of (quizRetakesRes.data as AnyRec[])) {
          const st = profileMap.get(String(r.student_id)) ?? { name: 'طالب', no: null, isTest: false }
          const act = actMap.get(String(r.activity_id))
          items.push({
            id: `qr-${r.id}`,
            kind: 'quiz_retake',
            studentName: st.name,
            studentNo: st.no,
            isTest: st.isTest,
            title: act ? `طلب إعادة: ${act.title}` : 'طلب إعادة اختبار',
            subtitle: r.reason ? `السبب: ${String(r.reason)}` : 'بانتظار الموافقة أو الرفض',
            createdAt: String(r.created_at ?? ''),
            targetTab: 'grades',
            weekNumber: act?.weekNo || undefined,
            focusRetakes: true,
          })
        }
      }

      // 3) تسليمات التكاليف بانتظار التصحيح
      if (!asgSubsRes.error && asgSubsRes.data) {
        for (const r of (asgSubsRes.data as AnyRec[])) {
          const st = profileMap.get(String(r.student_id)) ?? { name: 'طالب', no: null, isTest: false }
          const title = asgMap.get(String(r.assignment_id)) ?? 'تكليف'
          items.push({
            id: `ag-${r.id}`,
            kind: 'asg_grade',
            studentName: st.name,
            studentNo: st.no,
            isTest: st.isTest,
            title: `تسليم تكليف: ${title}`,
            subtitle: 'بانتظار مراجعة الملف ورصد الدرجة',
            createdAt: String(r.submitted_at ?? r.created_at ?? ''),
            targetTab: 'assignments',
          })
        }
      }

      // 4) طلبات إعادة التكاليف
      if (!asgRetakesRes.error && asgRetakesRes.data) {
        for (const r of (asgRetakesRes.data as AnyRec[])) {
          const st = profileMap.get(String(r.student_id)) ?? { name: 'طالب', no: null, isTest: false }
          const title = asgMap.get(String(r.assignment_id)) ?? 'تكليف'
          items.push({
            id: `ar-${r.id}`,
            kind: 'asg_retake',
            studentName: st.name,
            studentNo: st.no,
            isTest: st.isTest,
            title: `طلب إعادة تكليف: ${title}`,
            subtitle: r.reason ? `السبب: ${String(r.reason)}` : 'بانتظار الموافقة أو الرفض',
            createdAt: String(r.created_at ?? ''),
            targetTab: 'assignments',
          })
        }
      }

      // 5) رسائل غير مقروءة من الطلاب
      if (!unreadMsgsRes.error && unreadMsgsRes.data) {
        for (const r of (unreadMsgsRes.data as AnyRec[])) {
          const senderId = String(r.sender_id ?? r.student_id ?? '')
          if (meId && senderId === meId) continue
          const st = profileMap.get(senderId) ?? { name: 'طالب', no: null, isTest: false }
          const body = String(r.body ?? r.content ?? r.text ?? '').trim()
          items.push({
            id: `msg-${r.id}`,
            kind: 'message',
            studentName: st.name,
            studentNo: st.no,
            isTest: st.isTest,
            title: 'رسالة جديدة في التواصل',
            subtitle: body ? (body.length > 90 ? body.slice(0, 90) + '…' : body) : 'مرفق أو رسالة جديدة بانتظار القراءة',
            createdAt: String(r.created_at ?? ''),
            targetTab: 'comm',
          })
        }
      }

      // ترتيب زمني تنازلي: الأحدث في المقدمة
      items.sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())

      // أرشيف آخر ما أُنجز
      const arch: ArchivedItem[] = []
      if (!recentGradedRes.error && recentGradedRes.data) {
        for (const r of (recentGradedRes.data as AnyRec[])) {
          const st = profileMap.get(String(r.student_id)) ?? { name: 'طالب', no: null, isTest: false }
          const act = actMap.get(String(r.activity_id))
          arch.push({
            id: `arch-${r.id}`,
            kind: 'quiz',
            studentName: st.name,
            title: act ? act.title : 'اختبار أسبوعي',
            completedAt: String(r.submitted_at ?? ''),
            targetTab: 'grades',
          })
        }
      }

      setStats({
        students: activeStudents,
        weeks: ((wkRes.data ?? []) as unknown[]).length,
        lessons: ((lsRes.data ?? []) as unknown[]).length,
        materials: ((msRes.data ?? []) as unknown[]).length,
        questions: ((qRes.data ?? []) as unknown[]).length,
        attempts: ((atRes.data ?? []) as unknown[]).length,
      })
      setInbox(items)
      setArchived(arch)
    } catch {
      setError('تعذّر تحميل بيانات لوحة المتابعة.')
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => { void load() }, [load])

  useEffect(() => {
    if (isActive) void load(true)
  }, [isActive, load])

  const counts = useMemo(() => ({
    all: inbox.length,
    quizGrade: inbox.filter((i) => i.kind === 'quiz_grade').length,
    quizRetake: inbox.filter((i) => i.kind === 'quiz_retake').length,
    asgGrade: inbox.filter((i) => i.kind === 'asg_grade').length,
    asgRetake: inbox.filter((i) => i.kind === 'asg_retake').length,
    message: inbox.filter((i) => i.kind === 'message').length,
  }), [inbox])

  const filteredInbox = useMemo(() => {
    if (filter === 'all') return inbox
    if (filter === 'quiz') return inbox.filter((i) => i.kind === 'quiz_grade')
    if (filter === 'retake') return inbox.filter((i) => i.kind === 'quiz_retake' || i.kind === 'asg_retake')
    if (filter === 'asg') return inbox.filter((i) => i.kind === 'asg_grade')
    return inbox.filter((i) => i.kind === 'message')
  }, [inbox, filter])

  const actionCards = [
    { n: counts.quizGrade, label: 'اختبارات للتصحيح', icon: '📝', tab: 'grades', alert: counts.quizGrade > 0 },
    { n: counts.quizRetake, label: 'طلبات إعادة اختبار', icon: '🔄', tab: 'grades', alert: counts.quizRetake > 0 },
    { n: counts.asgGrade, label: 'تكاليف للتصحيح', icon: '📎', tab: 'assignments', alert: counts.asgGrade > 0 },
    { n: counts.asgRetake, label: 'طلبات إعادة تكليف', icon: '🔁', tab: 'assignments', alert: counts.asgRetake > 0 },
    { n: counts.message, label: 'رسائل غير مقروءة', icon: '💬', tab: 'comm', alert: counts.message > 0 },
  ]

  const courseCards = [
    { n: stats.students, label: 'طلاب مسجلون' },
    { n: stats.weeks, label: 'أسابيع' },
    { n: stats.lessons, label: 'دروس' },
    { n: stats.materials, label: 'مواد' },
    { n: stats.questions, label: 'أسئلة' },
    { n: stats.attempts, label: 'إجمالي المحاولات' },
  ]

  if (loading) return <section className={card}><p className="text-ink-muted text-lg">جارٍ تحميل مركز المتابعة...</p></section>

  return (
    <div className="space-y-5">
      {/* ترويسة مركز القيادة */}
      <section className="rounded-2xl bg-gradient-to-l from-primary to-primary-hover p-6 text-white shadow-md">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-3xl font-bold">الرئيسة — مركز المتابعة</h2>
            <p className="mt-1 text-sm text-white/85">
              كل طلبات الطلاب وتسليماتهم الجديدة تظهر هنا فورًا مرتّبة من الأحدث إلى الأقدم، وتُؤرشف تلقائيًا بعد معالجتها.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className={`rounded-xl px-4 py-2 text-sm font-bold shadow-sm ${counts.all > 0 ? 'bg-error text-white' : 'bg-white/20 text-white'}`}>
              {counts.all > 0 ? `🔔 ${counts.all} بانتظار إجراءك` : '✅ لا توجد مهام معلّقة'}
            </span>
            <button
              className="rounded-xl bg-white/15 px-4 py-2 text-sm font-semibold text-white hover:bg-white/25 transition disabled:opacity-60"
              onClick={() => void load(true)}
              disabled={refreshing}
            >
              {refreshing ? 'جارٍ التحديث...' : '↻ تحديث'}
            </button>
          </div>
        </div>
      </section>

      {error && <p className="rounded-xl bg-error-soft p-3 text-sm font-semibold text-error">{error}</p>}

      {/* بطاقات المهام المعلّقة التفاعلية */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5">
        {actionCards.map((c) => (
          <button
            key={c.label}
            type="button"
            onClick={() => go(c.tab)}
            className={`text-start rounded-2xl border p-4 shadow-sm transition hover:-translate-y-0.5 hover:shadow-md ${
              c.alert
                ? 'border-error/40 bg-error-soft/30 ring-1 ring-error/20'
                : 'border-light-blue bg-white'
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xl">{c.icon}</span>
              <span className={`text-3xl font-extrabold ${c.alert ? 'text-error' : 'text-secondary'}`}>{c.n}</span>
            </div>
            <div className="mt-2 text-xs font-bold text-ink">{c.label}</div>
            <div className="mt-0.5 text-[11px] text-ink-muted">اضغط للانتقال ←</div>
          </button>
        ))}
      </div>

      {/* صندوق الوارد الموحّد */}
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-light-blue pb-4">
          <div>
            <h3 className="text-xl font-bold text-primary">📥 صندوق الطلبات والتسليمات الواردة ({filteredInbox.length})</h3>
            <p className="text-xs text-ink-muted mt-0.5">مرتّبة زمنيًا حسب وقت الإرسال — اضغط على أي طلب للانتقال إليه مباشرة.</p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {([
              ['all', `الكل (${counts.all})`],
              ['quiz', `اختبارات (${counts.quizGrade})`],
              ['retake', `طلبات إعادة (${counts.quizRetake + counts.asgRetake})`],
              ['asg', `تكاليف (${counts.asgGrade})`],
              ['message', `رسائل (${counts.message})`],
            ] as [FilterKind, string][]).map(([k, lbl]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition ${
                  filter === k ? 'bg-primary text-white shadow-sm' : 'bg-bg text-ink-muted hover:bg-primary-soft hover:text-primary'
                }`}
              >
                {lbl}
              </button>
            ))}
          </div>
        </div>

        {filteredInbox.length === 0 ? (
          <div className="mt-4 rounded-xl bg-secondary-soft p-6 text-center text-base font-semibold text-secondary ring-1 ring-secondary/20">
            ✅ ممتاز! لا توجد طلبات معلّقة في هذا القسم حاليًا.
          </div>
        ) : (
          <div className="mt-4 divide-y divide-light-blue/60">
            {filteredInbox.map((item) => {
              const meta = KIND_META[item.kind]
              return (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 py-3.5 px-2 rounded-xl hover:bg-bg/70 transition"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-0.5 text-xs font-bold ${meta.badge}`}>
                        <span>{meta.icon}</span>
                        <span>{meta.label}</span>
                      </span>
                      <span className="font-bold text-ink">{item.studentName}</span>
                      {item.isTest && (
                        <span className="rounded-md bg-warning-soft px-1.5 py-0.5 text-[11px] font-semibold text-ink ring-1 ring-warning">
                          🧪 تجريبي
                        </span>
                      )}
                      <span className="text-xs text-ink-muted">• {timeAgo(item.createdAt)}</span>
                      {item.createdAt && (
                        <span className="text-[11px] text-ink-muted/80" dir="ltr">({formatDateTime(item.createdAt)})</span>
                      )}
                    </div>
                    <div className="text-sm font-semibold text-primary">{item.title}</div>
                    <div className="text-xs text-ink-muted line-clamp-1">{item.subtitle}</div>
                  </div>
                  <button type="button" className={btnPrimary} onClick={() => go(item.targetTab, { weekNumber: item.weekNumber, attemptId: item.attemptId, focusRetakes: item.focusRetakes })}>
                    معالجة الآن ←
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* إحصاءات المقرر العامة */}
      <section className={card}>
        <h3 className="text-base font-bold text-primary mb-3">📊 نظرة عامة على المقرر</h3>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-6">
          {courseCards.map((s) => (
            <div key={s.label} className="rounded-xl border border-light-blue/70 bg-bg/40 p-3 text-center">
              <div className="text-2xl font-bold text-primary">{s.n}</div>
              <div className="mt-0.5 text-xs text-ink-muted">{s.label}</div>
            </div>
          ))}
        </div>
      </section>

      {/* أرشيف سريع لآخر ما أُنجز */}
      {archived.length > 0 && (
        <details className={card}>
          <summary className="cursor-pointer text-sm font-bold text-ink-muted hover:text-primary">
            🗂️ أرشيف آخر المحاولات المُنجزة والمُصحَّحة ({archived.length})
          </summary>
          <div className="mt-3 divide-y divide-light-blue/50 text-sm">
            {archived.map((a) => (
              <div key={a.id} className="flex items-center justify-between py-2">
                <div>
                  <span className="font-semibold text-ink">{a.studentName}</span>
                  <span className="mx-2 text-ink-muted">—</span>
                  <span className="text-ink-muted">{a.title}</span>
                </div>
                <div className="flex items-center gap-3">
                  <span className="text-xs text-ink-muted">{timeAgo(a.completedAt)}</span>
                  <button type="button" className={btnOutline} onClick={() => go(a.targetTab)}>عرض</button>
                </div>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  )
}