import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase'

interface StudentRow {
  id: string
  full_name: string
  student_no: string | null
  university_no: string | null
  active: boolean
  is_test?: boolean
}

interface CreatedRow {
  full_name: string
  ok: boolean
  student_no?: string
  password?: string
  error?: string
}

const CREATE_FN = 'smooth-task'

const card = 'rounded-2xl border border-light-blue bg-white p-6'
const btn = 'rounded-xl bg-primary px-4 py-2 text-sm font-semibold text-white transition hover:bg-primary/90 disabled:opacity-60'
const btnOutline = 'rounded-xl border border-primary bg-white px-3 py-1.5 text-sm font-semibold text-primary transition hover:bg-surface disabled:opacity-60'
const btnDanger = 'rounded-xl border border-error bg-white px-3 py-1.5 text-sm font-semibold text-error transition hover:bg-error-soft disabled:opacity-60'
const input = 'mt-1 w-full rounded-xl border border-light-blue p-2 text-ink'

export default function StudentsTab() {
  const [rows, setRows] = useState<StudentRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [showAdd, setShowAdd] = useState(false)
  const [names, setNames] = useState('')
  const [busy, setBusy] = useState(false)
  const [created, setCreated] = useState<CreatedRow[] | null>(null)

  // حالة نافذة كلمة المرور المؤقتة
  const [showBulk, setShowBulk] = useState(false)
  const [bulkSel, setBulkSel] = useState<Record<string, boolean>>({})
  const [bulkRunning, setBulkRunning] = useState(false)
  const [bulkDone, setBulkDone] = useState<{ ok: { name: string; no: string; pass: string }[]; failed: string[] } | null>(null)

  const [tempPassword, setTempPassword] = useState<{ name: string; pass: string } | null>(null)

  // edit state
  const [editingId, setEditingId] = useState<string | null>(null)
  const [editName, setEditName] = useState('')
  const [editUni, setEditUni] = useState('')

  const load = useCallback(async () => {
    if (!supabase) return
    setLoading(true)
    const { data, error: err } = await supabase
      .from('profiles')
      .select('id, full_name, student_no, university_no, active, is_test')
      .eq('role', 'student')
      .order('student_no', { ascending: true })
    if (err) setError('تعذّر تحميل قائمة الطلاب.')
    else {
      setError(null)
      setRows((data ?? []) as StudentRow[])
    }
    setLoading(false)
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  async function addStudents() {
    if (!supabase) return
    const list = names
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean)
      .map((full_name) => ({ full_name }))
    if (list.length === 0 || list.length > 100) {
      setError('اكتب من 1 إلى 100 اسم، اسم في كل سطر.')
      return
    }
    setBusy(true)
    setError(null)
    setSuccess(null)
    const { data, error: err } = await supabase.functions.invoke(CREATE_FN, {
      body: { students: list },
    })
    setBusy(false)
    if (err || !data?.results) {
      setError('تعذّرت إضافة الطلاب. حاول مرة أخرى.')
      return
    }
    setCreated(data.results as CreatedRow[])
    setNames('')
    setShowAdd(false)
    void load()
  }

  async function toggleActive(r: StudentRow) {
    if (!supabase) return
    const { error: err } = await supabase
      .from('profiles')
      .update({ active: !r.active })
      .eq('id', r.id)
    if (err) setError('تعذّر تغيير حالة الطالب.')
    else void load()
  }

  function startEdit(r: StudentRow) {
    setEditingId(r.id)
    setEditName(r.full_name)
    setEditUni(r.university_no ?? '')
    setError(null)
    setSuccess(null)
  }

  function cancelEdit() {
    setEditingId(null)
    setEditName('')
    setEditUni('')
  }

  async function saveEdit(r: StudentRow) {
    if (!supabase) return
    if (!editName.trim()) {
      setError('الاسم مطلوب.')
      return
    }
    setBusy(true); setError(null); setSuccess(null)
    const { error: rpcErr } = await supabase.rpc('update_student', {
      p_student_id: r.id,
      p_full_name: editName.trim(),
      p_university_no: editUni.trim() || null,
    })
    setBusy(false)
    if (rpcErr) { setError('تعذّر التعديل: ' + rpcErr.message); return }
    setSuccess('تم تعديل بيانات الطالب.')
    cancelEdit()
    await load()
  }

  async function deleteStudent(r: StudentRow) {
    if (!supabase) return
    const msg = `حذف الطالب «${r.full_name}» نهائيًا؟\n\nسيُحذف حسابه وملفه وكل محاولاته وإجاباته ودرجاته. لا يمكن التراجع.`
    if (!window.confirm(msg)) return
    setBusy(true); setError(null); setSuccess(null)
    const { data, error: rpcErr } = await supabase.rpc('delete_student', {
      p_student_id: r.id,
    })
    setBusy(false)
    if (rpcErr) { setError('تعذّر الحذف: ' + rpcErr.message); return }
    const count = (data as { deleted_attempts?: number } | null)?.deleted_attempts ?? 0
    setSuccess(`تم حذف الطالب و${count} محاولة مرتبطة به.`)
    await load()
  }

  function openBulk() {
    const sel: Record<string, boolean> = {}
    for (const s of rows) sel[s.id] = s.active
    setBulkSel(sel)
    setBulkDone(null)
    setShowBulk(true)
  }

  function closeBulk() {
    if (bulkRunning) return
    setShowBulk(false)
    setBulkDone(null)
  }

  function downloadBulk(list: { name: string; no: string; pass: string }[]) {
    const esc = (v: string) => '"' + v.replace(/"/g, '""') + '"'
    const lines = ['الاسم,الرقم التعريفي,كلمة المرور المؤقتة', ...list.map((x) => [x.name, x.no, x.pass].map(esc).join(','))]
    const csv = '\uFEFF' + lines.join('\r\n')
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = 'temp-passwords.csv'
    a.click()
    URL.revokeObjectURL(url)
  }

  async function runBulk() {
    if (!supabase || bulkRunning) return
    const chosen = rows.filter((s) => bulkSel[s.id])
    if (chosen.length === 0) return
    if (!window.confirm(`سيتم تصفير كلمات مرور ${chosen.length} طالباً، وستتوقف كلماتهم الحالية عن العمل فوراً. متابعة؟`)) return
    setBulkRunning(true)
    const ok: { name: string; no: string; pass: string }[] = []
    const failed: string[] = []
    for (const s of chosen) {
      const { data, error: fnErr } = await supabase.functions.invoke('reset-student-password', {
        body: { student_id: s.id },
      })
      if (fnErr || !data?.success) failed.push(s.full_name)
      else ok.push({ name: s.full_name, no: String(s.student_no ?? ''), pass: String(data.password) })
    }
    setBulkRunning(false)
    setBulkDone({ ok, failed })
    if (ok.length > 0) downloadBulk(ok)
  }

  async function resetPassword(r: StudentRow) {
    if (!supabase) return
    if (!window.confirm(`تصفير كلمة مرور الطالب «${r.full_name}»؟\n\nسيتمكن من الدخول بكلمة مرور مؤقتة، وسيُجبر على تغييرها فوراً. بياناته ودرجاته لن تتأثر.`)) return

    setBusy(true); setError(null); setSuccess(null)
    const { data, error: fnErr } = await supabase.functions.invoke('reset-student-password', {
      body: { student_id: r.id }
    })
    setBusy(false)

    if (fnErr || !data?.success) {
      setError('تعذّر تصفير كلمة المرور. حاول مرة أخرى.')
      return
    }

    setTempPassword({ name: r.full_name, pass: data.password })
  }

  function copyCreated() {
    if (!created) return
    const text = created
      .filter((c) => c.ok)
      .map((c) => [c.full_name, c.student_no, c.password].join('\t'))
      .join('\n')
    void navigator.clipboard.writeText(text)
  }

  const statusClass = (active: boolean) =>
    'p-2 font-semibold ' + (active ? 'text-secondary' : 'text-error')

  return (
    <div className="space-y-4">
      <section className={card}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-xl font-bold text-primary">الطلاب</h2>
          <button className={btn} onClick={() => setShowAdd((v) => !v)}>
            + إضافة طلاب
          </button>
        </div>

        {showAdd && (
          <div className="mt-4">
            <label className="block text-sm font-semibold text-ink" htmlFor="names">
              أسماء الطلاب (اسم في كل سطر)
            </label>
            <textarea
              id="names"
              rows={6}
              value={names}
              onChange={(e) => setNames(e.target.value)}
              className="mt-2 w-full rounded-xl border border-light-blue p-3 text-ink"
            />
            <button className={btn + ' mt-3'} onClick={addStudents} disabled={busy}>
              {busy ? 'جارٍ الإضافة...' : 'إنشاء الحسابات'}
            </button>
          </div>
        )}

        {error && <p className="mt-3 text-sm font-semibold text-error">{error}</p>}
        {success && <p className="mt-3 text-sm font-semibold text-secondary">{success}</p>}
      </section>

      {created && (
        <section className={card}>
          <h3 className="text-lg font-bold text-primary">الحسابات الجديدة</h3>
          <p className="mt-1 text-sm font-semibold text-error">
            كلمات المرور تظهر هنا مرة واحدة فقط. انسخها أو اطبعها الآن.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-light-blue text-ink/70">
                  <th className="p-2 text-start">الاسم</th>
                  <th className="p-2 text-start">الرقم التعريفي</th>
                  <th className="p-2 text-start">كلمة المرور المؤقتة</th>
                </tr>
              </thead>
              <tbody>
                {created.map((c, i) => (
                  <tr key={i} className="border-b border-light-blue/50">
                    <td className="p-2">{c.full_name}</td>
                    {c.ok ? (
                      <>
                        <td className="p-2 font-mono" dir="ltr">{c.student_no}</td>
                        <td className="p-2 font-mono" dir="ltr">{c.password}</td>
                      </>
                    ) : (
                      <td className="p-2 text-error" colSpan={2}>فشل: {c.error}</td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex gap-2">
            <button className={btnOutline} onClick={copyCreated}>نسخ</button>
            <button className={btnOutline} onClick={() => window.print()}>طباعة</button>
            <button className={btnOutline} onClick={() => setCreated(null)}>إخفاء</button>
          </div>
        </section>
      )}

      <section className={card}>
        {loading ? (
          <p className="text-ink/70">جارٍ التحميل...</p>
        ) : rows.length === 0 ? (
          <p className="text-ink/70">لا يوجد طلاب بعد.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-light-blue text-ink/70">
                  <th className="p-2 text-start">الاسم</th>
                  <th className="p-2 text-start">الرقم التعريفي</th>
                  <th className="p-2 text-start">الرقم الجامعي</th>
                  <th className="p-2 text-start">الحالة</th>
                  <th className="p-2 text-start">إجراء</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const isEditing = editingId === r.id
                  return (
                    <tr key={r.id} className="border-b border-light-blue/50 align-top">
                      {isEditing ? (
                        <>
                          <td className="p-2">
                            <input
                              className={input + ' mt-0'}
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                            />
                          </td>
                          <td className="p-2 font-mono" dir="ltr">{r.student_no ?? '—'}</td>
                          <td className="p-2">
                            <input
                              className={input + ' mt-0'}
                              dir="ltr"
                              value={editUni}
                              onChange={(e) => setEditUni(e.target.value)}
                            />
                          </td>
                          <td className={statusClass(r.active)}>
                            {r.active ? 'مفعّل' : 'معطّل'}
                          </td>
                          <td className="p-2">
                            <div className="flex flex-wrap gap-1">
                              <button className={btn} onClick={() => void saveEdit(r)} disabled={busy}>حفظ</button>
                              <button className={btnOutline} onClick={cancelEdit} disabled={busy}>إلغاء</button>
                            </div>
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="p-2">{r.full_name}{r.is_test && <span className="ms-2 rounded bg-warning-soft px-1.5 py-0.5 text-[11px] font-bold text-ink ring-1 ring-warning">🧪 تجريبي</span>}</td>
                          <td className="p-2 font-mono" dir="ltr">{r.student_no ?? '—'}</td>
                          <td className="p-2 font-mono text-xs" dir="ltr">{r.university_no ?? '—'}</td>
                          <td className={statusClass(r.active)}>
                            {r.active ? 'مفعّل' : 'معطّل'}
                          </td>
                          <td className="p-2">
                            <div className="flex flex-wrap gap-1">
                              <button className={btnOutline} onClick={() => void resetPassword(r)} disabled={busy} title="توليد كلمة مرور مؤقتة للطالب">
                                🔑 تصفير المرور
                              </button>
                              <button className={btnOutline} onClick={() => toggleActive(r)} disabled={busy}>
                                {r.active ? 'تعطيل' : 'تفعيل'}
                              </button>
                              <button className={btnOutline} onClick={() => startEdit(r)} disabled={busy}>
                                تعديل
                              </button>
                              <button className={btnDanger} onClick={() => void deleteStudent(r)} disabled={busy}>
                                حذف
                              </button>
                            </div>
                          </td>
                        </>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <button
        type="button"
        onClick={openBulk}
        className="fixed bottom-6 left-6 z-40 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-white shadow-lg hover:bg-primary-hover"
      >
        📄 تصفير جماعي + ملف
      </button>

      {showBulk && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4">
          <div role="dialog" aria-modal="true" className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
            <h3 className="text-xl font-bold text-primary">📄 تصفير جماعي لكلمات المرور</h3>
            {bulkDone ? (
              <>
                <p role="status" className="mt-4 font-semibold text-secondary">
                  ✅ تم تصفير {bulkDone.ok.length} طالباً وتنزيل الملف.
                </p>
                {bulkDone.failed.length > 0 && (
                  <p role="alert" className="mt-3 rounded-xl bg-error-soft p-3 text-sm font-semibold text-error">
                    تعذّر تصفير: {bulkDone.failed.join('، ')}
                  </p>
                )}
                <p className="mt-3 text-sm font-semibold text-error">
                  ⚠️ الملف فيه كلمات مرور حقيقية: أرسلها لكل طالب على حدة ثم احذف الملف.
                </p>
                <div className="mt-5 flex gap-2">
                  {bulkDone.ok.length > 0 && (
                    <button type="button" className={btn} onClick={() => downloadBulk(bulkDone.ok)}>تنزيل الملف مرة أخرى</button>
                  )}
                  <button type="button" className={btnOutline} onClick={closeBulk}>إغلاق</button>
                </div>
              </>
            ) : (
              <>
                <p className="mt-3 rounded-xl bg-warning-soft p-3 text-sm font-semibold text-ink">
                  اختر الطلاب المراد تصفير كلماتهم. كلماتهم الحالية ستتوقف فوراً، وسيُطلب منهم تغيير الكلمة المؤقتة عند أول دخول.
                </p>
                <div className="mt-3 flex gap-2">
                  <button type="button" className={btnOutline} onClick={() => setBulkSel(Object.fromEntries(rows.map((s) => [s.id, true])))} disabled={bulkRunning}>تحديد الكل</button>
                  <button type="button" className={btnOutline} onClick={() => setBulkSel({})} disabled={bulkRunning}>إلغاء التحديد</button>
                </div>
                <ul className="mt-3 max-h-80 space-y-1 overflow-y-auto">
                  {rows.map((s) => (
                    <li key={s.id}>
                      <label className="flex items-center gap-2 rounded-lg p-1 text-sm text-ink hover:bg-primary-soft">
                        <input
                          type="checkbox"
                          checked={!!bulkSel[s.id]}
                          onChange={(e) => setBulkSel((prev) => ({ ...prev, [s.id]: e.target.checked }))}
                          disabled={bulkRunning}
                        />
                        {s.full_name}
                      </label>
                    </li>
                  ))}
                </ul>
                <div className="mt-5 flex gap-2">
                  <button type="button" className={btn} onClick={() => void runBulk()} disabled={bulkRunning || !Object.values(bulkSel).some(Boolean)}>
                    {bulkRunning ? 'جارٍ التصفير... لا تغلق الصفحة' : 'تصفير المحدَّدين وتنزيل الملف'}
                  </button>
                  <button type="button" className={btnOutline} onClick={closeBulk} disabled={bulkRunning}>إلغاء</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* نافذة عرض كلمة المرور المؤقتة */}
      {tempPassword && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-2xl text-center">
            <h3 className="text-xl font-bold text-primary mb-2">تم تصفير كلمة المرور</h3>
            <p className="text-ink mb-4">الطالب: <b>{tempPassword.name}</b></p>

            <div className="rounded-xl bg-warning-soft p-4 text-2xl font-mono font-bold text-ink mb-4 ring-1 ring-warning tracking-widest" dir="ltr">
              {tempPassword.pass}
            </div>

            <p className="text-sm text-error font-semibold mb-6">⚠️ اعطِ هذه الكلمة للطالب. سيُطلب منه تغييرها فور دخوله.</p>

            <div className="flex gap-2 justify-center">
              <button className={btn} onClick={() => { navigator.clipboard.writeText(tempPassword.pass); alert('تم النسخ!') }}>نسخ الكلمة</button>
              <button className={btnOutline} onClick={() => setTempPassword(null)}>إغلاق</button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}