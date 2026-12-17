import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../app/auth-context';
import { isNetworkError, reportNetworkError, reportNetworkSuccess, useOnline } from '../../lib/useOnline';
import { loadSection, saveSection } from '../../lib/userCache';
import {
  OUTBOX_CHANGED_EVENT,
  canStartPracticeExam,
  enqueueOutbox,
  flushOutbox,
  getOutbox,
  removeOutboxItem,
  retryOutboxItem,
  sanitizeQuestionsForCache,
  type OutboxPracticeAttemptItem,
} from '../../lib/outbox';

const sb = supabase!;

const BLUE = '#0B6CB3';
const GREEN = '#198B48';
const AMBER = '#b45309';
const RED = '#dc2626';
const LETTERS = ['أ', 'ب', 'ج', 'د', 'هـ'];

type Opt = { id: string; text: string };
type Q = { id: string; text: string; type: 'mcq' | 'tf' | 'essay'; options: Opt[]; hints?: string[] | null };
type Item = Q & {
  chosen_option_id: string | null; text_answer: string | null; is_correct: boolean | null;
  awarded_score: number; correct_option_id: string | null; correct_tf: boolean | null; model_answer: string | null;
};
type Review = { score: number; max_score: number; attempt_no: number; items: Item[] };
type Exam = {
  id: string; title: string; description: string | null; max_score: number;
  exam_mode?: 'practice' | 'makeup'; duration_minutes?: number; max_violations?: number;
};
type Ans = { option_id?: string; text_answer?: string };
type Answers = Record<string, Ans>;
type CurAttempt = { id: string; score: number };

const norm = (s: string) =>
  s.replace(/[\u064B-\u065F\u0670\u0640]/g, '').replace(/[إأآٱ]/g, 'ا').replace(/ى/g, 'ي').replace(/ة/g, 'ه')
    .replace(/[^\u0621-\u064Aa-zA-Z0-9\s]/g, ' ').toLowerCase();
const stem = (w: string) => w.replace(/^(وال|بال|فال|كال|لل|ال)/, '');
const STOP = new Set(
  ['من', 'في', 'على', 'الي', 'عن', 'ان', 'او', 'ما', 'هذا', 'هذه', 'ذلك', 'التي', 'الذي', 'لان', 'كان', 'كل', 'مع',
    'بعد', 'قبل', 'لا', 'اي', 'ثم', 'قد', 'هو', 'هي', 'بين', 'عند', 'حتي', 'كما', 'اذا', 'لم', 'ولا', 'وهو', 'وهي',
    'الذين', 'دون', 'غير', 'فيه', 'منه', 'له', 'لها', 'به', 'بها', 'انه', 'انها', 'تكون', 'يكون', 'ذلك', 'مثل'].map(norm),
);
const elements = (model: string) =>
  model.split('\n').map((l) => l.trim()).filter((l) => l && !l.startsWith('المرجع'));
const reference = (model: string) => {
  const l = model.split('\n').find((x) => x.trim().startsWith('المرجع'));
  return l ? l.replace(/^\s*المرجع:?\s*/, '').trim() : '';
};
const keywords = (line: string) =>
  Array.from(new Set(norm(line).split(/\s+/).filter((w) => w.length >= 3 && !STOP.has(w)).map(stem).filter((w) => w.length >= 3)));
function covered(line: string, answer: string) {
  const kw = keywords(line);
  if (!kw.length || !answer.trim()) return false;
  const aw = norm(answer).split(/\s+/).map(stem);
  const hits = kw.filter((k) => aw.some((w) => w === k || (k.length >= 4 && w.length >= 4 && (w.startsWith(k) || k.startsWith(w)))));
  return hits.length / kw.length >= 0.35;
}
const hintOf = (l: string) => l.split(/\s+/).slice(0, 3).join(' ') + ' …';
const isAnswered = (q: Q, a?: Ans) => (q.type === 'mcq' ? !!a?.option_id : !!a?.text_answer?.trim());

