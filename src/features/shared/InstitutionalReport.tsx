import type React from 'react'
import { useEffect, useRef } from 'react'
// خط Cairo محلي (نفس أصل التطبيق) ليُضمَّن داخل صورة التصدير ويطابق الشاشة تمامًا
import '@fontsource/cairo/400.css'
import '@fontsource/cairo/700.css'
import '@fontsource/cairo/800.css'

interface WeekMeta { id: string; number: number; title: string }
interface WeekData {
  week_number: number
  score: number | null
  possible: number
  percent: number | null
  status: string | null
  attendance: string | null
}
interface StudentRow {
  id: string
  full_name: string
  student_no: string | null
  weeks: WeekData[]
  total_score: number
  total_possible: number
  percent: number | null
  attendance_present: number
  attendance_excused: number
}

export interface InstitutionalSnapshot {
  from_week: number
  to_week: number
  weeks: WeekMeta[]
  students: StudentRow[]
  total_students: number
  generated_at: string
}

export type ReportMode = 'grades' | 'attendance'

interface Props {
  snapshot: InstitutionalSnapshot
  generatedAt: string
  mode: ReportMode
}

const C = {
  blue: '#0B6CB3',
  blueSoft: '#E6F2FA',
  cyan: '#49CEF3',
  cyanSoft: '#E8F8FD',
  green: '#198B48',
  greenSoft: '#E8F5ED',
  red: '#D74050',
  redSoft: '#FBEAEC',
  ink: '#123A2E',
  gray: '#4B5D63',
  line: '#D6E4EC',
  lineSoft: '#EEF3F6',
  paper: '#F7FBFD',
  mute: '#B9C6CC',
}

const TEACHER = 'د. محمد إسماعيل'

function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('ar-SA-u-nu-latn', {
      year: 'numeric', month: 'long', day: 'numeric',
    })
  } catch { return '—' }
}

function pctColor(p: number | null): string {
  if (p === null) return C.mute
  return p >= 70 ? C.green : p >= 50 ? C.blue : C.red
}

function round1(n: number): number {
  return Math.round(n * 10) / 10
}

