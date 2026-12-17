import { supabase } from './supabase'
import { loadSection, saveSection } from './userCache'
import { isNetworkError, isOnlineNow, reportNetworkError, reportNetworkSuccess } from './useOnline'

export const OUTBOX_CHANGED_EVENT = 'fiqh-outbox-changed'

export type OutboxStatus = 'pending' | 'failed'

export interface OutboxMessageItem {
  id: string
  type: 'new_message' | 'reply'
  senderId: string
  recipientId: string | null
  parentId: string | null
  subject: string | null
  body: string
  createdAt: string
  status: OutboxStatus
  error?: string
}

export interface OutboxCommentItem {
  id: string
  type: 'comment'
  postId: string
  authorId: string
  text: string
  createdAt: string
  status: OutboxStatus
  error?: string
}

export interface OutboxAnswerPayload {
  question_id: string
  option_id?: string
  text_answer?: string
}

export interface OutboxPracticeAttemptItem {
  id: string
  type: 'practice_attempt'
  examId: string
  examTitle: string
  answers: OutboxAnswerPayload[]
  violationCount: number
  elapsedSeconds: number
  createdAt: string
  status: OutboxStatus
  error?: string
}

export interface OutboxSelfTestAttemptItem {
  id: string
  type: 'selftest_attempt'
  activityId: string
  activityTitle: string
  answers: OutboxAnswerPayload[]
  createdAt: string
  status: OutboxStatus
  error?: string
}

export type OutboxItem =
  | OutboxMessageItem
  | OutboxCommentItem
  | OutboxPracticeAttemptItem
  | OutboxSelfTestAttemptItem

// قفل تسلسلي (mutex) حول كل عمليات القراءة والكتابة والتفريغ
let lockChain: Promise<unknown> = Promise.resolve()
function withLock<T>(fn: () => Promise<T>): Promise<T> {
  const next = lockChain.then(fn, fn)
  lockChain = next.then(() => undefined, () => undefined)
  return next
}

function notifyChanged(): void {
  window.dispatchEvent(new Event(OUTBOX_CHANGED_EVENT))
}

/**
 * يُعدّ خطأ 23505 نجاحًا فقط إذا كان التعارض على المفتاح الأساسي (pkey أو الحقل id).
 * أي قيد فريد آخر يُعدّ خطأ دائمًا.
 */
export function isPrimaryKeyDuplicate(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false
  const e = err as { code?: string; message?: string; details?: string; hint?: string }
  if (e.code !== '23505') return false
  const text = `${e.message ?? ''} ${e.details ?? ''} ${e.hint ?? ''}`.toLowerCase()
  return text.includes('pkey') || /\(\s*"?id"?\s*\)\s*=/.test(text)
}

const PERMANENT_PATTERNS = [
  'exam not found',
  'not_allowed',
  'already_submitted',
  'already_graded_use_retake_request',
  'row-level security',
  'permission denied',
  'forbidden',
  'not authenticated',
  'blocked',
  'محظور',
  'ممنوع',
  'مغلق',
  'أُغلق',
  'not open',
  'not_open',
  'closed',
  'allow_replies',
  'cannot_edit_read_message',
  'لم يعد الاختبار منشورًا',
  'غير مصرح لك',
  'تم تسليم هذا الاختبار مسبقًا',
  'قام الأستاذ بتصحيح اختبارك',
]

/**
 * القائمة البيضاء للأخطاء الدائمة فقط (تُستعمل لكل أنواع الطابور: الرسائل، التعليقات، التسليمات).
 * أي خطأ بلا رمز Postgres/PostgREST ولا يطابق القائمة البيضاء يُعدّ خطأ شبكة/مؤقتًا.
 */
export function isPermanentServerError(err: unknown): boolean {
  if (!err) return false
  if (isNetworkError(err)) return false
  const e = err as { code?: string; message?: string; details?: string }
  if (typeof e.code === 'string' && (/^[0-9A-Z]{5}$/.test(e.code) || /^PGRST\d+$/i.test(e.code))) {
    return true
  }
  const msg = `${e.message ?? ''} ${e.details ?? ''} ${typeof err === 'string' ? err : ''}`.toLowerCase()
  return PERMANENT_PATTERNS.some((p) => msg.includes(p))
}

