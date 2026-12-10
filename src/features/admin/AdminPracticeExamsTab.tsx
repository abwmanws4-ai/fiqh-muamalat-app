import { useEffect, useMemo, useState } from 'react';
import { supabase } from '../../lib/supabase';

const sb = supabase!;

const BLUE = '#0B6CB3';
const GREEN = '#198B48';
const AMBER = '#b45309';
const RED = '#dc2626';

type Row = {
  attempt_id: string; exam_title: string; exam_mode?: string; student_name: string | null; student_number: string | null;
  attempt_no: number; attempts_total: number; score: number; max_score: number;
  violation_count?: number; elapsed_seconds?: number | null; created_at: string;
};
type BankQ = { id: string; q_text: string; q_type: string; q_score: number };
type PExam = {
  id: string; title: string; description: string | null; max_score: number; is_published: boolean;
  exam_mode?: 'practice' | 'makeup'; duration_minutes?: number; max_violations?: number;
  practice_exam_questions: { count: number }[];
  practice_exam_allowed_students?: { count: number }[];
};
type PItem = {
  id: string; text: string; type: 'mcq' | 'tf' | 'essay'; options: { id: string; text: string }[];
  correct_option_id: string | null; correct_tf: boolean | null; model_answer: string | null;
};
type ReviewItem = PItem & {
  chosen_option_id: string | null; text_answer: string | null; is_correct: boolean | null;
  awarded_score: number; q_score?: number;
};
type ReviewModal = {
  attemptId: string; studentName: string; studentNumber: string | null; examTitle: string; examMode?: string;
  score: number; max_score: number; violation_count?: number; elapsed_seconds?: number | null; items: ReviewItem[];
};
type StudentRow = { id: string; full_name: string; student_no: string | null; is_test?: boolean };

const TYPE_LABEL: Record<string, string> = { mcq: 'اختيار', tf: 'صح/خطأ', essay: 'مقالي' };

function fmtDuration(secs?: number | null) {
  if (secs == null) return '—';
  const m = Math.floor(secs / 60);
  const s = secs % 60;
  return `${m} د ${s} ث`;
}