function fmtClock(secs: number) {
  const m = Math.floor(Math.max(0, secs) / 60);
  const s = Math.max(0, secs) % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function progressMsg(done: number, total: number, isMakeup: boolean) {
  if (isMakeup) return '🔒 وضع الاختبار التعويضي المغلق — أجب بدقة قبل انتهاء الوقت';
  const p = total ? (done / total) * 100 : 0;
  if (done === 0) return 'ابدأ بثقة 🌱 لا درجات رسمية هنا، الهدف أن تتعلم';
  if (p >= 100) return 'أنجزت جميع الأسئلة 🎉 راجع إجاباتك ثم سلّم';
  if (p >= 75) return 'اقتربت من خط النهاية 🔥 دقائق وتنتهي';
  if (p >= 50) return 'وصلت إلى النصف 💪 استمر، أنت تبلي بلاءً حسناً';
  if (p >= 25) return 'بداية موفقة 👏 واصل التقدم';
  return 'خطوات ثابتة تصنع الإتقان ✨';
}
function resultMsg(p: number) {
  if (p >= 90) return { icon: '🏆', t: 'ممتاز! أنت متمكن من هذه المادة', s: 'استمر على هذا المستوى وجرّب المقالي بلا تلميحات.' };
  if (p >= 75) return { icon: '🌟', t: 'جيد جداً! أنت قريب من الإتقان', s: 'مراجعة سريعة للمواضع أدناه وتبلغ القمة.' };
  if (p >= 60) return { icon: '👍', t: 'جيد، وبقليل من المراجعة تتفوق', s: 'راجع المواضع الموضحة في المقرر ثم أعد المحاولة.' };
  if (p >= 40) return { icon: '💪', t: 'بداية طيبة، والطريق واضح أمامك', s: 'اقرأ التوضيح تحت كل سؤال ثم أعد المحاولة، وسترى الفرق.' };
  return { icon: '🌱', t: 'لا بأس! الاختبار وُضع لتتعلم منه', s: 'ابدأ بقراءة المراجع المذكورة ثم أعد المحاولة، فكل محاولة تقرّبك.' };
}

function EssayReview({ item, level }: { item: Item; level: number }) {
  const model = item.model_answer ?? '';
  const els = useMemo(() => elements(model), [model]);
  const ref = reference(model);
  const answer = item.text_answer ?? '';
  const cov = els.map((l) => covered(l, answer));
  const covCount = cov.filter(Boolean).length;
  const pct = els.length ? Math.round((covCount / els.length) * 100) : 0;
  const shown = level >= 3 ? els.length : level === 2 ? Math.ceil(els.length / 2) : 0;
  const peekTotal = level === 1 ? 10 : 20;
  const [peek, setPeek] = useState(0);
  useEffect(() => {
    if (peek <= 0) return;
    const t = setTimeout(() => setPeek((p) => p - 1), 1000);
    return () => clearTimeout(t);
  }, [peek]);
  const open = peek > 0;
  const note = level >= 3 ? 'في المحاولة الثالثة وما بعدها تظهر الإجابة النموذجية كاملة.'
    : level === 2 ? 'في محاولتك الثانية كشفنا لك نصف الإجابة النموذجية، وسيظهر الباقي في المحاولة الثالثة.'
      : 'في محاولتك الأولى نعطيك عناصر الإجابة بتلميحات قصيرة، ويزداد الكشف مع كل محاولة.';
  return (
    <div className="space-y-3">
      <div className="rounded-lg bg-gray-50 p-3">
        <p className="mb-1 text-xs font-bold text-gray-500">إجابتك</p>
        <p className="whitespace-pre-wrap text-sm">{answer.trim() || '— لم تكتب إجابة —'}</p>
      </div>
      <div>
        <div className="mb-1 flex items-center justify-between text-xs font-bold">
          <span style={{ color: BLUE }}>عناصر الإجابة المطلوبة: غطّيت {covCount} من {els.length}</span>
          <span style={{ color: pct >= 60 ? GREEN : AMBER }}>{pct}% (تقدير تقريبي)</span>
        </div>
        <div className="h-2 overflow-hidden rounded-full bg-gray-200">
          <div className="h-full rounded-full transition-all duration-700" style={{ width: pct + '%', background: pct >= 60 ? GREEN : AMBER }} />
        </div>
      </div>
      <ul className="space-y-2">
        {els.map((l, i) => {
          const full = i < shown || open;
          return (
            <li key={i} className="flex gap-2 rounded-lg border p-2 text-sm"
              style={{ borderColor: cov[i] ? GREEN : '#e5e7eb', background: cov[i] ? '#198B4812' : '#fff' }}>
              <span className="mt-0.5 font-bold" style={{ color: cov[i] ? GREEN : AMBER }}>{cov[i] ? '✓' : '○'}</span>
              <span className="flex-1 whitespace-pre-wrap">
                {full ? l : <span className="text-gray-500">🔒 {hintOf(l)}</span>}
              </span>
            </li>
          );
        })}
      </ul>
      {level < 3 && (
        <div className="space-y-1">
          <button onClick={() => setPeek(peekTotal)} disabled={open} className="rounded-lg px-4 py-2 text-sm font-bold text-white disabled:opacity-60"
            style={{ background: BLUE }}>
            {open ? `👁 تختفي بعد ${peek} ث` : `👁 إطلالة سريعة على الإجابة النموذجية (${peekTotal} ث)`}
          </button>
          {open && (
            <div className="h-1.5 overflow-hidden rounded-full bg-gray-200">
              <div className="h-full" style={{ width: (peek / peekTotal) * 100 + '%', background: AMBER, transition: 'width 1s linear' }} />
            </div>
          )}
        </div>
      )}
      <p className="text-xs text-gray-500">{note} (التغطية تقدير آلي بالكلمات المفتاحية؛ قارن إجابتك بالنموذج بنفسك.)</p>
      {ref && <p className="rounded-lg p-2 text-sm font-semibold" style={{ background: '#0B6CB314', color: BLUE }}>📖 المرجع: {ref}</p>}
    </div>
  );
}

interface PracticeCache {
  exams: Exam[];
  current: Record<string, CurAttempt>;
  questionsByExam: Record<string, Q[]>;
}

export default function PracticeExamsTab() {
  const { profile } = useAuth();
  const meId = profile?.id ?? '';
  const online = useOnline();
  const [phase, setPhase] = useState<'list' | 'taking' | 'report' | 'submitted_makeup'>('list');
  const [cachedQuestions, setCachedQuestions] = useState<Record<string, Q[]>>({});
  const [offlineReady, setOfflineReady] = useState(false);
  const [queuedAttempts, setQueuedAttempts] = useState<OutboxPracticeAttemptItem[]>([]);
  const [queueNotice, setQueueNotice] = useState('');
  const [viewingQueuedId, setViewingQueuedId] = useState<string | null>(null);
  const [exams, setExams] = useState<Exam[]>([]);
  const [current, setCurrent] = useState<Record<string, CurAttempt>>({});
  const [active, setActive] = useState<Exam | null>(null);
  const [questions, setQuestions] = useState<Q[]>([]);
  const [answers, setAnswers] = useState<Answers>({});
  const [idx, setIdx] = useState(0);
  const [hintOpen, setHintOpen] = useState<Record<string, boolean>>({});
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [review, setReview] = useState<Review | null>(null);
  const [elapsed, setElapsed] = useState<number | null>(null);
  const [filter, setFilter] = useState<'all' | 'wrong' | 'essay'>('all');
  const [ringPct, setRingPct] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  // وضع الاختبار التعويضي المغلق
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [violations, setViolations] = useState(0);
  const [violationBanner, setViolationBanner] = useState('');
  const startedAt = useRef(0);
  const answersRef = useRef<Answers>({});
  const violationsRef = useRef(0);
  const submittingRef = useRef(false);

  useEffect(() => { answersRef.current = answers; }, [answers]);

  const refreshOutbox = useCallback(async () => {
    if (!meId) return;
    const items = await getOutbox(meId);
    setQueuedAttempts(items.filter((x): x is OutboxPracticeAttemptItem => x.type === 'practice_attempt'));
  }, [meId]);

  const loadList = useCallback(async () => {
    if (!meId) return;
    const cached = await loadSection<PracticeCache>('practice', meId);
    if (cached) {
      setExams(cached.data.exams);
      setCurrent(cached.data.current);
      setCachedQuestions(cached.data.questionsByExam);
      setOfflineReady(Object.keys(cached.data.questionsByExam).length > 0);
    }

    // لا نكتب الكاش بقائمة فارغة عند انقطاع الإنترنت أو غياب الجلسة
    if (!navigator.onLine || !(await sb.auth.getSession()).data.session) return;

    const [exRes, atRes] = await Promise.all([
      sb.from('practice_exams').select('*').eq('is_published', true).order('created_at', { ascending: false }),
      sb.from('practice_attempts').select('id, exam_id, score').eq('is_current', true),
    ]);
    if (exRes.error || atRes.error) {
      if (isNetworkError(exRes.error ?? atRes.error)) reportNetworkError();
      return;
    }
    reportNetworkSuccess();

    const nextExams = (exRes.data as Exam[]) ?? [];
    const map: Record<string, CurAttempt> = {};
    (atRes.data ?? []).forEach((a: { id: string; exam_id: string; score: number }) => {
      map[a.exam_id] = { id: a.id, score: a.score };
    });
    setExams(nextExams);
    setCurrent(map);

    // حفظ الأسئلة (بلا إجابات) تلقائيًا للعمل دون إنترنت (غير التعويضي فقط)
    const nextQMap: Record<string, Q[]> = { ...(cached?.data.questionsByExam ?? {}) };
    await Promise.all(
      nextExams
        .filter((e) => e.exam_mode !== 'makeup')
        .map(async (e) => {
          const { data: qData, error: qErr } = await sb.rpc('get_practice_exam_questions', { p_exam_id: e.id });
          if (!qErr && Array.isArray(qData)) {
            nextQMap[e.id] = sanitizeQuestionsForCache(qData as Q[]);
          }
        })
    );
    setCachedQuestions(nextQMap);
    setOfflineReady(Object.keys(nextQMap).length > 0);
    await saveSection<PracticeCache>('practice', meId, {
      exams: nextExams,
      current: map,
      questionsByExam: nextQMap,
    });
  }, [meId]);

  useEffect(() => {
    void loadList();
    if (online && meId) void flushOutbox(meId);
  }, [loadList, online, meId]);

  useEffect(() => {
    void refreshOutbox();
    const onChanged = () => {
      void refreshOutbox();
      if (navigator.onLine) void loadList();
    };
    window.addEventListener(OUTBOX_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(OUTBOX_CHANGED_EVENT, onChanged);
  }, [refreshOutbox, loadList]);

  // حفظ المسودة في userCache بمفتاح خاص بالمستخدم (غير localStorage العام)
  useEffect(() => {
    if (phase !== 'taking' || !active || !meId || active.exam_mode === 'makeup') return;
    void (async () => {
      const existing = (await loadSection<Record<string, Answers>>('practice_drafts', meId))?.data ?? {};
      await saveSection('practice_drafts', meId, { ...existing, [active.id]: answers });
    })();
  }, [answers, phase, active, meId]);

  const clearUserDraft = useCallback(async (examId: string) => {
    if (!meId) return;
    const existing = (await loadSection<Record<string, Answers>>('practice_drafts', meId))?.data ?? {};
    if (examId in existing) {
      const next = { ...existing };
      delete next[examId];
      await saveSection('practice_drafts', meId, next);
    }
  }, [meId]);

  const showReport = useCallback(async (attemptId: string, exam: Exam, secs: number | null) => {
    setBusy(true); setError('');
    const { data, error: e } = await sb.rpc('get_practice_review', { p_attempt_id: attemptId });
    setBusy(false);
    if (e) return setError(e.message);
    setActive(exam); setReview(data as Review); setElapsed(secs); setFilter('all'); setPhase('report');
  }, []);

  const doSubmit = useCallback(async () => {
    if (!active || submittingRef.current) return;
    submittingRef.current = true;
    setConfirmOpen(false); setBusy(true); setError('');
    const payload = Object.entries(answersRef.current).map(([question_id, v]) => ({ question_id, ...v }));
    const secs = Math.max(1, Math.round((Date.now() - startedAt.current) / 1000));
    const isMakeup = active.exam_mode === 'makeup';
    const clientAttemptId = crypto.randomUUID();

    if (!isMakeup && !online && meId) {
      await enqueueOutbox(meId, {
        id: clientAttemptId,
        type: 'practice_attempt',
        examId: active.id,
        examTitle: active.title,
        answers: payload,
        violationCount: violationsRef.current,
        elapsedSeconds: secs,
        createdAt: new Date().toISOString(),
        status: 'pending',
      });
      await clearUserDraft(active.id);
      setQueueNotice('⏳ بانتظار الاتصال للتسليم والتصحيح');
      setPhase('list');
      setActive(null);
      setBusy(false);
      submittingRef.current = false;
      return;
    }

    const { data, error: e } = await sb.rpc('submit_practice_attempt', {
      p_exam_id: active.id,
      p_answers: payload,
      p_violation_count: violationsRef.current,
      p_elapsed_seconds: secs,
      p_client_attempt_id: clientAttemptId,
    });
    if (document.fullscreenElement) {
      try { await document.exitFullscreen(); } catch { /* ignore */ }
    }
    if (e) {
      if (!isMakeup && meId && (isNetworkError(e) || !navigator.onLine)) {
        reportNetworkError();
        await enqueueOutbox(meId, {
          id: clientAttemptId,
          type: 'practice_attempt',
          examId: active.id,
          examTitle: active.title,
          answers: payload,
          violationCount: violationsRef.current,
          elapsedSeconds: secs,
          createdAt: new Date().toISOString(),
          status: 'pending',
        });
        await clearUserDraft(active.id);
        setQueueNotice('⏳ بانتظار الاتصال للتسليم والتصحيح');
        setPhase('list');
        setActive(null);
        setBusy(false);
        submittingRef.current = false;
        return;
      }
      submittingRef.current = false;
      setBusy(false);
      return setError(e.message);
    }
    await clearUserDraft(active.id);
    if (isMakeup) {
      setElapsed(secs);
      setPhase('submitted_makeup');
      setBusy(false);
      submittingRef.current = false;
      void loadList();
      return;
    }
    await showReport(data as string, active, secs);
    setBusy(false);
    submittingRef.current = false;
  }, [active, showReport, online, meId, clearUserDraft, loadList]);

  // مؤقّت الاختبار التعويضي
  useEffect(() => {
    if (phase !== 'taking' || active?.exam_mode !== 'makeup' || secondsLeft === null) return;
    if (secondsLeft <= 0) {
      void doSubmit();
      return;
    }
    const t = setTimeout(() => setSecondsLeft((s) => (s !== null ? s - 1 : null)), 1000);
    return () => clearTimeout(t);
  }, [phase, active, secondsLeft, doSubmit]);

  // رصد مغادرة التبويب أو الخروج من ملء الشاشة في الوضع التعويضي
  useEffect(() => {
    if (phase !== 'taking' || active?.exam_mode !== 'makeup') return;
    const maxV = active.max_violations ?? 3;
    let lastViolationAt = 0;
    const recordViolation = (reason: string) => {
      if (submittingRef.current) return;
      if (maxV > 0 && violationsRef.current >= maxV) return;
      const now = Date.now();
      if (now - lastViolationAt < 1500) return;
      lastViolationAt = now;
      const next = violationsRef.current + 1;
      violationsRef.current = next;
      setViolations(next);
      setViolationBanner(`⚠️ تنبيه مخالفة (${next}${maxV > 0 ? ` / ${maxV}` : ''}): ${reason}`);
      if (maxV > 0 && next >= maxV) {
        void doSubmit();
      }
    };
    const onVis = () => { if (document.hidden) recordViolation('تم رصد مغادرة صفحة الاختبار.'); };
    const onFs = () => { if (!document.fullscreenElement) recordViolation('تم الخروج من وضع ملء الشاشة.'); };
    const onBlur = () => { recordViolation('تم رصد الانتقال خارج نافذة الاختبار.'); };
    const onPageHide = () => { recordViolation('تم رصد إغلاق أو إخفاء صفحة الاختبار.'); };
    document.addEventListener('visibilitychange', onVis);
    document.addEventListener('fullscreenchange', onFs);
    window.addEventListener('blur', onBlur);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      document.removeEventListener('fullscreenchange', onFs);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [phase, active, doSubmit]);

  async function start(exam: Exam) {
    const isMakeup = exam.exam_mode === 'makeup';
    if (!canStartPracticeExam(exam.exam_mode, online)) {
      setError('الاختبار التعويضي يتطلب اتصالًا بالإنترنت.');
      return;
    }
    if (isMakeup) {
      const ok = window.confirm(
        `سيبدأ الاختبار التعويضي الآن في وضع الشاشة المغلقة:\n• المدة: ${exam.duration_minutes ?? 90} دقيقة\n• محاولة واحدة فقط\n• يُمنع النسخ أو مغادرة صفحة الاختبار\n\nهل أنت مستعد للبدء؟`
      );
      if (!ok) return;
      try { await document.documentElement.requestFullscreen(); } catch { /* ignore */ }
    }
    setBusy(true); setError('');
    let qList: Q[] | null = null;
    if (online) {
      const { data, error: e } = await sb.rpc('get_practice_exam_questions', { p_exam_id: exam.id });
      if (!e && Array.isArray(data)) {
        qList = sanitizeQuestionsForCache(data as Q[]);
      } else if (!isMakeup && cachedQuestions[exam.id]?.length) {
        qList = cachedQuestions[exam.id];
      } else {
        setBusy(false);
        return setError(e?.message ?? 'تعذّر تحميل الأسئلة.');
      }
    } else if (cachedQuestions[exam.id]?.length) {
      qList = cachedQuestions[exam.id];
    } else {
      setBusy(false);
      return setError('أسئلة هذا الاختبار غير محفوظة بعد؛ افتح القائمة متصلًا بالإنترنت مرة واحدة.');
    }
    setBusy(false);
    let saved: Answers = {};
    if (!isMakeup && meId) {
      const allDrafts = (await loadSection<Record<string, Answers>>('practice_drafts', meId))?.data ?? {};
      saved = allDrafts[exam.id] ?? {};
    }
    const data = qList;
    violationsRef.current = 0;
    submittingRef.current = false;
    setViolations(0);
    setViolationBanner('');
    setSecondsLeft(isMakeup ? (exam.duration_minutes ?? 90) * 60 : null);
    setActive(exam); setQuestions((data as Q[]) ?? []); setAnswers(saved); setIdx(0);
    setHintOpen({}); setReview(null); setPhase('taking'); startedAt.current = Date.now();
  }

  async function open(exam: Exam) {
    const cur = current[exam.id];
    if (exam.exam_mode === 'makeup') {
      if (cur) return;
      await start(exam);
      return;
    }
    if (cur && online) await showReport(cur.id, exam, null);
    else await start(exam);
  }

  async function retake() {
    if (!active || active.exam_mode === 'makeup') return;
    if (!online) { setError('إعادة المحاولة تتطلب اتصالًا بالإنترنت.'); return; }
    if (!window.confirm('ستبدأ محاولة جديدة وتختفي نتيجتك الحالية من شاشتك. هل أنت متأكد؟')) return;
    setBusy(true);
    await sb.rpc('retake_practice_exam', { p_exam_id: active.id });
    setCurrent((c) => { const n = { ...c }; delete n[active.id]; return n; });
    setBusy(false);
    await start(active);
  }
  function back() { setPhase('list'); setActive(null); setReview(null); setSecondsLeft(null); loadList(); }

  const setOpt = (qid: string, oid: string) => setAnswers((a) => ({ ...a, [qid]: { option_id: oid } }));
  const setTxt = (qid: string, t: string) => setAnswers((a) => ({ ...a, [qid]: { text_answer: t } }));

  const answeredCount = questions.filter((q) => isAnswered(q, answers[q.id])).length;
  const unanswered = questions.map((q, i) => ({ q, i })).filter(({ q }) => !isAnswered(q, answers[q.id]));

  const pct = review && review.max_score > 0 ? Math.min(100, Math.round((review.score / review.max_score) * 100)) : 0;
  useEffect(() => {
    if (phase !== 'report' || !review) return;
    setRingPct(0);
    const t = setTimeout(() => setRingPct(pct), 200);
    return () => clearTimeout(t);
  }, [phase, review, pct]);

  const stats = useMemo(() => {
    if (!review) return null;
    const obj = review.items.filter((i) => i.type !== 'essay');
    const un = obj.filter((i) => (i.type === 'tf' ? !i.text_answer : !i.chosen_option_id)).length;
    const ok = obj.filter((i) => i.is_correct === true).length;
    const essays = review.items.filter((i) => i.type === 'essay');
    let eCov = 0; let eTot = 0;
    essays.forEach((e) => {
      const els = elements(e.model_answer ?? '');
      eTot += els.length;
      eCov += els.filter((l) => covered(l, e.text_answer ?? '')).length;
    });
    const refs = new Set<string>();
    obj.filter((i) => i.is_correct !== true).forEach((i) => {
      const r = (i.model_answer ?? '').split(':')[0].trim();
      if (r.startsWith('الدرس')) refs.add(r);
    });
    return { total: obj.length, ok, wrong: obj.length - ok - un, un, essays: essays.length, eCov, eTot, refs: Array.from(refs) };
  }, [review]);

  const shell = 'mx-auto max-w-3xl space-y-4';

  /* ================= القائمة ================= */
  if (phase === 'list') {
    return (
      <div dir="rtl" className={shell}>
        <div className="rounded-2xl p-5 text-white" style={{ background: `linear-gradient(135deg, ${BLUE}, ${GREEN})` }}>
          <h2 className="text-2xl font-bold">🎯 الاختبارات التدريبية</h2>
          <p className="mt-1 text-sm opacity-90">تدرّب بحرية على أسئلة الاختبارات السابقة، كما تظهر هنا الاختبارات التعويضية الخاصة بالطلاب المأذون لهم.</p>
          {offlineReady && <p className="mt-2 inline-block rounded-lg bg-white/20 px-2.5 py-0.5 text-xs font-semibold">✅ محفوظ للعمل دون إنترنت</p>}
        </div>
        {queueNotice && <p className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm font-bold text-amber-900">{queueNotice}</p>}
        {error && <p className="rounded bg-red-50 p-2 text-red-700">{error}</p>}
        {exams.length === 0 && <p className="rounded-xl border bg-white p-6 text-center text-gray-500">لا توجد اختبارات متاحة الآن.</p>}
        {queuedAttempts.length > 0 && (
          <div className="space-y-2 rounded-2xl border border-amber-300 bg-amber-50/70 p-4">
            <h3 className="text-sm font-bold text-amber-900">محاولات بانتظار التسليم ({queuedAttempts.length})</h3>
            {queuedAttempts.map((qItem) => (
              <div key={qItem.id} className="space-y-2 rounded-xl border bg-white p-3 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-gray-800">{qItem.examTitle}</span>
                  {qItem.status === 'pending' ? (
                    <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-bold text-amber-900">⏳ بانتظار الاتصال للتسليم والتصحيح</span>
                  ) : (
                    <span className="rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-bold text-red-700">❌ فشل التسليم</span>
                  )}
                </div>
                {qItem.status === 'failed' && (
                  <p className="text-xs font-semibold text-red-700">{qItem.error || 'تعذّر التسليم'}</p>
                )}
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    onClick={() => setViewingQueuedId(viewingQueuedId === qItem.id ? null : qItem.id)}
                    className="rounded-lg border border-gray-300 px-2.5 py-1 font-semibold text-gray-700"
                  >
                    {viewingQueuedId === qItem.id ? 'إخفاء إجاباتي' : `عرض إجاباتي (${qItem.answers.length})`}
                  </button>
                  {qItem.status === 'failed' && (
                    <>
                      <button
                        type="button"
                        disabled={!online}
                        onClick={() => void retryOutboxItem(meId, qItem.id)}
                        className="rounded-lg px-2.5 py-1 font-bold text-white disabled:opacity-50"
                        style={{ background: BLUE }}
                      >
                        إعادة
                      </button>
                      <button
                        type="button"
                        onClick={() => void removeOutboxItem(meId, qItem.id)}
                        className="rounded-lg border border-red-400 px-2.5 py-1 font-bold text-red-700"
                      >
                        حذف
                      </button>
                    </>
                  )}
                </div>
                {viewingQueuedId === qItem.id && (
                  <ul className="space-y-1 rounded-lg bg-gray-50 p-2 text-xs text-gray-700">
                    {qItem.answers.map((a, i) => (
                      <li key={a.question_id}>
                        <b>سؤال {i + 1}:</b> {a.text_answer ? a.text_answer : a.option_id ? 'تم اختيار إجابة' : '—'}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
        {exams.map((e) => {
          const isMakeup = e.exam_mode === 'makeup';
          const cur = current[e.id];
          const p = cur && e.max_score > 0 ? Math.round((cur.score / e.max_score) * 100) : null;
          return (
            <div key={e.id} className="flex flex-col gap-3 rounded-2xl border bg-white p-4 shadow-sm sm:flex-row sm:items-center sm:justify-between"
              style={isMakeup ? { borderColor: AMBER, borderWidth: '2px' } : {}}>
              <div className="min-w-0 flex-1 space-y-1.5">
                <h3 className="text-base font-bold leading-snug sm:text-lg" style={{ color: BLUE }}>{e.title}</h3>
                {isMakeup && (
                  <div className="inline-flex flex-wrap items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold text-white" style={{ background: AMBER }}>
                    <span>🔒 اختبار تعويضي</span>
                    <span>•</span>
                    <span>{e.duration_minutes ?? 90} دقيقة</span>
                    <span>•</span>
                    <span>محاولة واحدة</span>
                  </div>
                )}
                {e.description && <p className="text-sm leading-relaxed text-gray-600">{e.description}</p>}
                {!isMakeup && cur && p !== null && (
                  <div>
                    <span className="inline-block rounded-lg px-3 py-1 text-xs font-bold text-white" style={{ background: p >= 60 ? GREEN : AMBER }}>
                      آخر نتيجة: {cur.score} / {e.max_score} ({p}%)
                    </span>
                  </div>
                )}
                {isMakeup && cur && (
                  <div>
                    <span className="inline-block rounded-lg px-3 py-1 text-xs font-bold text-white" style={{ background: GREEN }}>
                      ✓ تم تسليم الاختبار التعويضي بنجاح
                    </span>
                  </div>
                )}
              </div>
              <div className="shrink-0 sm:ms-2">
                {isMakeup && cur ? (
                  <span className="block w-full rounded-xl bg-gray-100 px-4 py-2.5 text-center text-sm font-bold text-gray-600 sm:inline-block sm:w-auto">مكتمل ✓</span>
                ) : (
                  <div className="flex flex-col items-end gap-1">
                    <button
                      disabled={busy || (isMakeup && !online)}
                      onClick={() => open(e)}
                      className="w-full rounded-xl px-5 py-2.5 text-center text-sm font-bold text-white shadow-sm transition active:scale-[0.99] disabled:opacity-50 sm:w-auto sm:text-base"
                      style={{ background: isMakeup ? AMBER : (cur && online) ? GREEN : BLUE }}
                    >
                      {isMakeup ? 'بدء الاختبار التعويضي 🔒' : (cur && online) ? 'استعراض نتيجتي' : 'ابدأ الاختبار ←'}
                    </button>
                    {isMakeup && !online && <span className="text-xs text-gray-500">يتطلب اتصالًا بالإنترنت</span>}
                  </div>
                )}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  /* ================= تأكيد تسليم التعويضي ================= */
  if (phase === 'submitted_makeup' && active) {
    return (
      <div dir="rtl" className={shell}>
        <div className="rounded-3xl border-2 bg-white p-8 text-center shadow-lg space-y-4" style={{ borderColor: GREEN }}>
          <p className="text-5xl">✅</p>
          <h2 className="text-2xl font-bold" style={{ color: GREEN }}>تم تسليم الاختبار التعويضي بنجاح</h2>
          <p className="text-gray-700">{active.title}</p>
          <p className="text-sm text-gray-600">
            تم حفظ إجاباتك بالكامل لدى مدرس المقرر للمراجعة ورصد الدرجة النهائية.
            {elapsed !== null ? ` (الزمن المستغرق: ${Math.floor(elapsed / 60)} د ${elapsed % 60} ث)` : ''}
          </p>
          <button onClick={back} className="rounded-xl px-6 py-2.5 font-bold text-white" style={{ background: BLUE }}>
            العودة إلى القائمة
          </button>
        </div>
      </div>
    );
  }

  /* ================= الاختبار ================= */
  if (phase === 'taking' && active) {
    const isMakeup = active.exam_mode === 'makeup';
    const q = questions[idx];
    const donePct = questions.length ? Math.round((answeredCount / questions.length) * 100) : 0;
    const content = (
      <div dir="rtl" className={shell + (isMakeup ? ' select-none' : '')}
        onCopy={isMakeup ? (e) => e.preventDefault() : undefined}
        onCut={isMakeup ? (e) => e.preventDefault() : undefined}
        onContextMenu={isMakeup ? (e) => e.preventDefault() : undefined}>
        <div className="sticky top-0 z-10 space-y-2 rounded-2xl border bg-white p-3 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {isMakeup ? (
              <span className="rounded-lg px-3 py-1 text-sm font-extrabold text-white"
                style={{ background: (secondsLeft ?? 0) <= 300 ? RED : BLUE }}>
                ⏱ المتبقي: {fmtClock(secondsLeft ?? 0)}
              </span>
            ) : (
              <button onClick={back} className="text-sm underline" style={{ color: BLUE }}>← خروج (تُحفظ إجاباتك)</button>
            )}
            <div className="flex items-center gap-3">
              {isMakeup && (
                <span className="rounded-lg px-2.5 py-1 text-xs font-bold"
                  style={{ background: violations > 0 ? '#fee2e2' : '#f3f4f6', color: violations > 0 ? RED : '#374151' }}>
                  مخالفات الخروج: {violations} / {active.max_violations ?? 3}
                </span>
              )}
              <span className="text-sm font-bold" style={{ color: GREEN }}>{answeredCount} / {questions.length} ({donePct}%)</span>
            </div>
          </div>
          <div className="h-3 overflow-hidden rounded-full bg-gray-200">
            <div className="h-full rounded-full transition-all duration-500" style={{ width: donePct + '%', background: `linear-gradient(90deg, ${BLUE}, ${GREEN})` }} />
          </div>
          <p className="text-center text-sm font-semibold" style={{ color: isMakeup ? AMBER : BLUE }}>
            {progressMsg(answeredCount, questions.length, isMakeup)}
          </p>
        </div>

        {violationBanner && (
          <div className="rounded-xl border-2 border-red-500 bg-red-50 p-3 text-sm font-bold text-red-700">
            {violationBanner}
          </div>
        )}
        {error && <p className="rounded bg-red-50 p-2 text-red-700">{error}</p>}

        {q && (
          <div className="space-y-4 rounded-2xl border bg-white p-5 shadow-sm">
            <div className="flex items-center justify-between">
              <span className="rounded-full px-3 py-1 text-sm font-bold text-white" style={{ background: BLUE }}>السؤال {idx + 1} من {questions.length}</span>
              <span className="text-xs text-gray-500">{q.type === 'essay' ? (isMakeup ? 'مقالي تحليلي' : 'مقالي (للتدرب)') : q.type === 'tf' ? 'صح / خطأ' : 'اختيار من متعدد'}</span>
            </div>
            <p className="whitespace-pre-wrap text-lg font-semibold leading-8">{q.text}</p>

            {q.type === 'mcq' && (
              <div className="space-y-2">
                {q.options.map((o, k) => {
                  const sel = answers[q.id]?.option_id === o.id;
                  return (
                    <button key={o.id} onClick={() => setOpt(q.id, o.id)}
                      className="flex w-full items-center gap-3 rounded-xl border-2 p-3 text-right transition"
                      style={{ borderColor: sel ? BLUE : '#e5e7eb', background: sel ? '#0B6CB30F' : '#fff' }}>
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold"
                        style={{ background: sel ? BLUE : '#f3f4f6', color: sel ? '#fff' : '#374151' }}>{LETTERS[k] ?? k + 1}</span>
                      <span>{o.text}</span>
                    </button>
                  );
                })}
              </div>
            )}

            {q.type === 'tf' && (
              <div className="grid grid-cols-2 gap-3">
                {([['true', '✓ صح'], ['false', '✗ خطأ']] as const).map(([v, l]) => {
                  const sel = answers[q.id]?.text_answer === v;
                  return (
                    <button key={v} onClick={() => setTxt(q.id, v)} className="rounded-xl border-2 p-4 text-lg font-bold transition"
                      style={{ borderColor: sel ? BLUE : '#e5e7eb', background: sel ? BLUE : '#fff', color: sel ? '#fff' : '#374151' }}>{l}</button>
                  );
                })}
              </div>
            )}

            {q.type === 'essay' && (
              <div className="space-y-2">
                <textarea rows={7} className="w-full rounded-xl border-2 p-3 focus:outline-none select-text" style={{ borderColor: '#e5e7eb' }}
                  placeholder={isMakeup ? 'اكتب إجابتك بوضوح ومنهجية...' : 'اكتب إجابتك بأسلوبك... سنساعدك بعد التسليم في معرفة ما غطّيته وما فاتك.'}
                  value={answers[q.id]?.text_answer ?? ''} onChange={(e) => setTxt(q.id, e.target.value)} />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-gray-500">{(answers[q.id]?.text_answer ?? '').trim().split(/\s+/).filter(Boolean).length} كلمة</span>
                  {!isMakeup && (q.hints?.length ?? 0) > 0 && (
                    <button onClick={() => setHintOpen((h) => ({ ...h, [q.id]: !h[q.id] }))} className="rounded-lg border px-3 py-1 text-sm font-bold"
                      style={{ borderColor: AMBER, color: AMBER }}>💡 {hintOpen[q.id] ? 'إخفاء التلميح' : 'أعطني تلميحاً'}</button>
                  )}
                </div>
                {!isMakeup && hintOpen[q.id] && (
                  <div className="rounded-xl p-3 text-sm" style={{ background: '#fef3c7', color: '#78350f' }}>
                    <p className="mb-1 font-bold">إجابتك الكاملة تتضمن {q.hints?.length} عناصر، تبدأ بـ:</p>
                    <ol className="list-decimal space-y-0.5 pr-5">{q.hints?.map((h, i) => <li key={i}>{h} …</li>)}</ol>
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <button disabled={idx === 0} onClick={() => setIdx(idx - 1)} className="rounded-xl border px-4 py-2 font-bold disabled:opacity-40" style={{ borderColor: BLUE, color: BLUE }}>→ السابق</button>
          {idx < questions.length - 1
            ? <button onClick={() => setIdx(idx + 1)} className="rounded-xl px-5 py-2 font-bold text-white" style={{ background: BLUE }}>التالي ←</button>
            : <button onClick={() => setConfirmOpen(true)} className="rounded-xl px-5 py-2 font-bold text-white" style={{ background: GREEN }}>تسليم الإجابات ✔</button>}
        </div>

        <div className="rounded-2xl border bg-white p-3">
          <p className="mb-2 text-xs font-bold text-gray-500">تنقّل بين الأسئلة</p>
          <div className="flex flex-wrap gap-2">
            {questions.map((qq, i) => {
              const done = isAnswered(qq, answers[qq.id]);
              return (
                <button key={qq.id} onClick={() => setIdx(i)} className="h-9 w-9 rounded-full text-sm font-bold"
                  style={{ background: done ? GREEN : '#f3f4f6', color: done ? '#fff' : '#374151', outline: i === idx ? `3px solid ${BLUE}` : 'none' }}>{i + 1}</button>
              );
            })}
          </div>
          <button onClick={() => setConfirmOpen(true)} disabled={busy} className="mt-3 w-full rounded-xl py-2 font-bold text-white disabled:opacity-60" style={{ background: GREEN }}>
            {busy ? 'جارٍ التسليم...' : 'تسليم الإجابات'}
          </button>
        </div>

        {confirmOpen && (
          <div className="fixed inset-0 z-[110] flex items-center justify-center bg-black/60 p-4">
            <div dir="rtl" className="w-full max-w-md space-y-3 rounded-2xl bg-white p-5 shadow-2xl">
              <h3 className="text-xl font-bold" style={{ color: BLUE }}>هل أنت متأكد من التسليم؟</h3>
              <p>أجبت عن <b style={{ color: GREEN }}>{answeredCount}</b> من أصل <b>{questions.length}</b> سؤالاً
                {unanswered.length > 0 ? <>، وتركت <b style={{ color: RED }}>{unanswered.length}</b> بلا إجابة.</> : <>. أحسنت، أجبت عن الجميع! 🎉</>}</p>
              {isMakeup && <p className="text-xs font-bold text-amber-800">ملاحظة: لا يمكن تعديل الإجابات أو إعادة الاختبار التعويضي بعد التسليم.</p>}
              {unanswered.length > 0 && (
                <div>
                  <p className="mb-1 text-sm text-gray-600">اضغط رقم السؤال للعودة إليه:</p>
                  <div className="flex flex-wrap gap-2">
                    {unanswered.map(({ q: uq, i }) => (
                      <button key={uq.id} onClick={() => { setIdx(i); setConfirmOpen(false); }} className="h-9 w-9 rounded-full text-sm font-bold text-white" style={{ background: RED }}>{i + 1}</button>
                    ))}
                  </div>
                </div>
              )}
              <div className="flex gap-2 pt-1">
                <button onClick={() => setConfirmOpen(false)} className="flex-1 rounded-xl border py-2 font-bold" style={{ borderColor: BLUE, color: BLUE }}>العودة للمراجعة</button>
                <button onClick={() => void doSubmit()} className="flex-1 rounded-xl py-2 font-bold text-white" style={{ background: GREEN }}>نعم، سلّم الآن</button>
              </div>
            </div>
          </div>
        )}
      </div>
    );

    if (isMakeup) {
      return <div className="fixed inset-0 z-[100] overflow-y-auto bg-slate-50 p-4">{content}</div>;
    }
    return content;
  }

  /* ================= التقرير (للاختبار التدريبي فقط) ================= */
  if (phase === 'report' && active && review && stats) {
    const m = resultMsg(pct);
    const level = Math.min(review.attempt_no, 3);
    const C = 2 * Math.PI * 52;
    const shownItems = review.items.map((it, i) => ({ it, i })).filter(({ it }) =>
      filter === 'all' ? true : filter === 'essay' ? it.type === 'essay' : it.type !== 'essay' && it.is_correct !== true);
    return (
      <div dir="rtl" className={shell}>
        <button onClick={back} className="text-sm underline" style={{ color: BLUE }}>← رجوع للقائمة</button>

        <div className="rounded-3xl p-6 text-center text-white shadow-lg" style={{ background: `linear-gradient(135deg, ${BLUE}, ${GREEN})` }}>
          <p className="text-sm opacity-90">{active.title}</p>
          <div className="relative mx-auto my-4 h-40 w-40">
            <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90">
              <circle cx="60" cy="60" r="52" fill="none" stroke="rgba(255,255,255,.25)" strokeWidth="10" />
              <circle cx="60" cy="60" r="52" fill="none" stroke="#fff" strokeWidth="10" strokeLinecap="round"
                strokeDasharray={C} strokeDashoffset={C * (1 - ringPct / 100)} style={{ transition: 'stroke-dashoffset 1.2s ease-out' }} />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <span className="text-4xl font-extrabold">{pct}%</span>
              <span className="text-sm">{review.score} / {review.max_score}</span>
            </div>
          </div>
          <p className="text-3xl">{m.icon}</p>
          <h2 className="mt-1 text-xl font-bold">{m.t}</h2>
          <p className="mt-1 text-sm opacity-95">{m.s}</p>
          <p className="mt-3 text-xs opacity-80">المحاولة رقم {review.attempt_no}{elapsed !== null ? ` • الزمن ${Math.floor(elapsed / 60)} د ${elapsed % 60} ث` : ''} • للمراجعة الشخصية فقط</p>
        </div>

        <div className="grid grid-cols-3 gap-3 text-center">
          <div className="rounded-2xl border bg-white p-3"><p className="text-2xl font-extrabold" style={{ color: GREEN }}>{stats.ok}</p><p className="text-xs text-gray-600">إجابة صحيحة</p></div>
          <div className="rounded-2xl border bg-white p-3"><p className="text-2xl font-extrabold" style={{ color: RED }}>{stats.wrong}</p><p className="text-xs text-gray-600">إجابة خاطئة</p></div>
          <div className="rounded-2xl border bg-white p-3"><p className="text-2xl font-extrabold" style={{ color: AMBER }}>{stats.un}</p><p className="text-xs text-gray-600">لم تُجب</p></div>
        </div>

        {stats.essays > 0 && (
          <div className="rounded-2xl border bg-white p-4">
            <p className="font-bold" style={{ color: BLUE }}>✍️ الأسئلة المقالية ({stats.essays}) — للتدرب ولا تدخل في الدرجة</p>
            <p className="mt-1 text-sm text-gray-600">غطّيت تقريباً <b style={{ color: GREEN }}>{stats.eCov}</b> من <b>{stats.eTot}</b> عنصراً من عناصر الإجابات النموذجية. افتح كل سؤال لترى ما فاتك.</p>
          </div>
        )}

        {stats.refs.length > 0 && (
          <div className="rounded-2xl p-4" style={{ background: '#0B6CB30F' }}>
            <p className="font-bold" style={{ color: BLUE }}>📚 راجع في المقرر:</p>
            <div className="mt-2 flex flex-wrap gap-2">{stats.refs.map((r) => <span key={r} className="rounded-full bg-white px-3 py-1 text-sm font-semibold" style={{ color: BLUE }}>{r}</span>)}</div>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {([['all', 'كل الأسئلة'], ['wrong', 'ما أخطأت فيه'], ['essay', 'المقالي']] as const).map(([k, l]) => (
            <button key={k} onClick={() => setFilter(k)} className="rounded-full px-4 py-1.5 text-sm font-bold"
              style={{ background: filter === k ? BLUE : '#fff', color: filter === k ? '#fff' : BLUE, border: `1px solid ${BLUE}` }}>{l}</button>
          ))}
        </div>
        {shownItems.length === 0 && <p className="rounded-xl bg-green-50 p-4 text-center font-bold" style={{ color: GREEN }}>🎉 لا شيء هنا، أحسنت!</p>}

        {shownItems.map(({ it, i }) => {
          const none = it.type === 'tf' ? !it.text_answer : it.type === 'mcq' ? !it.chosen_option_id : false;
          const border = it.type === 'essay' ? BLUE : it.is_correct ? GREEN : none ? AMBER : RED;
          return (
            <div key={it.id} className="space-y-3 rounded-2xl border-2 bg-white p-4" style={{ borderColor: border }}>
              <div className="flex items-start justify-between gap-2">
                <p className="whitespace-pre-wrap font-semibold leading-7">{i + 1}. {it.text}</p>
                <span className="shrink-0 rounded-full px-2 py-0.5 text-xs font-bold text-white" style={{ background: border }}>
                  {it.type === 'essay' ? 'مقالي' : it.is_correct ? 'صحيح ✓' : none ? 'لم تُجب' : 'خطأ ✗'}
                </span>
              </div>

              {it.type === 'mcq' && it.options.map((o, k) => {
                const right = o.id === it.correct_option_id;
                const wrong = o.id === it.chosen_option_id && !right;
                return (
                  <div key={o.id} className="flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm"
                    style={right ? { borderColor: GREEN, background: '#198B4815' } : wrong ? { borderColor: RED, background: '#dc262612' } : {}}>
                    <b>{LETTERS[k] ?? k + 1})</b><span className="flex-1">{o.text}</span>
                    {right && <span style={{ color: GREEN }}>✓ الصحيحة</span>}
                    {o.id === it.chosen_option_id && <span className="text-xs" style={{ color: wrong ? RED : GREEN }}>إجابتك</span>}
                  </div>
                );
              })}

              {it.type === 'tf' && (['true', 'false'] as const).map((v) => {
                const right = String(it.correct_tf) === v;
                const wrong = it.text_answer === v && !right;
                return (
                  <div key={v} className="flex items-center gap-2 rounded-lg border px-3 py-1.5 text-sm"
                    style={right ? { borderColor: GREEN, background: '#198B4815' } : wrong ? { borderColor: RED, background: '#dc262612' } : {}}>
                    <span className="flex-1">{v === 'true' ? 'صح' : 'خطأ'}</span>
                    {right && <span style={{ color: GREEN }}>✓ الصحيحة</span>}
                    {it.text_answer === v && <span className="text-xs" style={{ color: wrong ? RED : GREEN }}>إجابتك</span>}
                  </div>
                );
              })}

              {it.type !== 'essay' && it.model_answer && (
                <p className="rounded-lg p-2 text-sm" style={{ background: '#0B6CB30F', color: '#075985' }}>📖 {it.model_answer}</p>
              )}
              {it.type === 'essay' && <EssayReview item={it} level={level} />}
            </div>
          );
        })}

        <button disabled={busy || !online} onClick={retake} className="w-full rounded-2xl py-3 text-lg font-bold text-white disabled:opacity-50" style={{ background: BLUE }}>
          {online ? '🔄 إعادة المحاولة وتحسين نتيجتي' : '🔄 إعادة المحاولة (يتطلب اتصالًا بالإنترنت)'}
        </button>
      </div>
    );
  }

  return <div dir="rtl" className="p-6 text-gray-500">جارٍ التحميل...</div>;
}