export function arabicPermanentError(raw: string): string {
  const m = raw.toLowerCase()
  if (m.includes('exam not found')) return 'لم يعد الاختبار منشورًا أو أُغلق.'
  if (m.includes('not_allowed')) return 'غير مصرح لك بهذا الاختبار.'
  if (m.includes('already_submitted')) return 'تم تسليم هذا الاختبار مسبقًا.'
  if (m.includes('already_graded_use_retake_request')) return 'قام الأستاذ بتصحيح اختبارك بالفعل؛ يمكنك طلب إعادة عند الاتصال.'
  if (m.includes('closed') || m.includes('not open') || m.includes('not_open')) return 'أُغلق النشاط قبل وصول إجاباتك.'
  return raw || 'تعذّر الإرسال'
}

export function canStartPracticeExam(examMode: string | undefined, online: boolean): boolean {
  if (examMode === 'makeup' && !online) return false
  return true
}

export function sanitizeQuestionsForCache<T extends Record<string, unknown>>(questions: T[]): T[] {
  return questions.map((q) => {
    const copy = { ...q }
    delete copy.correct_option_id
    delete copy.correct_tf
    delete copy.model_answer
    return copy
  })
}

/** ترحيل تلقائي: إعادة العناصر التي عُلّمت «فشل» سابقًا بسبب خطأ شبكة إلى «معلّق» دون مسح الإجابات */
const migratedUsers = new Set<string>()
async function readUnsafe(userId: string): Promise<OutboxItem[]> {
  const entry = await loadSection<OutboxItem[]>('outbox', userId)
  const items = Array.isArray(entry?.data) ? entry.data : []
  if (!migratedUsers.has(userId) && items.length > 0) {
    migratedUsers.add(userId)
    let changed = false
    const fixed = items.map((item) => {
      if (item.status === 'failed' && !isPermanentServerError({ message: item.error ?? '' })) {
        changed = true
        return { ...item, status: 'pending' as const, error: undefined }
      }
      return item
    })
    if (changed) {
      await saveSection<OutboxItem[]>('outbox', userId, fixed)
      return fixed
    }
  }
  return items
}

export function resetMigrationFlagForTests(): void {
  migratedUsers.clear()
}

async function writeUnsafe(userId: string, items: OutboxItem[]): Promise<void> {
  await saveSection<OutboxItem[]>('outbox', userId, items)
  notifyChanged()
}

export async function getOutbox(userId: string): Promise<OutboxItem[]> {
  return withLock(() => readUnsafe(userId))
}

export async function getPendingOutboxCount(userId: string): Promise<number> {
  const items = await getOutbox(userId)
  return items.length
}

export async function enqueueOutbox(userId: string, item: OutboxItem): Promise<void> {
  await withLock(async () => {
    const items = await readUnsafe(userId)
    if (items.some((x) => x.id === item.id)) return
    await writeUnsafe(userId, [...items, item])
  })
}

export async function removeOutboxItem(userId: string, id: string): Promise<void> {
  await withLock(async () => {
    const items = await readUnsafe(userId)
    await writeUnsafe(userId, items.filter((x) => x.id !== id))
  })
}

export async function retryOutboxItem(userId: string, id: string): Promise<void> {
  await withLock(async () => {
    const items = await readUnsafe(userId)
    const next = items.map((x) => (x.id === id ? { ...x, status: 'pending' as const, error: undefined } : x))
    await writeUnsafe(userId, next)
  })
  await flushOutbox(userId)
}

