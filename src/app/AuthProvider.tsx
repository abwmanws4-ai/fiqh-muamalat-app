import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { isAuthRetryableFetchError, type Session } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { forgetProfile, readProfile, rememberProfile, removeStoredSession } from '../lib/offlineAuth'
import { getPendingOutboxCount, scheduleFlushOutbox } from '../lib/outbox'
import { arabicAuthError } from '../lib/authErrors'
import type { Profile } from '../types'
import { AuthContext } from './auth-context'

/**
 * اسم Edge Function الخاصة بتغيير كلمة المرور كما يظهر في لوحة Supabase.
 * (لوحة Supabase تسمّي الدوال أسماء عشوائية، فنحفظ الاسم في مكان واحد.)
 */

const STUDENT_NO_PATTERN = /^[A-Z]{2}[0-9]{4,8}$/

/** يحوّل ما يكتبه المستخدم إلى بريد الدخول: بريد الأستاذ كما هو، أو بريد الطالب المشتق من رقمه التعريفي. */
function toLoginEmail(identifier: string): string | null {
  const value = identifier.trim()
  if (value.includes('@')) return value
  const studentNo = value.toUpperCase()
  if (!STUDENT_NO_PATTERN.test(studentNo)) return null
  return `${studentNo.toLowerCase()}@students.invalid`
}