export default function AdminPracticeExamsTab() {
  const [view, setView] = useState<'exams' | 'report' | 'new'>('exams');
  const [exams, setExams] = useState<PExam[]>([]);
  const [preview, setPreview] = useState<{ title: string; items: PItem[] } | null>(null);
  const [attemptReview, setAttemptReview] = useState<ReviewModal | null>(null);
  const [editedScores, setEditedScores] = useState<Record<string, string>>({});
  const [gradeBusy, setGradeBusy] = useState(false);
  const [gradeMsg, setGradeMsg] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [filter, setFilter] = useState('');
  const [bank, setBank] = useState<BankQ[]>([]);
  const [picked, setPicked] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [desc, setDesc] = useState('');
  const [search, setSearch] = useState('');
  const [msg, setMsg] = useState('');
  const [saving, setSaving] = useState(false);

  const [allowModalExam, setAllowModalExam] = useState<PExam | null>(null);
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [allowedIds, setAllowedIds] = useState<string[]>([]);
  const [studentSearch, setStudentSearch] = useState('');
  const [allowBusy, setAllowBusy] = useState(false);

  async function loadReport() {
    const { data } = await sb.rpc('practice_attempts_report');
    setRows((data as Row[]) ?? []);
  }
  async function loadExams() {
    const { data } = await sb
      .from('practice_exams')
      .select('*, practice_exam_questions(count), practice_exam_allowed_students(count)')
      .order('created_at', { ascending: false });
    setExams((data as PExam[]) ?? []);
  }
  async function setPublished(e: PExam, v: boolean) {
    const { error } = await sb.from('practice_exams').update({ is_published: v }).eq('id', e.id);
    if (error) return setMsg(error.message);
    setMsg(v ? 'تم فتح الاختبار ✓' : 'تم إغلاق الاختبار');
    loadExams();
  }
  async function convertToPractice(e: PExam) {
    if (!window.confirm(`تحويل «${e.title}» من اختبار تعويضي مقيّد إلى اختبار تدريبي عام متاح لجميع الطلاب مع إظهار الإجابات النموذجية؟`)) return;
    const { error } = await sb.from('practice_exams').update({ exam_mode: 'practice', is_published: true }).eq('id', e.id);
    if (error) return setMsg(error.message);
    setMsg('تم تحويل الاختبار إلى تدريبي عام ونشره لجميع الطلاب ✓');
    loadExams();
  }
  async function openAllowedModal(e: PExam) {
    setAllowModalExam(e);
    setStudentSearch('');
    setAllowBusy(true);
    const [stRes, alRes] = await Promise.all([
      sb.from('profiles').select('id,full_name,student_no,is_test').eq('role', 'student').order('student_no', { ascending: true }),
      sb.from('practice_exam_allowed_students').select('student_id').eq('exam_id', e.id),
    ]);
    setStudents((stRes.data as StudentRow[]) ?? []);
    setAllowedIds(((alRes.data as { student_id: string }[]) ?? []).map((x) => x.student_id));
    setAllowBusy(false);
  }
  async function toggleAllowedStudent(studentId: string) {
    if (!allowModalExam) return;
    setAllowBusy(true);
    const exists = allowedIds.includes(studentId);
    if (exists) {
      const { error } = await sb.from('practice_exam_allowed_students').delete().eq('exam_id', allowModalExam.id).eq('student_id', studentId);
      if (!error) setAllowedIds((prev) => prev.filter((id) => id !== studentId));
    } else {
      const { error } = await sb.from('practice_exam_allowed_students').insert({ exam_id: allowModalExam.id, student_id: studentId });
      if (!error) setAllowedIds((prev) => [...prev, studentId]);
    }
    setAllowBusy(false);
    loadExams();
  }
  async function removeExam(e: PExam) {
    if (!window.confirm('حذف الاختبار «' + e.title + '» مع كل محاولات الطلاب فيه؟ لا يمكن التراجع.')) return;
    const { error } = await sb.from('practice_exams').delete().eq('id', e.id);
    if (error) return setMsg(error.message);
    loadExams(); loadReport();
  }
  async function openPreview(e: PExam) {
    const { data, error } = await sb.rpc('admin_preview_practice_exam', { p_exam_id: e.id });
    if (error) return setMsg(error.message);
    setPreview({ title: e.title, items: (data as PItem[]) ?? [] });
  }
  async function openAttemptAnswers(r: Row) {
    const { data, error } = await sb.rpc('get_practice_review', { p_attempt_id: r.attempt_id });
    if (error) return setMsg(error.message);
    const d = data as { score: number; max_score: number; violation_count?: number; elapsed_seconds?: number | null; items: ReviewItem[] };
    const items = d.items ?? [];
    const initScores: Record<string, string> = {};
    items.forEach((it) => { initScores[it.id] = String(it.awarded_score ?? 0); });
    setEditedScores(initScores);
    setGradeMsg('');
    setAttemptReview({
      attemptId: r.attempt_id,
      studentName: r.student_name ?? '—',
      studentNumber: r.student_number,
      examTitle: r.exam_title,
      examMode: r.exam_mode,
      score: d.score,
      max_score: d.max_score,
      violation_count: d.violation_count ?? r.violation_count ?? 0,
      elapsed_seconds: d.elapsed_seconds ?? r.elapsed_seconds ?? null,
      items,
    });
  }

  const liveTotal = useMemo(() => {
    if (!attemptReview) return 0;
    const sum = attemptReview.items.reduce((acc, it) => {
      const raw = editedScores[it.id];
      const num = raw === '' || raw === undefined ? 0 : Number(raw);
      return acc + (Number.isFinite(num) ? Math.max(0, num) : 0);
    }, 0);
    return Number(sum.toFixed(2));
  }, [attemptReview, editedScores]);

  const liveMidterm20 = useMemo(() => {
    return Number(Math.min(20, Math.min(60, liveTotal) / 3).toFixed(1));
  }, [liveTotal]);

  async function saveGradedAttempt(postToFinal: boolean) {
    if (!attemptReview) return;
    if (postToFinal) {
      const ok = window.confirm(
        `اعتماد درجة الطالب «${attemptReview.studentName}» وترحيلها إلى النتائج النهائية؟\n\n` +
        `• الدرجة المرفوعة (النصفي من 60): ${liveTotal}\n` +
        `• الدرجة المحتسبة للإدارة (من 20): ${liveMidterm20}`
      );
      if (!ok) return;
    }
    setGradeBusy(true);
    setGradeMsg('');
    const payload = attemptReview.items.map((it) => {
      const val = Number(editedScores[it.id] ?? it.awarded_score ?? 0);
      return { question_id: it.id, awarded_score: Number.isFinite(val) ? Math.max(0, val) : 0 };
    });
    const { data, error } = await sb.rpc('admin_grade_practice_attempt', {
      p_attempt_id: attemptReview.attemptId,
      p_scores: payload,
      p_post_to_final: postToFinal,
    });
    setGradeBusy(false);
    if (error) {
      setGradeMsg('❌ تعذّر الحفظ: ' + error.message);
      return;
    }
    const res = data as { total_60: number; midterm_raw_60: number; midterm_20: number; posted: boolean };
    setAttemptReview((prev) => prev ? { ...prev, score: res.total_60 } : prev);
    setGradeMsg(
      postToFinal
        ? `✓ تم حفظ الدرجات وترحيلها إلى النتائج النهائية بنجاح: النصفي ${res.midterm_raw_60}/60 ← المحتسبة ${res.midterm_20}/20`
        : `✓ تم حفظ الدرجات المعدّلة (${res.total_60} / ${attemptReview.max_score}) بنجاح.`
    );
    await loadReport();
  }

  async function copyEssayPrompt() {
    if (!attemptReview) return;
    const essays = attemptReview.items
      .map((it, idx) => ({ it, num: idx + 1 }))
      .filter(({ it }) => it.type === 'essay');
    if (essays.length === 0) {
      setGradeMsg('لا توجد أسئلة مقالية في هذا الاختبار.');
      return;
    }
    const lines: string[] = [
      `أنت مصحح أكاديمي لمقرر فقه المعاملات (1). قيّم إجابات الطالب التالية بإنصاف ومرونة، مع مراعاة الفهم الصحيح وقرب المعنى ولو اختلفت الصياغة عن الإجابة النموذجية، واقترح الدرجة المستحقة لكل سؤال مع تعليل موجز.`,
      `الطالب: ${attemptReview.studentName}${attemptReview.studentNumber ? ` (${attemptReview.studentNumber})` : ''}`,
      `الاختبار: ${attemptReview.examTitle}`,
      '',
    ];
    essays.forEach(({ it, num }) => {
      lines.push(`--- السؤال (${num}) [الدرجة العظمى: ${it.q_score ?? 1}] ---`);
      lines.push(`نص السؤال:\n${it.text}`);
      lines.push(`إجابة الطالب:\n${it.text_answer?.trim() || '(لم يجب)'}`);
      if (it.model_answer) lines.push(`الإجابة النموذجية:\n${it.model_answer}`);
      lines.push('');
    });
    lines.push('المطلوب: جدول مختصر يوضح (رقم السؤال | الدرجة المقترحة / العظمى | ملاحظة موجزة) ثم المجموع.');
    try {
      await navigator.clipboard.writeText(lines.join('\n'));
      setGradeMsg('✓ تم نسخ برومبت تصحيح الأسئلة المقالية إلى الحافظة.');
    } catch {
      setGradeMsg('تعذّر النسخ التلقائي للحافظة.');
    }
  }

  useEffect(() => { loadReport(); loadExams(); }, []);
  useEffect(() => {
    if (view === 'new' && bank.length === 0)
      sb.rpc('list_question_bank').then(({ data }) => setBank((data as BankQ[]) ?? []));
  }, [view]);

  const shownRows = useMemo(() => rows.filter((r) =>
    `${r.student_name ?? ''} ${r.student_number ?? ''} ${r.exam_title}`.includes(filter)), [rows, filter]);
  const shownBank = useMemo(() => bank.filter((q) => q.q_text.includes(search)), [bank, search]);
  const shownStudents = useMemo(() => students.filter((s) =>
    `${s.full_name} ${s.student_no ?? ''}`.includes(studentSearch)), [students, studentSearch]);
  const maxScore = useMemo(() => picked.reduce((s, id) => s + Number(bank.find((q) => q.id === id)?.q_score ?? 1), 0), [picked, bank]);

  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  async function save() {
    if (!title.trim() || picked.length === 0) return setMsg('أدخل العنوان واختر سؤالاً واحداً على الأقل.');
    setSaving(true); setMsg('');
    const { data: exam, error } = await sb.from('practice_exams')
      .insert({ title: title.trim(), description: desc.trim() || null, max_score: maxScore, is_published: false })
      .select('id').single();
    if (error || !exam) { setSaving(false); return setMsg(error?.message ?? 'تعذر الحفظ'); }
    const links = picked.map((question_id, i) => ({ exam_id: exam.id, question_id, sort_order: i }));
    const { error: e2 } = await sb.from('practice_exam_questions').insert(links);
    setSaving(false);
    if (e2) return setMsg(e2.message);
    setTitle(''); setDesc(''); setPicked([]);
    setMsg('تم إنشاء الاختبار كمسودة. استعرضه ثم انشره للطلاب ✓'); setView('exams'); loadExams();
  }

  return (
    <div dir="rtl" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl p-4 text-white" style={{ background: BLUE }}>
        <h2 className="text-xl font-bold">الاختبارات التدريبية والتعويضية</h2>
        <div className="flex gap-2">
          <button onClick={() => setView('exams')} className="rounded-lg px-3 py-1"
            style={{ background: view === 'exams' ? '#fff' : 'transparent', color: view === 'exams' ? BLUE : '#fff', border: '1px solid #fff' }}>
            الاختبارات
          </button>
          <button onClick={() => setView('report')} className="rounded-lg px-3 py-1"
            style={{ background: view === 'report' ? '#fff' : 'transparent', color: view === 'report' ? BLUE : '#fff', border: '1px solid #fff' }}>
            تقرير المحاولات
          </button>
          <button onClick={() => setView('new')} className="rounded-lg px-3 py-1"
            style={{ background: view === 'new' ? '#fff' : GREEN, color: view === 'new' ? BLUE : '#fff' }}>
            + اختبار جديد
          </button>
        </div>
      </div>
      {msg && <p className="rounded bg-gray-100 p-2 text-sm">{msg}</p>}

      {view === 'exams' && (
        <div className="space-y-3">
          {exams.length === 0 && <p className="text-gray-500">لا توجد اختبارات بعد.</p>}
          {exams.map((e) => {
            const isMakeup = e.exam_mode === 'makeup';
            const allowedCount = e.practice_exam_allowed_students?.[0]?.count ?? 0;
            return (
              <div key={e.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-white p-4">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-bold" style={{ color: BLUE }}>{e.title}</h3>
                    <span className="rounded-full px-2.5 py-0.5 text-xs font-bold text-white"
                      style={{ background: isMakeup ? AMBER : BLUE }}>
                      {isMakeup ? `🔒 تعويضي مقيّد (${allowedCount} طلاب • ${e.duration_minutes ?? 90} د)` : '🎯 تدريبي عام'}
                    </span>
                  </div>
                  <p className="text-sm text-gray-600">
                    {e.practice_exam_questions?.[0]?.count ?? 0} سؤال — الدرجة العظمى {e.max_score}
                  </p>
                  <span className="text-xs font-bold" style={{ color: e.is_published ? GREEN : AMBER }}>
                    {e.is_published
                      ? (isMakeup ? '● مفتوح للمأذون لهم فقط' : '● متاح لجميع الطلاب')
                      : '● مغلق (مسودة) — لا يراه الطلاب'}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => openPreview(e)} className="rounded-lg border px-3 py-1 text-sm font-semibold"
                    style={{ borderColor: BLUE, color: BLUE }}>استعراض</button>
                  {isMakeup && (
                    <button onClick={() => openAllowedModal(e)} className="rounded-lg border px-3 py-1 text-sm font-semibold"
                      style={{ borderColor: AMBER, color: AMBER }}>
                      👥 المأذون لهم ({allowedCount})
                    </button>
                  )}
                  <button onClick={() => setPublished(e, !e.is_published)} className="rounded-lg px-3 py-1 text-sm font-semibold text-white"
                    style={{ background: e.is_published ? AMBER : GREEN }}>
                    {e.is_published ? 'إغلاق' : (isMakeup ? 'فتح للمأذون لهم' : 'نشر للطلاب')}
                  </button>
                  {isMakeup && (
                    <button onClick={() => convertToPractice(e)} className="rounded-lg border px-3 py-1 text-sm font-semibold"
                      style={{ borderColor: GREEN, color: GREEN }}>
                      تحويل لتدريبي عام
                    </button>
                  )}
                  <button onClick={() => removeExam(e)} className="rounded-lg border border-red-600 px-3 py-1 text-sm text-red-600">حذف</button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {allowModalExam && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-3">
          <div dir="rtl" className="w-full max-w-lg space-y-3 rounded-2xl bg-white p-5 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="font-bold" style={{ color: BLUE }}>👥 الطلاب المأذون لهم: {allowModalExam.title}</h3>
              <button onClick={() => setAllowModalExam(null)} className="rounded-lg px-3 py-1 text-white" style={{ background: BLUE }}>إغلاق</button>
            </div>
            <p className="text-xs text-gray-600">فقط الطلاب المحددون أدناه سيشاهدون هذا الاختبار عند فتحه، ويُسمح لكل طالب بمحاولة واحدة فقط في وضع الاختبار المغلق.</p>
            <input value={studentSearch} onChange={(e) => setStudentSearch(e.target.value)} placeholder="ابحث بالاسم أو الرقم الجامعي..." className="w-full rounded-lg border p-2 text-sm" />
            <div className="max-h-80 overflow-y-auto rounded-lg border divide-y">
              {shownStudents.map((s) => {
                const checked = allowedIds.includes(s.id);
                return (
                  <label key={s.id} className="flex cursor-pointer items-center justify-between gap-2 p-2.5 hover:bg-gray-50">
                    <div className="flex items-center gap-2">
                      <input type="checkbox" checked={checked} disabled={allowBusy} onChange={() => void toggleAllowedStudent(s.id)} style={{ accentColor: GREEN }} />
                      <span className="text-sm font-semibold">{s.full_name}</span>
                      {s.is_test && <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-900">تجريبي</span>}
                    </div>
                    <span className="font-mono text-xs text-gray-500" dir="ltr">{s.student_no ?? '—'}</span>
                  </label>
                );
              })}
            </div>
            <p className="text-xs font-bold" style={{ color: GREEN }}>المأذون لهم حالياً: {allowedIds.length} طالب</p>
          </div>
        </div>
      )}

      {preview && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 p-3">
          <div dir="rtl" className="mx-auto max-w-3xl space-y-3 rounded-2xl bg-white p-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold" style={{ color: BLUE }}>استعراض: {preview.title}</h3>
              <button onClick={() => setPreview(null)} className="rounded-lg px-3 py-1 text-white" style={{ background: BLUE }}>إغلاق</button>
            </div>
            {preview.items.map((it, i) => (
              <div key={it.id} className="rounded-xl border p-3">
                <p className="mb-2 font-semibold whitespace-pre-wrap">{i + 1}. {it.text}</p>
                {it.type === 'mcq' && it.options.map((o) => (
                  <div key={o.id} className="my-1 rounded border px-2 py-1 text-sm"
                    style={o.id === it.correct_option_id ? { borderColor: GREEN, background: '#198B4815' } : {}}>
                    {o.id === it.correct_option_id ? '✓ ' : ''}{o.text}
                  </div>
                ))}
                {it.type === 'tf' && <p className="text-sm" style={{ color: GREEN }}>الصحيح: {it.correct_tf ? 'صح' : 'خطأ'}</p>}
                {it.model_answer && (
                  <p className="mt-2 whitespace-pre-wrap rounded bg-gray-50 p-2 text-sm">
                    <b style={{ color: BLUE }}>{it.type === 'essay' ? 'الإجابة النموذجية: ' : 'التوضيح: '}</b>{it.model_answer}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {attemptReview && (
        <div className="fixed inset-0 z-50 overflow-y-auto bg-black/70 p-3">
          <div dir="rtl" className="mx-auto max-w-4xl space-y-3 rounded-2xl bg-white p-4">
            <div className="sticky top-0 z-10 space-y-2 border-b bg-white pb-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-lg font-bold" style={{ color: BLUE }}>
                    تصحيح ومراجعة: {attemptReview.studentName}
                    {attemptReview.studentNumber && <span className="ms-2 font-mono text-xs text-gray-500" dir="ltr">({attemptReview.studentNumber})</span>}
                  </h3>
                  <p className="text-xs text-gray-600">
                    {attemptReview.examTitle}
                    {' • '}مخالفات الخروج: <b style={{ color: (attemptReview.violation_count ?? 0) > 0 ? RED : GREEN }}>{attemptReview.violation_count ?? 0}</b>
                    {' • '}الزمن: <b>{fmtDuration(attemptReview.elapsed_seconds)}</b>
                  </p>
                </div>
                <button onClick={() => setAttemptReview(null)} className="rounded-lg border px-3 py-1 text-sm font-semibold" style={{ borderColor: BLUE, color: BLUE }}>إغلاق</button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 p-3 border">
                <div className="flex flex-wrap items-center gap-3 text-sm">
                  <span>المجموع المعتمد: <b className="text-lg" style={{ color: BLUE }}>{liveTotal} / {attemptReview.max_score}</b></span>
                  <span className="rounded-lg px-2.5 py-1 font-bold text-white" style={{ background: GREEN }}>
                    المحتسبة للإدارة: {liveMidterm20} / 20
                  </span>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => void copyEssayPrompt()} className="rounded-lg border px-3 py-1.5 text-xs font-bold"
                    style={{ borderColor: AMBER, color: AMBER }}>
                    📋 نسخ برومبت التصحيح
                  </button>
                  <button disabled={gradeBusy} onClick={() => void saveGradedAttempt(false)} className="rounded-lg border px-3 py-1.5 text-xs font-bold disabled:opacity-50"
                    style={{ borderColor: BLUE, color: BLUE }}>
                    {gradeBusy ? '...' : '💾 حفظ التعديلات'}
                  </button>
                  <button disabled={gradeBusy} onClick={() => void saveGradedAttempt(true)} className="rounded-lg px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-50"
                    style={{ background: GREEN }}>
                    {gradeBusy ? 'جارٍ الترحيل...' : '🚀 اعتماد وترحيل للنصفي'}
                  </button>
                </div>
              </div>

              {gradeMsg && (
                <p className="rounded-lg p-2 text-xs font-bold"
                  style={{ background: gradeMsg.startsWith('❌') ? '#fee2e2' : '#e8f5ed', color: gradeMsg.startsWith('❌') ? RED : GREEN }}>
                  {gradeMsg}
                </p>
              )}
            </div>

            {attemptReview.items.map((it, i) => {
              const qMax = it.q_score ?? 1;
              return (
                <div key={it.id} className="rounded-xl border p-3 space-y-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="flex-1 font-semibold whitespace-pre-wrap text-sm">{i + 1}. {it.text}</p>
                    <div className="flex shrink-0 items-center gap-1.5 rounded-lg border bg-slate-50 px-2 py-1">
                      <span className="text-[11px] text-gray-500">الدرجة:</span>
                      <input
                        type="number"
                        step="0.5"
                        min={0}
                        max={qMax}
                        value={editedScores[it.id] ?? ''}
                        onChange={(e) => setEditedScores((prev) => ({ ...prev, [it.id]: e.target.value }))}
                        onWheel={(e) => e.currentTarget.blur()}
                        className="w-16 rounded border bg-white px-1.5 py-0.5 text-center text-sm font-bold"
                        style={{ borderColor: BLUE, color: BLUE }}
                      />
                      <span className="text-xs font-bold text-gray-600">/ {qMax}</span>
                      <span className="text-[10px] text-gray-400">(آلي: {it.awarded_score})</span>
                    </div>
                  </div>
                  {it.type === 'mcq' && it.options.map((o) => {
                    const isRight = o.id === it.correct_option_id;
                    const isChosen = o.id === it.chosen_option_id;
                    return (
                      <div key={o.id} className="rounded border px-2 py-1 text-xs"
                        style={isRight ? { borderColor: GREEN, background: '#198B4815' } : isChosen ? { borderColor: RED, background: '#dc262612' } : {}}>
                        {isRight ? '✓ ' : isChosen ? '✗ ' : ''}{o.text} {isChosen ? <b>(إجابة الطالب)</b> : null}
                      </div>
                    );
                  })}
                  {it.type === 'essay' && (
                    <div className="space-y-1 text-xs">
                      <div className="rounded bg-blue-50 p-2">
                        <b style={{ color: BLUE }}>إجابة الطالب:</b>
                        <p className="mt-1 whitespace-pre-wrap">{it.text_answer?.trim() || '— لم يكتب إجابة —'}</p>
                      </div>
                      {it.model_answer && (
                        <div className="rounded bg-gray-50 p-2">
                          <b style={{ color: GREEN }}>الإجابة النموذجية:</b>
                          <p className="mt-1 whitespace-pre-wrap">{it.model_answer}</p>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {view === 'report' && (
        <>
          <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="بحث بالاسم أو الرقم أو الاختبار"
            className="w-full rounded-lg border p-2" />
          <div className="overflow-x-auto rounded-xl border bg-white">
            <table className="w-full text-right text-sm">
              <thead style={{ background: BLUE, color: '#fff' }}>
                <tr>
                  {['اسم الطالب', 'رقمه', 'الاختبار', 'النوع', 'الدرجة', 'مخالفات', 'الزمن', 'التاريخ', 'إجراء'].map((h) => (
                    <th key={h} className="p-2">{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {shownRows.map((r) => (
                  <tr key={r.attempt_id} className="border-t">
                    <td className="p-2 font-semibold">{r.student_name ?? '—'}</td>
                    <td className="p-2 font-mono text-xs">{r.student_number ?? '—'}</td>
                    <td className="p-2">{r.exam_title}</td>
                    <td className="p-2">
                      <span className="rounded px-2 py-0.5 text-xs font-bold text-white"
                        style={{ background: r.exam_mode === 'makeup' ? AMBER : BLUE }}>
                        {r.exam_mode === 'makeup' ? 'تعويضي' : 'تدريبي'}
                      </span>
                    </td>
                    <td className="p-2 font-bold" style={{ color: GREEN }}>{r.score} / {r.max_score}</td>
                    <td className="p-2 font-bold" style={{ color: (r.violation_count ?? 0) > 0 ? RED : GREEN }}>
                      {r.violation_count ?? 0}
                    </td>
                    <td className="p-2 text-xs">{fmtDuration(r.elapsed_seconds)}</td>
                    <td className="p-2 text-xs">{new Date(r.created_at).toLocaleString('ar-EG')}</td>
                    <td className="p-2">
                      <div className="flex flex-wrap gap-1.5">
                        <button onClick={() => void openAttemptAnswers(r)} className="rounded border px-2 py-1 text-xs font-semibold"
                          style={{ borderColor: BLUE, color: BLUE }}>عرض وتصحيح</button>
                        <button
                          onClick={async () => {
                            if (!window.confirm(`السماح للطالب «${r.student_name ?? 'الطالب'}» بإعادة اختبار «${r.exam_title}»؟`)) return;
                            const { error: err } = await sb.rpc('admin_reset_practice_attempt', { p_attempt_id: r.attempt_id });
                            if (err) { window.alert('تعذّر السماح بالإعادة: ' + err.message); return; }
                            setRows((prev) => prev.filter((x) => x.attempt_id !== r.attempt_id));
                          }}
                          className="rounded border px-2 py-1 text-xs font-semibold"
                          style={{ borderColor: AMBER, color: AMBER }}
                        >
                          🔄 إعادة
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
                {shownRows.length === 0 && (
                  <tr><td colSpan={9} className="p-4 text-center text-gray-500">لا توجد محاولات.</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {view === 'new' && (
        <div className="space-y-3 rounded-xl border bg-white p-4">
          <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="عنوان الاختبار"
            className="w-full rounded-lg border p-2" />
          <textarea value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="وصف (اختياري)"
            className="w-full rounded-lg border p-2" rows={2} />
          <p className="text-sm">الدرجة العظمى (مجموع درجات الأسئلة المختارة): <b>{maxScore}</b></p>
          <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="ابحث في بنك الأسئلة"
            className="w-full rounded-lg border p-2" />
          <p className="text-sm" style={{ color: GREEN }}>المختار: {picked.length} سؤال</p>
          <div className="max-h-96 overflow-y-auto rounded-lg border">
            {shownBank.map((q) => (
              <label key={q.id} className="flex cursor-pointer items-start gap-2 border-b p-2 hover:bg-gray-50">
                <input type="checkbox" checked={picked.includes(q.id)} onChange={() => toggle(q.id)}
                  style={{ accentColor: BLUE }} className="mt-1" />
                <span className="flex-1 text-sm">{q.q_text}</span>
                <span className="rounded px-2 text-xs text-white" style={{ background: BLUE }}>
                  {TYPE_LABEL[q.q_type] ?? q.q_type}
                </span>
              </label>
            ))}
          </div>
          <button disabled={saving} onClick={save} className="rounded-lg px-6 py-2 text-white" style={{ background: GREEN }}>
            {saving ? 'جارٍ الحفظ...' : 'حفظ الاختبار'}
          </button>
        </div>
      )}
    </div>
  );
}