async function sendItem(item: OutboxItem): Promise<{ error: unknown | null }> {
  if (!supabase) return { error: new Error('Supabase غير مهيّأ') }
  if (item.type === 'comment') {
    const { error } = await supabase.from('post_comments').insert({
      id: item.id,
      post_id: item.postId,
      author_id: item.authorId,
      text: item.text,
    })
    return { error }
  }
  if (item.type === 'practice_attempt') {
    const { error } = await supabase.rpc('submit_practice_attempt', {
      p_exam_id: item.examId,
      p_answers: item.answers,
      p_violation_count: item.violationCount,
      p_elapsed_seconds: item.elapsedSeconds,
      p_client_attempt_id: item.id,
    })
    return { error }
  }
  if (item.type === 'selftest_attempt') {
    const { error } = await supabase.rpc('submit_attempt', {
      p_activity_id: item.activityId,
      p_answers: item.answers,
      p_submit: true,
    })
    return { error }
  }
  const { error } = await supabase.from('messages').insert({
    id: item.id,
    sender_id: item.senderId,
    recipient_id: item.recipientId,
    parent_id: item.parentId,
    subject: item.subject,
    body: item.body,
    attachment_path: null,
  })
  return { error }
}

/** تفريغ تسلسلي للطابور عند توفر الاتصال وجلسة صالحة */
export async function flushOutbox(userId: string): Promise<number> {
  if (!supabase || !userId || !isOnlineNow()) return 0

  return withLock(async () => {
    if (!supabase || !isOnlineNow()) return 0
    const items = await readUnsafe(userId)
    if (!items.some((x) => x.status === 'pending')) return 0

    const { data: auth } = await supabase.auth.getSession()
    if (!auth.session || auth.session.user.id !== userId) return 0

    let sentCount = 0
    const remaining: OutboxItem[] = []
    let stoppedByNetwork = false

    for (let i = 0; i < items.length; i++) {
      const item = items[i]
      if (stoppedByNetwork || item.status !== 'pending') {
        remaining.push(item)
        continue
      }
      if (!isOnlineNow()) {
        stoppedByNetwork = true
        remaining.push(item)
        continue
      }

      try {
        const { error } = await sendItem(item)
        if (!error || isPrimaryKeyDuplicate(error)) {
          reportNetworkSuccess()
          sentCount++
        } else if (isPermanentServerError(error)) {
          const msg = arabicPermanentError((error as { message?: string }).message ?? 'تعذّر الإرسال')
          remaining.push({ ...item, status: 'failed', error: msg })
        } else {
          // أي خطأ غير مصنّف كدائم يُعدّ مؤقتًا: نوقف التفريغ ونبقي العنصر معلّقًا
          reportNetworkError()
          stoppedByNetwork = true
          remaining.push(item)
        }
      } catch (err) {
        if (isPermanentServerError(err)) {
          const msg = arabicPermanentError(err instanceof Error ? err.message : 'تعذّر الإرسال')
          remaining.push({ ...item, status: 'failed', error: msg })
        } else {
          reportNetworkError()
          stoppedByNetwork = true
          remaining.push(item)
        }
      }
    }

    await writeUnsafe(userId, remaining)
    return sentCount
  })
}

// جدولة التفريغ عند عودة الاتصال/الاستئناف: انتظار 3 ثوانٍ ثم إعادة بمهلة متزايدة (3، 6، 12 ث) بحد أقصى 5 محاولات
const RETRY_DELAYS_MS = [3000, 6000, 12000, 12000, 12000]
let scheduledTimer: ReturnType<typeof setTimeout> | null = null

export function scheduleFlushOutbox(userId: string): void {
  if (!userId) return
  if (scheduledTimer) {
    clearTimeout(scheduledTimer)
    scheduledTimer = null
  }
  const runAttempt = (attemptIdx: number) => {
    if (attemptIdx >= RETRY_DELAYS_MS.length) return
    scheduledTimer = setTimeout(async () => {
      scheduledTimer = null
      if (typeof navigator !== 'undefined' && !navigator.onLine) return
      reportNetworkSuccess()
      await flushOutbox(userId)
      const rem = await getOutbox(userId)
      const hasPending = rem.some((x) => x.status === 'pending')
      if (hasPending && attemptIdx + 1 < RETRY_DELAYS_MS.length) {
        runAttempt(attemptIdx + 1)
      }
    }, RETRY_DELAYS_MS[attemptIdx])
  }
  runAttempt(0)
}