export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [sessionLoading, setSessionLoading] = useState(Boolean(supabase))
  const [profile, setProfile] = useState<Profile | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)
  // نسخة محلية من ملف آخر مستخدم سجّل دخوله، تسمح بالدخول دون إنترنت
  const [cachedProfile, setCachedProfile] = useState<Profile | null>(readProfile)

  const forget = useCallback(() => {
    forgetProfile()
    setCachedProfile(null)
    setProfile(null)
  }, [])

  useEffect(() => {
    const retry = () => setReloadTick((n) => n + 1)
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [])

  // 1) متابعة الجلسة
  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({ data, error }) => {
      // لا جلسة والسبب ليس انقطاع الشبكة: المستخدم خارج فعلًا
      if (!data.session && !(error && isAuthRetryableFetchError(error))) forget()
      setSession(data.session)
      setSessionLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'SIGNED_OUT') forget()
      setSession(next)
    })
    return () => data.subscription.unsubscribe()
  }, [forget])

  // 2) تحميل الملف والدور من القاعدة. القراءة محكومة بسياسات RLS.
  const userId = session?.user.id ?? null
  useEffect(() => {
    if (!supabase) return
    if (!userId) return
    let cancelled = false
    supabase
      .from('profiles')
      .select('id, full_name, student_no, role, active, must_change_password, created_at')
      .eq('id', userId)
      .maybeSingle()
      .then(async ({ data, error }) => {
        if (cancelled) return
        // خطأ اتصال مع وجود نسخة محلية: نبقى داخل التطبيق ولا نسجّل الخروج
        if (error && readProfile()?.id === userId) return
        let problem: string | null = null
        if (error) problem = 'تعذّر تحميل بيانات الحساب. حاول مرة أخرى.'
        else if (!data) problem = 'هذا الحساب غير مسجَّل في المنصة. تواصل مع الأستاذ.'
        else if (!data.active) problem = 'هذا الحساب غير مفعّل. تواصل مع الأستاذ.'

        if (problem) {
          setNotice(problem)
          await supabase!.auth.signOut({ scope: 'local' })
          return
        }
        setNotice(null)
        setProfile(data as Profile)
        rememberProfile(data as Profile)
        setCachedProfile(data as Profile)
      })
    return () => {
      cancelled = true
    }
  }, [userId, reloadTick])

  const signIn = useCallback(async (identifier: string, password: string) => {
    if (!supabase) return 'لم يُضبط الاتصال بقاعدة البيانات. راجع ملف .env.local.'
    if (!identifier.trim() || !password) return 'أدخل اسم المستخدم وكلمة المرور.'
    const email = toLoginEmail(identifier)
    if (!email) return 'الرقم التعريفي غير صحيح. مثال: FM0001'
    setNotice(null)
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    return error ? arabicAuthError(error) : null
  }, [])

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string) => {
      if (!supabase) return 'لم يُضبط الاتصال بقاعدة البيانات. راجع ملف .env.local.'
      const studentNo = profile?.student_no
      if (!studentNo) return 'تعذّر تحديد الحساب. سجّل الدخول من جديد.'
      if (!currentPassword || !newPassword) return 'أدخل كلمة المرور الحالية والجديدة.'

      if (newPassword.length < 8 || newPassword.length > 72) {
        return 'كلمة المرور الجديدة يجب أن تكون من 8 إلى 72 محرفًا.'
      }
      if (!/[A-Za-z]/.test(newPassword) || !/[0-9]/.test(newPassword)) {
        return 'كلمة المرور الجديدة يجب أن تحتوي حرفًا ورقمًا على الأقل.'
      }
      if (newPassword === currentPassword) {
        return 'كلمة المرور الجديدة يجب أن تختلف عن الحالية.'
      }

      const verifyEmail = `${studentNo.toLowerCase()}@students.invalid`
      const { error: verifyError } = await supabase.auth.signInWithPassword({
        email: verifyEmail,
        password: currentPassword,
      })
      if (verifyError) {
        return 'كلمة المرور الحالية غير صحيحة.'
      }

      const { error: updateError } = await supabase.auth.updateUser({
        password: newPassword,
      })
      if (updateError) {
        return 'تعذّر تحديث كلمة المرور. حاول مرة أخرى.'
      }

      const { error: flagError } = await supabase.rpc('clear_must_change_password')
      if (flagError) {
        return 'تغيّرت كلمة المرور لكن تعذّر إكمال التفعيل. تواصل مع الأستاذ.'
      }

      // نجح التغيير: ندخل بالكلمة الجديدة للحصول على جلسة سليمة، ثم نعيد تحميل الملف.
      const email = `${studentNo.toLowerCase()}@students.invalid`
      const { error: signInError } = await supabase.auth.signInWithPassword({
        email,
        password: newPassword,
      })
      if (signInError) {
        await supabase.auth.signOut({ scope: 'local' })
        setProfile(null)
        return 'تغيّرت كلمة المرور. سجّل الدخول بالكلمة الجديدة.'
      }
      setReloadTick((n) => n + 1)
      return null
    },
    [profile],
  )

  // الملف يُعدّ صالحًا فقط إن كان لمستخدم الجلسة الحالية.
  // دون جلسة (انتهت صلاحيتها ولا إنترنت) تُستخدم النسخة المحلية
  const currentProfile = userId
    ? [profile, cachedProfile].find((p) => p?.id === userId) ?? null
    : cachedProfile

  // تفريغ طابور الإرسال المؤجل عند فتح التطبيق، وعودة الاتصال، واستئناف التطبيق
  const activeUid = currentProfile?.id ?? null
  useEffect(() => {
    if (!activeUid) return
    const runFlush = () => { scheduleFlushOutbox(activeUid) }
    runFlush()
    const onVis = () => { if (document.visibilityState === 'visible') runFlush() }
    window.addEventListener('online', runFlush)
    window.addEventListener('focus', runFlush)
    document.addEventListener('visibilitychange', onVis)
    return () => {
      window.removeEventListener('online', runFlush)
      window.removeEventListener('focus', runFlush)
      document.removeEventListener('visibilitychange', onVis)
    }
  }, [activeUid])

  const signOut = useCallback(async () => {
    if (!supabase) return
    if (activeUid) {
      const pending = await getPendingOutboxCount(activeUid)
      if (pending > 0) {
        const ok = window.confirm(
          `لديك ${pending} عنصر/عناصر لم تُرسل بعد في طابور الإرسال المؤجل. تسجيل الخروج سيحذفها نهائيًا. هل تريد المتابعة؟`
        )
        if (!ok) return
      }
    }
    if (navigator.onLine) await supabase.auth.signOut()
    // دون إنترنت قد تبقى الجلسة مخزّنة، فنحذفها يدويًا في كل الأحوال
    removeStoredSession()
    setSession(null)
    forget()
  }, [forget, activeUid])
  const loading = currentProfile === null && (sessionLoading || userId !== null)

  return (
    <AuthContext.Provider
      value={{ session, profile: currentProfile, loading, notice, signIn, changePassword, signOut }}
    >
      {children}
    </AuthContext.Provider>
  )
}