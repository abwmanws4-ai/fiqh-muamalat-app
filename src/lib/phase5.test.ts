import { beforeEach, describe, expect, it, vi } from 'vitest'

const store = new Map<string, { key: string; data: unknown; savedAt: number }>()

vi.mock('./offlineDb', () => ({
  saveCache: vi.fn(async (key: string, data: unknown) => {
    const savedAt = Date.now()
    store.set(key, { key, data, savedAt })
    return savedAt
  }),
  loadCache: vi.fn(async (key: string) => store.get(key) ?? null),
  clearCache: vi.fn(async (key: string) => {
    store.delete(key)
  }),
}))

const rpcMock = vi.fn()
const getSessionMock = vi.fn()

vi.mock('./supabase', () => ({
  supabase: {
    auth: { getSession: () => getSessionMock() },
    from: () => ({ insert: vi.fn() }),
    rpc: (fn: string, args: unknown) => rpcMock(fn, args),
  },
}))

import {
  canStartPracticeExam,
  enqueueOutbox,
  flushOutbox,
  getOutbox,
  retryOutboxItem,
  sanitizeQuestionsForCache,
  type OutboxPracticeAttemptItem,
  type OutboxSelfTestAttemptItem,
} from './outbox'
import { clearSections, loadSection, saveSection } from './userCache'
import { reportNetworkSuccess } from './useOnline'

function makePracticeAttempt(id: string): OutboxPracticeAttemptItem {
  return {
    id,
    type: 'practice_attempt',
    examId: 'exam-1',
    examTitle: 'اختبار تجريبي 1',
    answers: [{ question_id: 'q1', option_id: 'opt-1' }],
    violationCount: 0,
    elapsedSeconds: 45,
    createdAt: new Date().toISOString(),
    status: 'pending',
  }
}

function makeSelfTestAttempt(id: string): OutboxSelfTestAttemptItem {
  return {
    id,
    type: 'selftest_attempt',
    activityId: 'act-1',
    activityTitle: 'نشاط الأسبوع 1',
    answers: [{ question_id: 'q1', text_answer: 'true' }],
    createdAt: new Date().toISOString(),
    status: 'pending',
  }
}