export default function InstitutionalReport({ snapshot, generatedAt, mode }: Props) {
  const { weeks, students, from_week, to_week, total_students } = snapshot
  const weeksCount = weeks.length

  // الطباعة عبر iframe معزول يحتوي التقرير وحده، بعيدًا عن أي CSS أو مودال في التطبيق.
  // أثناء عرض هذا المكوّن نستبدل window.print بنسخة تطبع الـ iframe، ثم نعيدها عند الإغلاق.
  const rootRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const originalPrint = window.print.bind(window)

    const printIsolated = () => {
      const el = rootRef.current
      if (!el) { originalPrint(); return }

      const iframe = document.createElement('iframe')
      iframe.setAttribute('aria-hidden', 'true')
      const isLand = el.getAttribute('data-landscape') === '1'
      iframe.style.cssText =
        'position:fixed;right:0;bottom:0;width:' + (isLand ? '297mm' : '210mm') + ';height:' + (isLand ? '210mm' : '297mm') + ';border:0;opacity:0;pointer-events:none;'
      iframe.srcdoc =
        '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8">' +
        '<style>@page{size:A4 ' + (isLand ? 'landscape' : 'portrait') + ';margin:0}html,body{margin:0;padding:0;background:#fff}</style>' +
        '</head><body>' + el.outerHTML + '</body></html>'

      iframe.onload = async () => {
        const w = iframe.contentWindow
        const d = iframe.contentDocument
        if (!w || !d) { iframe.remove(); return }
        try { await d.fonts.ready } catch { /* تجاهل */ }
        await Promise.all(
          Array.from(d.images).map((img) =>
            img.complete
              ? Promise.resolve()
              : new Promise<void>((res) => { img.onload = () => res(); img.onerror = () => res() }),
          ),
        )
        await new Promise((r) => setTimeout(r, 400)) // مهلة قصيرة لتحميل خط Cairo
        w.focus()
        w.print()
        setTimeout(() => iframe.remove(), 60000)
      }
      document.body.appendChild(iframe)
    }

    // توليد PDF مباشر (صفحة A4 دقيقة) دون المرور بتقسيم المتصفح للصفحات
    const exportPdf = async () => {
      const el = rootRef.current
      if (!el) throw new Error('no element')
      const [{ toJpeg }, { jsPDF }] = await Promise.all([
        import('html-to-image'),
        import('jspdf'),
      ])
      try {
        await Promise.all([
          document.fonts.load('400 12px Cairo', 'أب1'),
          document.fonts.load('700 12px Cairo', 'أب1'),
          document.fonts.load('800 12px Cairo', 'أب1'),
        ])
        await document.fonts.ready
      } catch { /* تجاهل */ }
      // المتصفح نفسه يرسم التقرير (نفس ما تراه على الشاشة تمامًا)، دون أي تعديل على التنسيق
      const opts = {
        pixelRatio: 3, quality: 0.98, backgroundColor: '#ffffff', cacheBust: true,
      }
      // تحديد الاتجاه تلقائيًا: أفقي (Landscape) عند كثرة الأعمدة أو الأسابيع، وعمودي (Portrait) عند قلتها
      const thCount = el.querySelectorAll('table thead th').length
      const weekSpan = Math.abs(to_week - from_week) + 1
      const isLandscape = thCount >= 9 || weekSpan >= 7

      // نلغي هامش التوسيط (auto) مؤقتًا، ونضبط العرض لمقاس A4 أفقي عند الحاجة
      const prevMargin = el.style.margin
      const prevWidth = el.style.width
      const prevMaxWidth = el.style.maxWidth
      el.style.margin = '0'
      if (isLandscape) {
        el.style.width = '1123px'
        el.style.maxWidth = '1123px'
      }
      let img: string
      try {
        await toJpeg(el, opts) // تسخين: أول استدعاء قد لا يحمّل الخطوط والصور بعد
        img = await toJpeg(el, opts)
      } finally {
        el.style.margin = prevMargin
        el.style.width = prevWidth
        el.style.maxWidth = prevMaxWidth
      }
      const probe = new Image()
      probe.src = img
      await probe.decode()
      const pdf = new jsPDF({ orientation: isLandscape ? 'landscape' : 'portrait', unit: 'mm', format: 'a4' })
      const pageW = isLandscape ? 297 : 210
      const pageH = isLandscape ? 210 : 297
      const imgH = (probe.height * pageW) / probe.width
      if (imgH > pageH && imgH <= pageH * 1.12) {
        // زيادة طفيفة: نصغّر قليلًا ليبقى التقرير في صفحة واحدة
        const w = (pageW * pageH) / imgH
        pdf.addImage(img, 'JPEG', (pageW - w) / 2, 0, w, pageH)
      } else {
        pdf.addImage(img, 'JPEG', 0, 0, pageW, imgH)
        let left = imgH - pageH
        let pos = 0
        while (left > 1) {
          pos -= pageH
          pdf.addPage()
          pdf.addImage(img, 'JPEG', 0, pos, pageW, imgH)
          left -= pageH
        }
      }
      pdf.save(`institutional-report-weeks-${from_week}-${to_week}.pdf`)
    }

    window.print = () => {
      exportPdf().catch((err: unknown) => {
        console.error('PDF export failed:', err)
        const msg = err instanceof Error ? err.message : String(err)
        alert('تعذّر توليد ملف PDF:\n' + msg + '\n\nسيتم فتح نافذة الطباعة بدلًا منه.')
        printIsolated()
      })
    }
    return () => { window.print = originalPrint }
  }, [from_week, to_week])

  // حسابات النتائج
  const graded = students.filter((s) => s.percent !== null)
  const classAvg = graded.length === 0 ? 0
    : Math.round(graded.reduce((t, s) => t + (s.percent ?? 0), 0) / graded.length)
  const topPercent = graded.length === 0 ? 0
    : Math.max(...graded.map((s) => s.percent ?? 0))
  const lowPercent = graded.length === 0 ? 0
    : Math.min(...graded.map((s) => s.percent ?? 0))

  // الترتيب
  const ranked = [...students].sort((a, b) => {
    if (a.percent === null && b.percent === null) return 0
    if (a.percent === null) return 1
    if (b.percent === null) return -1
    return (b.percent ?? 0) - (a.percent ?? 0)
  })
  const rankMap: Record<string, number> = {}
  ranked.forEach((s, i) => { rankMap[s.id] = i + 1 })

  // الحضور
  const totalAttPossible = students.length * weeksCount
  const totalAttPresent = students.reduce((t, s) => t + s.attendance_present, 0)
  const classAttPercent = totalAttPossible === 0 ? 0
    : Math.round((totalAttPresent / totalAttPossible) * 100)

  const isGrades = mode === 'grades'
  const isAtt = mode === 'attendance'

  const titleLine = isGrades
    ? 'التقرير المؤسسي — كشف النتائج'
    : 'التقرير المؤسسي — كشف الحضور والغياب'

  return (
    <div
      ref={rootRef}
      dir="rtl"
      className="print-area" data-landscape={isAtt ? "1" : "0"}
      style={{
        width: isAtt ? '297mm' : '210mm',
        minHeight: isAtt ? '210mm' : '297mm',
        background: 'white',
        color: C.ink,
        fontFamily: '"Cairo", "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif',
        fontSize: '11px',
        lineHeight: 1.5,
        boxSizing: 'border-box',
        margin: '0 auto',
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        WebkitPrintColorAdjust: 'exact',
        printColorAdjust: 'exact',
        pageBreakInside: 'avoid',
        breakInside: 'avoid',
      }}
    >
      <style>{`
        .print-area, .print-area * { font-family: "Cairo", "IBM Plex Sans Arabic", "Segoe UI", Tahoma, sans-serif; }
        @page { size: A4 ${isAtt ? 'landscape' : 'portrait'}; margin: 0; }
        @media print {
          html, body { margin: 0 !important; padding: 0 !important; background: white !important; height: auto !important; overflow: visible !important; }
          .print-area {
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
            position: static !important;
            width: ${isAtt ? '297mm' : '210mm'} !important;
            margin: 0 auto !important;
            box-shadow: none !important;
            border: none !important;
          }
        }
      `}</style>

      {/* شريط الهوية العلوي */}
      <div style={{ height: '6px', background: `linear-gradient(to left, ${C.blue}, ${C.cyan} 55%, ${C.green})` }} />

      <div style={{ padding: '8mm 10mm', display: 'flex', flexDirection: 'column', flex: 1 }}>
        {/* ============ الترويسة ============ */}
        <header style={{ display: 'flex', alignItems: 'center', gap: '12px', paddingBottom: '10px', borderBottom: `2px solid ${C.blue}` }}>
          <img src="/UST.png" alt="شعار الجامعة" style={{ width: '70px', height: '70px', objectFit: 'contain' }} />
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '20px', fontWeight: 800, color: C.blue }}>جامعة العلوم والتكنولوجيا</div>
            <div style={{ fontSize: '13px', fontWeight: 700, color: C.ink }}>كلية العلوم الإدارية والإنسانية</div>
            <div style={{ fontSize: '13px', fontWeight: 700, color: C.gray }}>قسم الشريعة والقانون</div>
            <div style={{ fontSize: '14px', fontWeight: 800, color: isGrades ? C.blue : C.green, marginTop: '3px' }}>
              {titleLine} — فقه المعاملات (1)
            </div>
          </div>
          <div style={{ textAlign: 'left', fontSize: '11px', color: C.gray, lineHeight: 1.6 }}>
            <div style={{ fontSize: '12px', fontWeight: 800, color: C.blue }}>الأسابيع: {from_week}–{to_week}</div>
            <div>عدد الأسابيع: {weeksCount}</div>
            <div style={{ marginTop: '2px' }}>{fmtDate(generatedAt)}</div>
            <div style={{ marginTop: '2px' }}>1448هـ — 2026م</div>
          </div>
        </header>

        {/* ============ الملخص ============ */}
        <section style={{ marginTop: '10px' }}>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: '6px' }}>
            <SummaryCard label="عدد الطلاب" value={String(total_students)} tone="primary" />
            {isGrades && (
              <>
                <SummaryCard label="متوسط النتائج" value={`${classAvg}%`} tone={classAvg >= 70 ? 'success' : classAvg >= 50 ? 'info' : 'error'} />
                <SummaryCard label="أعلى نتيجة" value={graded.length > 0 ? `${topPercent}%` : '—'} tone="success" />
                <SummaryCard label="أدنى نتيجة" value={graded.length > 0 ? `${lowPercent}%` : '—'} tone={lowPercent < 50 ? 'error' : 'info'} />
              </>
            )}
            {isAtt && (
              <>
                <SummaryCard label="متوسط الحضور" value={`${classAttPercent}%`} tone={classAttPercent >= 80 ? 'success' : classAttPercent >= 60 ? 'info' : 'error'} />
                <SummaryCard label="إجمالي الحضور" value={`${totalAttPresent} / ${totalAttPossible}`} tone="success" />
                <SummaryCard label="إجمالي الغياب" value={String(totalAttPossible - totalAttPresent)} tone={classAttPercent >= 80 ? 'ink' : 'error'} />
              </>
            )}
          </div>
        </section>

        {/* ============ جدول النتائج ============ */}
        {isGrades && (
          <section style={{ marginTop: '14px' }}>
            <SectionTitle>📊 كشف النتائج</SectionTitle>
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={{ ...thCell, width: '24px', padding: '5px 2px', textAlign: 'center' }}>#</th>
                  <th style={{ ...thCell, width: '1%', whiteSpace: 'nowrap', paddingLeft: '14px' }}>الطالب</th>
                  {weeks.map((w) => (
                    <th key={w.id} style={{ ...thCell, width: '36px', textAlign: 'center' }}>أ{w.number}</th>
                  ))}
                  <th style={{ ...thCell, width: '76px', textAlign: 'center', whiteSpace: 'nowrap' }}>المجموع</th>
                  <th style={{ ...thCell, width: '44px', padding: '5px 3px', textAlign: 'center' }}>النسبة</th>
                  <th style={{ ...thCell, width: '44px', textAlign: 'center' }}>الترتيب</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s, idx) => {
                  const prev = idx > 0 ? students[idx - 1] : null
                  const sameRankAsPrev = prev && prev.percent !== null && s.percent === prev.percent
                  const rank = rankMap[s.id]
                  const total1 = round1(s.total_score)
                  return (
                    <tr key={s.id} style={{ background: idx % 2 === 1 ? C.paper : 'white' }}>
                      <td style={{ ...tdCell, padding: '5px 2px', textAlign: 'center', fontWeight: 700 }}>{idx + 1}</td>
                      <td style={{ ...tdCell, width: '1%', fontWeight: 700, whiteSpace: 'nowrap', paddingLeft: '14px' }}>{s.full_name}</td>
                      {s.weeks.map((wd, i) => {
                        const hasScore = wd.status === 'graded' && wd.score !== null
                        return (
                          <td key={i} style={{ ...tdCell, textAlign: 'center', fontWeight: 700, color: hasScore ? pctColor(wd.percent) : C.mute }}>
                            {hasScore ? round1(wd.score ?? 0) : '—'}
                          </td>
                        )
                      })}
                      <td style={{ ...tdCell, textAlign: 'center', fontWeight: 800, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }} dir="ltr">
                        {s.total_possible > 0 ? `${total1} / ${s.total_possible}` : '—'}
                      </td>
                      <td style={{ ...tdCell, textAlign: 'center', fontWeight: 800, color: pctColor(s.percent) }}>
                        {s.percent !== null ? `${s.percent}%` : '—'}
                      </td>
                      <td style={{ ...tdCell, textAlign: 'center', fontWeight: 800, color: C.blue }}>
                        {s.percent !== null ? (sameRankAsPrev ? `=${rank}` : `#${rank}`) : '—'}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </section>
        )}

        {/* ============ جدول الحضور ============ */}
        {isAtt && (
          <section style={{ marginTop: '14px' }}>
            <SectionTitle>📋 كشف الحضور والغياب</SectionTitle>
            <table style={tableStyle}>
              <thead>
                <tr>
                  <th style={{ ...thCell, width: '24px', padding: '5px 2px', textAlign: 'center' }}>#</th>
                  <th style={{ ...thCell, width: '1%', whiteSpace: 'nowrap', paddingLeft: '14px' }}>الطالب</th>
                  {weeks.map((w) => (
                    <th key={w.id} style={{ ...thCell, padding: '5px 2px', textAlign: 'center' }}>أ{w.number}</th>
                  ))}
                  <th style={{ ...thCell, width: '56px', padding: '5px 3px', textAlign: 'center', whiteSpace: 'nowrap' }}>الحضور</th>
                  <th style={{ ...thCell, width: '44px', padding: '5px 3px', textAlign: 'center' }}>النسبة</th>
                </tr>
              </thead>
              <tbody>
                {students.map((s, idx) => {
                  const presentPercent = weeksCount > 0
                    ? Math.round((s.attendance_present / weeksCount) * 100)
                    : 0
                  const noData = s.weeks.every((w) => w.attendance === null)
                  return (
                    <tr key={s.id} style={{ background: idx % 2 === 1 ? C.paper : 'white' }}>
                      <td style={{ ...tdCell, padding: '5px 2px', textAlign: 'center', fontWeight: 700 }}>{idx + 1}</td>
                      <td style={{ ...tdCell, width: '1%', fontWeight: 700, whiteSpace: 'nowrap', paddingLeft: '14px' }}>{s.full_name}</td>
                      {s.weeks.map((wd, i) => {
                        const st = wd.attendance
                        const color = st === 'present' ? C.green : st === 'absent' ? C.red : st === 'excused' ? C.blue : C.mute
                        const label = st === 'present' ? '✓' : st === 'absent' ? '✗' : st === 'excused' ? 'ع' : '—'
                        return (
                          <td key={i} style={{ ...tdCell, padding: '5px 2px', textAlign: 'center', fontWeight: 800, color }}>
                            {label}
                          </td>
                        )
                      })}
                      <td style={{ ...tdCell, textAlign: 'center', fontWeight: 800, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }} dir="ltr">
                        {noData ? '—' : `${s.attendance_present} / ${weeksCount}`}
                      </td>
                      <td style={{ ...tdCell, textAlign: 'center', fontWeight: 800, color: noData ? C.mute : presentPercent >= 80 ? C.green : presentPercent >= 60 ? C.blue : C.red }}>
                        {noData ? '—' : `${presentPercent}%`}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>

            <div style={{ marginTop: '8px', marginBottom: '14px', paddingBottom: '4px', display: 'flex', gap: '16px', fontSize: '10px', lineHeight: 1.8, color: C.gray }}>
              <span><b style={{ color: C.green }}>✓</b> حاضر</span>
              <span><b style={{ color: C.red }}>✗</b> غائب</span>
              <span><b style={{ color: C.blue }}>ع</b> معذور (يُحسب غائبًا في عمود الحضور)</span>
            </div>
          </section>
        )}

        {/* ============ التذييل ============ */}
        <footer style={{ marginTop: 'auto', paddingTop: '10px', borderTop: `2px solid ${C.blue}` }}>
          <div style={{ display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: '20px' }}>
            <div style={{ fontSize: '11px', color: C.gray, lineHeight: 1.8 }}>
              <div><b style={{ color: C.blue }}>مدرس المقرر:</b> <b>{TEACHER}</b></div>
              <div><b style={{ color: C.blue }}>تاريخ الإصدار:</b> {fmtDate(generatedAt)}</div>
              <div><b style={{ color: C.blue }}>العام الدراسي:</b> 1448هـ — 2026م</div>
            </div>
            <div style={{ width: '240px', display: 'flex', flexDirection: 'column', alignItems: 'center' }}>
              <img
                src="/signature.png"
                alt="توقيع المدرس"
                style={{
                  height: '72px', width: 'auto', maxWidth: '240px',
                  display: 'block', opacity: 0.92, marginBottom: '2px',
                }}
              />
              <div style={{ width: '220px', borderTop: `1.5px solid ${C.blue}`, paddingTop: '2px', textAlign: 'center', fontSize: '11px', fontWeight: 700, color: C.blue }}>
                {TEACHER}
              </div>
            </div>
          </div>
        </footer>
      </div>

      <div style={{ height: '4px', background: `linear-gradient(to left, ${C.green}, ${C.cyan} 45%, ${C.blue})` }} />
    </div>
  )
}

/* ============ مكونات وأنماط ============ */
function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 style={{
      margin: '0 0 6px', fontSize: '14px', fontWeight: 800, color: C.blue,
      display: 'flex', alignItems: 'center', gap: '8px',
    }}>
      <span style={{ width: '4px', height: '14px', borderRadius: '2px', background: C.blue, display: 'inline-block' }} />
      {children}
      <span style={{ flex: 1, height: '1px', background: C.line }} />
    </h2>
  )
}

function SummaryCard({ label, value, tone, hint }: { label: string; value: string; tone: 'primary' | 'success' | 'info' | 'error' | 'ink'; hint?: string }) {
  const tones: Record<string, { soft: string; accent: string; text: string }> = {
    primary: { soft: C.blueSoft, accent: C.blue, text: C.blue },
    success: { soft: C.greenSoft, accent: C.green, text: C.green },
    info:    { soft: C.cyanSoft, accent: C.cyan, text: C.blue },
    error:   { soft: C.redSoft, accent: C.red, text: C.red },
    ink:     { soft: C.paper, accent: C.gray, text: C.ink },
  }
  const t = tones[tone]
  return (
    <div style={{
      display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '8px 10px',
      background: `linear-gradient(135deg, #FFFFFF 0%, ${t.soft} 100%)`,
      border: `1px solid ${C.line}`, borderTop: `3px solid ${t.accent}`, borderRadius: '8px',
      boxShadow: '0 1px 2px rgba(11,108,179,0.10)',
    }}>
      <div style={{ flex: 1, textAlign: 'center' }}>
        <div style={{ fontSize: '10px', color: C.gray, fontWeight: 700, lineHeight: 1.4 }}>
          {label}
          {hint && <span style={{ fontSize: '8.5px', fontWeight: 500, marginRight: '3px' }}>{hint}</span>}
        </div>
        <div style={{ fontSize: '18px', fontWeight: 800, color: t.text, lineHeight: 1.3, fontVariantNumeric: 'tabular-nums' }}>
          {value}
        </div>
      </div>
    </div>
  )
}

const tableStyle: React.CSSProperties = {
  width: '100%',
  borderCollapse: 'collapse',
  border: `1px solid ${C.line}`,
  fontSize: '11px',
  background: 'white',
}

const thCell: React.CSSProperties = {
  padding: '5px 6px',
  background: C.blueSoft,
  color: C.blue,
  fontWeight: 800,
  textAlign: 'right',
  borderBottom: `2px solid ${C.blue}`,
  borderLeft: `1px solid ${C.lineSoft}`,
  fontSize: '10.5px',
}

const tdCell: React.CSSProperties = {
  padding: '4px 6px',
  borderBottom: `1px solid ${C.line}`,
  borderLeft: `1px solid ${C.lineSoft}`,
  fontSize: '11px',
  lineHeight: 1.4,
}
