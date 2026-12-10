import { useState, type FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../app/auth-context'

const input = 'mt-1 w-full rounded-xl border border-light-blue p-3 text-ink'

export default function ChangeOwnPassword() {
  const { session } = useAuth()
  const [open, setOpen] = useState(false)
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [confirm, setConfirm] = useState('')
  const [show, setShow] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState(false)

  function close() {
    setOpen(false)
    setCurrent('')
    setNext('')
    setConfirm('')
    setShow(false)
    setError(null)
    setDone(false)
  }

  async function submit(e: FormEvent) {
    e.preventDefault()
    const email = session?.user.email
    if (!supabase || !email || busy) return
    setError(null)
    if (!current) return setError('أدخل كلمة المرور الحالية.')
    if (next.length < 8 || next.length > 72 || !/[A-Za-z]/.test(next) || !/[0-9]/.test(next)) {
      return setError('الجديدة من 8 إلى 72 خانة، وفيها حرف إنجليزي ورقم على الأقل.')
    }
    if (next === current) return setError('الجديدة يجب أن تختلف عن الحالية.')
    if (next !== confirm) return setError('التأكيد غير مطابق.')

    setBusy(true)
    const check = await supabase.auth.signInWithPassword({ email, password: current })
    if (check.error) {
      setBusy(false)
      return setError(check.error.code === 'invalid_credentials' ? 'كلمة المرور الحالية غير صحيحة.' : `تعذّر التحقق: ${check.error.message}`)
    }
    const update = await supabase.auth.updateUser({ password: next })
    setBusy(false)
    if (update.error) return setError(`تعذّر التغيير: ${update.error.message}`)
    setCurrent('')
    setNext('')
    setConfirm('')
    setDone(true)
  }

  const field = (label: string, value: string, set: (v: string) => void, auto: string) => (
    <label className="block text-sm font-semibold text-ink">
      {label}
      <input dir="ltr" type={show ? 'text' : 'password'} className={input} value={value} autoComplete={auto} onChange={(e) => set(e.target.value)} disabled={busy} />
    </label>
  )

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="rounded-xl border border-primary bg-white px-4 py-2 text-sm font-semibold text-primary transition hover:bg-primary-soft">
        🔒 تغيير كلمة المرور
      </button>
      {open && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
          <div role="dialog" aria-modal="true" aria-label="تغيير كلمة المرور" className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-6 text-start shadow-2xl">
            <h3 className="text-xl font-bold text-primary">تغيير كلمة المرور</h3>
            {done ? (
              <>
                <p role="status" className="mt-4 font-semibold text-secondary">✅ تم تغيير كلمة المرور.</p>
                <button type="button" onClick={close} className="mt-5 rounded-xl bg-primary px-5 py-2.5 font-semibold text-white">إغلاق</button>
              </>
            ) : (
              <form onSubmit={(e) => void submit(e)} noValidate className="mt-4 space-y-4">
                {field('كلمة المرور الحالية', current, setCurrent, 'current-password')}
                {field('كلمة المرور الجديدة', next, setNext, 'new-password')}
                {field('تأكيد الجديدة', confirm, setConfirm, 'new-password')}
                <label className="flex items-center gap-2 text-sm text-ink">
                  <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
                  إظهار الكلمات
                </label>
                {error && <p role="alert" className="text-sm font-semibold text-error">{error}</p>}
                <div className="flex gap-2">
                  <button type="submit" disabled={busy} className="rounded-xl bg-primary px-5 py-2.5 font-semibold text-white disabled:opacity-60">
                    {busy ? 'جارٍ الحفظ...' : 'حفظ'}
                  </button>
                  <button type="button" onClick={close} disabled={busy} className="rounded-xl bg-ink/10 px-5 py-2.5 font-semibold text-ink-muted disabled:opacity-60">إلغاء</button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </>
  )
}