describe('Phase 5: offline practice & selftest', () => {
  beforeEach(() => {
    store.clear()
    rpcMock.mockReset()
    getSessionMock.mockReset()
    reportNetworkSuccess()
    vi.stubGlobal('navigator', { onLine: true })
    vi.stubGlobal('window', {
      dispatchEvent: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })
    getSessionMock.mockResolvedValue({ data: { session: { user: { id: 'u1' } } } })
  })

  it('(أ) خلو الكاش من الإجابات الصحيحة', () => {
    const raw = [
      {
        id: 'q1',
        text: 'سؤال 1',
        type: 'mcq',
        options: [{ id: 'o1', text: 'خيار' }],
        correct_option_id: 'o1',
        correct_tf: true,
        model_answer: 'إجابة نموذجية',
      },
    ]
    const clean = sanitizeQuestionsForCache(raw)
    expect(clean[0]).not.toHaveProperty('correct_option_id')
    expect(clean[0]).not.toHaveProperty('correct_tf')
    expect(clean[0]).not.toHaveProperty('model_answer')
    expect(clean[0].id).toBe('q1')
  })

  it('(ب) منع بدء الاختبار التعويضي دون إنترنت والسماح بالتدريبي', () => {
    expect(canStartPracticeExam('makeup', false)).toBe(false)
    expect(canStartPracticeExam('makeup', true)).toBe(true)
    expect(canStartPracticeExam('practice', false)).toBe(true)
  })

  it('(ج) ثبات client_attempt_id عبر الإعادات', async () => {
    const cid = '11111111-1111-4111-8111-111111111111'
    await enqueueOutbox('u1', makePracticeAttempt(cid))

    rpcMock
      .mockResolvedValueOnce({ error: { message: 'TypeError: Failed to fetch' } })
      .mockResolvedValueOnce({ data: 'server-att-1', error: null })

    expect(await flushOutbox('u1')).toBe(0)
    reportNetworkSuccess()
    expect(await flushOutbox('u1')).toBe(1)

    expect(rpcMock).toHaveBeenCalledTimes(2)
    expect(rpcMock.mock.calls[0][1].p_client_attempt_id).toBe(cid)
    expect(rpcMock.mock.calls[1][1].p_client_attempt_id).toBe(cid)
  })

  it('(د) توقف التفريغ عند خطأ الشبكة وتعليم الخطأ الدائم بالعربية دون إعادة تلقائية', async () => {
    await enqueueOutbox('u1', makePracticeAttempt('cid-perm'))
    await enqueueOutbox('u1', makeSelfTestAttempt('cid-st'))

    rpcMock
      .mockResolvedValueOnce({ error: { message: 'exam not found' } })
      .mockResolvedValueOnce({ error: { message: 'already_graded_use_retake_request' } })

    expect(await flushOutbox('u1')).toBe(0)
    const rem = await getOutbox('u1')
    expect(rem).toHaveLength(2)
    expect(rem[0].status).toBe('failed')
    expect(rem[0].error).toContain('منشورًا')
    expect(rem[1].status).toBe('failed')
    expect(rem[1].error).toContain('بتصحيح')

    // إعادة التفريغ التلقائي لا تعيد إرسال الفاشل
    expect(await flushOutbox('u1')).toBe(0)
    expect(rpcMock).toHaveBeenCalledTimes(2)

    // الإعادة اليدوية تحافظ على نفس id
    rpcMock.mockResolvedValueOnce({ data: 'ok', error: null })
    await retryOutboxItem('u1', 'cid-perm')
    expect(rpcMock).toHaveBeenCalledTimes(3)
    expect(rpcMock.mock.calls[2][1].p_client_attempt_id).toBe('cid-perm')
  })

  it('(هـ) عزل بيانات ومسودات المستخدمين ومسحها عند الخروج', async () => {
    await saveSection('practice', 'u1', { exams: ['e1'] })
    await saveSection('selftest', 'u1', { activities: ['a1'] })
    await saveSection('practice_drafts', 'u1', { e1: { q1: { option_id: 'o1' } } })
    await saveSection('practice', 'u2', { exams: ['e2'] })

    clearSections('u1')
    expect(await loadSection('practice', 'u1')).toBeNull()
    expect(await loadSection('selftest', 'u1')).toBeNull()
    expect(await loadSection('practice_drafts', 'u1')).toBeNull()
    expect(await loadSection('practice', 'u2')).not.toBeNull()
  })

  it('(و) تصنيف نصوص أندرويد الحرفية: أخطاء DNS/الشبكة وبلا رمز = مؤقت، والقائمة البيضاء = دائم لكل الأنواع الثلاثة', async () => {
    const { isPermanentServerError, resetMigrationFlagForTests } = await import('./outbox')
    const dnsErr = new Error('Error: Unable to resolve host "xyz.supabase.co": No address associated with hostname')
    expect(isPermanentServerError(dnsErr)).toBe(false)
    expect(isPermanentServerError({ message: 'Failed to fetch' })).toBe(false)
    expect(isPermanentServerError({ message: 'Network request failed' })).toBe(false)
    expect(isPermanentServerError({ message: 'Some unknown transport glitch' })).toBe(false)

    expect(isPermanentServerError({ message: 'exam not found' })).toBe(true)
    expect(isPermanentServerError({ message: 'already_submitted' })).toBe(true)
    expect(isPermanentServerError({ code: '42501', message: 'new row violates row-level security policy' })).toBe(true)

    // DNS على تسليم اختبر نفسك يُبقيه معلّقًا ولا يعلّمه فشلًا
    await enqueueOutbox('u1', makeSelfTestAttempt('st-dns'))
    rpcMock.mockResolvedValueOnce({ error: { message: 'Error: Unable to resolve host "xyz.supabase.co": No address associated with hostname' } })
    expect(await flushOutbox('u1')).toBe(0)
    const remDns = await getOutbox('u1')
    expect(remDns[0].status).toBe('pending')

    // ترحيل عنصر فاشل سابقًا بسبب خطأ DNS إلى pending تلقائيًا دون مسح الإجابات
    await saveSection('outbox', 'u1', [
      { ...makeSelfTestAttempt('st-migrated'), status: 'failed', error: 'Error: Unable to resolve host "xyz.supabase.co": No address associated with hostname' },
    ])
    resetMigrationFlagForTests()
    const migrated = await getOutbox('u1')
    expect(migrated[0].status).toBe('pending')
    expect(migrated[0].type === 'selftest_attempt' && migrated[0].answers.length).toBe(1)
  })
})