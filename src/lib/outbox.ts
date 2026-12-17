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

export type OutboxItem = OutboxMessageItem | OutboxCommentItem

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

async function readUnsafe(userId: string): Promise<OutboxItem[]> {
  const entry = await loadSection<OutboxItem[]>('outbox', userId)
  return Array.isArray(entry?.data) ? entry.data : []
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
        } else if (isNetworkError(error) || !navigator.onLine) {
          reportNetworkError()
          stoppedByNetwork = true
          remaining.push(item)
        } else {
          const msg = (error as { message?: string }).message ?? 'تعذّر الإرسال'
          remaining.push({ ...item, status: 'failed', error: msg })
        }
      } catch (err) {
        if (isNetworkError(err) || !navigator.onLine) {
          reportNetworkError()
          stoppedByNetwork = true
          remaining.push(item)
        } else {
          const msg = err instanceof Error ? err.message : 'تعذّر الإرسال'
          remaining.push({ ...item, status: 'failed', error: msg })
        }
      }
    }

    await writeUnsafe(userId, remaining)
    return sentCount
  })
}