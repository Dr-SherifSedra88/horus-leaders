import { useCallback, useEffect, useMemo, useState } from 'react'
import { FileSpreadsheet, FileText, RefreshCw } from 'lucide-react'
import { supabase } from './supabase'

type Cohort = { id: string; name: string; year: number }
type Session = { id: string; cohort_id: string; title: string; starts_at: string; ends_at: string | null }
type Trainee = { id: string; full_name: string }
type Attendance = { session_id: string; trainee_id: string; status: string; late_minutes: number | null; excuse_reason: string | null; excuse_emergency: boolean | null; recorded_at: string | null; arrival_at: string | null; checkin_at: string | null }
type Detail = { traineeId: string; trainee: string; sessionId: string; session: string; date: string; status: string; late: number; excuseType: string; excuseReason: string; recordedAt: string; arrivalAt: string }
type Summary = { traineeId: string; trainee: string; present: number; late: number; absent: number; excused: number; pending: number; annualAbsences: number; lateMinutes: number; decided: number; attendanceRate: number }

const statusNames: Record<string, string> = {
  present: 'حاضر', late: 'حاضر', absent: 'غائب بدون عذر', excused: 'غائب بعذر',
  pending_checkin: 'وصول بانتظار الاعتماد', pending_excuse: 'عذر بانتظار المراجعة'
}
const escapeXml = (value: unknown) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const dateText = (value: string | null | undefined) => value ? new Date(value).toLocaleDateString('ar-EG') : '—'
const dateTimeText = (value: string | null | undefined) => value ? new Date(value).toLocaleString('ar-EG') : '—'

function makeWorksheet(name: string, rows: (string | number)[][]) {
  const body = rows.map(row => '<Row>' + row.map(value => {
    const type = typeof value === 'number' ? 'Number' : 'String'
    return '<Cell><Data ss:Type="' + type + '">' + escapeXml(value) + '</Data></Cell>'
  }).join('') + '</Row>').join('')
  return '<Worksheet ss:Name="' + escapeXml(name) + '"><Table>' + body + '</Table></Worksheet>'
}

export default function AttendanceReports() {
  const [cohorts, setCohorts] = useState<Cohort[]>([])
  const [cohortId, setCohortId] = useState('')
  const [from, setFrom] = useState('')
  const [to, setTo] = useState('')
  // null means all trainees; an empty array means none; otherwise only checked trainees are included.
  const [selectedTraineeIds, setSelectedTraineeIds] = useState<string[] | null>(null)
  const [sessions, setSessions] = useState<Session[]>([])
  const [summaries, setSummaries] = useState<Summary[]>([])
  const [details, setDetails] = useState<Detail[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)
  const [showLectureDetailsInPdf, setShowLectureDetailsInPdf] = useState(false)

  useEffect(() => {
    let active = true
    async function loadCohorts() {
      if (!supabase) return
      const { data, error: queryError } = await supabase.from('cohorts').select('id,name,year').order('year', { ascending: false })
      if (!active) return
      if (queryError) setError('تعذر تحميل الدفعات: ' + queryError.message)
      const rows = (data ?? []) as Cohort[]
      setCohorts(rows)
      setCohortId(current => current || rows[0]?.id || '')
    }
    void loadCohorts()
    return () => { active = false }
  }, [])

  const selectedCohort = cohorts.find(row => row.id === cohortId)

  const loadReport = useCallback(async () => {
    if (!supabase || !cohortId) return
    setLoading(true); setError(''); setLoaded(false)
    const { data: sessionData, error: sessionError } = await supabase.from('sessions')
      .select('id,cohort_id,title,starts_at,ends_at').eq('cohort_id', cohortId).order('starts_at', { ascending: true })
    if (sessionError) { setError('تعذر تحميل اللقاءات: ' + sessionError.message); setLoading(false); return }
    const allSessions = (sessionData ?? []) as Session[]
    const filteredSessions = allSessions.filter(row => {
      const day = row.starts_at.slice(0, 10)
      return (!from || day >= from) && (!to || day <= to)
    })
    setSessions(filteredSessions)
    if (!filteredSessions.length) {
      setSummaries([]); setDetails([]); setLoaded(true); setLoading(false); return
    }
    const { data: enrollmentData, error: enrollmentError } = await supabase.from('enrollments').select('trainee_id').eq('cohort_id', cohortId)
    if (enrollmentError) { setError('تعذر تحميل المتدربين: ' + enrollmentError.message); setLoading(false); return }
    const ids = [...new Set((enrollmentData ?? []).map(row => row.trainee_id as string))]
    if (!ids.length) { setSummaries([]); setDetails([]); setLoaded(true); setLoading(false); return }
    const [{ data: profileData, error: profileError }, { data: attendanceData, error: attendanceError }] = await Promise.all([
      supabase.from('profiles').select('id,full_name').in('id', ids).eq('role', 'trainee'),
      supabase.from('attendance').select('session_id,trainee_id,status,late_minutes,excuse_reason,excuse_emergency,recorded_at,arrival_at,checkin_at').in('session_id', allSessions.map(row => row.id))
    ])
    if (profileError || attendanceError) {
      setError('تعذر تحميل بيانات التقرير: ' + (profileError?.message || attendanceError?.message))
      setLoading(false); return
    }
    const trainees = (profileData ?? []) as Trainee[]
    const records = (attendanceData ?? []) as Attendance[]
    const profileMap = new Map(trainees.map(row => [row.id, row.full_name || 'متدرب بدون اسم']))
    const recordMap = new Map(records.map(row => [row.session_id + ':' + row.trainee_id, row]))
    const detailRows: Detail[] = []
    const summaryRows: Summary[] = trainees.map(person => ({
      traineeId: person.id, trainee: person.full_name || 'متدرب بدون اسم',
      present: 0, late: 0, absent: 0, excused: 0, pending: 0, annualAbsences: 0, lateMinutes: 0, decided: 0, attendanceRate: 0
    }))
    const summaryMap = new Map(summaryRows.map(row => [row.traineeId, row]))
    for (const session of filteredSessions) {
      for (const trainee of trainees) {
        const record = recordMap.get(session.id + ':' + trainee.id)
        const status = record?.status || 'pending'
        const summary = summaryMap.get(trainee.id)!
        if (status === 'present') { summary.present++; summary.decided++ }
        else if (status === 'late') { summary.present++; summary.late++; summary.decided++; summary.lateMinutes += Math.max(0, Number(record?.late_minutes || 0)) }
        else if (status === 'absent') { summary.absent++; summary.decided++ }
        else if (status === 'excused') { summary.excused++; summary.decided++ }
        else summary.pending++
        detailRows.push({
          traineeId: trainee.id, trainee: profileMap.get(trainee.id) || 'متدرب بدون اسم',
          sessionId: session.id, session: session.title, date: dateText(session.starts_at),
          status: status === 'pending' ? 'لم يسجل - Pending' : statusNames[status] || status,
          late: record?.late_minutes || 0,
          excuseType: record?.excuse_emergency ? 'ظرف طارئ' : (record?.excuse_reason || status === 'excused') ? 'بلاغ عادي / عذر' : '—',
          excuseReason: record?.excuse_reason || '—',
          recordedAt: dateTimeText(record?.recorded_at),
          arrivalAt: dateTimeText(record?.arrival_at || record?.checkin_at)
        })
      }
    }
    const annualAbsenceCounts = new Map<string, number>()
    for (const record of records) {
      if (record.status === 'absent' || record.status === 'excused') annualAbsenceCounts.set(record.trainee_id, (annualAbsenceCounts.get(record.trainee_id) || 0) + 1)
    }
    summaryRows.forEach(row => {
      row.attendanceRate = row.decided ? Math.round((row.present / row.decided) * 1000) / 10 : 0
      row.annualAbsences = annualAbsenceCounts.get(row.traineeId) || 0
    })
    setSummaries(summaryRows.sort((a, b) => a.trainee.localeCompare(b.trainee, 'ar')))
    setDetails(detailRows)
    setLoaded(true); setLoading(false)
  }, [cohortId, from, to])

  useEffect(() => { if (cohortId) void loadReport() }, [cohortId, loadReport])

  const reportSummaries = useMemo(() => selectedTraineeIds === null ? summaries : summaries.filter(row => selectedTraineeIds.includes(row.traineeId)), [summaries, selectedTraineeIds])
  const reportDetails = useMemo(() => selectedTraineeIds === null ? details : details.filter(row => selectedTraineeIds.includes(row.traineeId)), [details, selectedTraineeIds])

  const totals = useMemo(() => reportSummaries.reduce((acc, row) => ({
    present: acc.present + row.present, late: acc.late + row.late, absent: acc.absent + row.absent,
    excused: acc.excused + row.excused, pending: acc.pending + row.pending, lateMinutes: acc.lateMinutes + row.lateMinutes
  }), { present: 0, late: 0, absent: 0, excused: 0, pending: 0, lateMinutes: 0 }), [reportSummaries])

  function exportExcel() {
    const summary = [
      ['تقرير الحضور والغياب - مجموعة حورس البحرية'],
      ['الدفعة', selectedCohort?.name || '', 'الفترة من', from || 'كل الفترات', 'إلى', to || 'كل الفترات'],
      [],
      ['المتدرب', 'حضور شامل التأخير', 'مرات التأخير', 'غياب بدون عذر', 'غياب بعذر', 'إجمالي الغياب خلال العام التدريبي', 'موقف الاستمرار', 'حالات معلقة', 'إجمالي دقائق التأخير', 'نسبة الحضور %'],
      ...reportSummaries.map(row => [row.trainee, row.present, row.late, row.absent, row.excused, row.annualAbsences, row.annualAbsences >= 4 ? 'غير مستوفٍ لشروط الاستمرار' : row.annualAbsences === 3 ? 'تحذير' : 'مستوفٍ لشروط الاستمرار', row.pending, row.lateMinutes, row.attendanceRate])
    ]
    const detail = [
      ['المتدرب', 'اللقاء', 'التاريخ', 'الحالة', 'دقائق التأخير', 'نوع العذر', 'سبب العذر', 'وقت التسجيل', 'وقت الوصول'],
      ...reportDetails.map(row => [row.trainee, row.session, row.date, row.status, row.late, row.excuseType, row.excuseReason, row.recordedAt, row.arrivalAt])
    ]
    const totalsSheet = [['المؤشر', 'الإجمالي'], ['حاضر', totals.present], ['متأخر', totals.late], ['غائب بدون عذر', totals.absent], ['غائب بعذر', totals.excused], ['معلق / Pending', totals.pending], ['دقائق التأخير', totals.lateMinutes], ['عدد المتدربين', reportSummaries.length], ['عدد اللقاءات', sessions.length]]
    const xml = '<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>' +
      '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">' +
      makeWorksheet('ملخص المتدربين', summary) + makeWorksheet('موقف استكمال الكورس', [['المتدرب', 'مرات الغياب خلال العام التدريبي', 'الموقف'], ...reportSummaries.filter(row => row.annualAbsences >= 3).map(row => [row.trainee, row.annualAbsences, row.annualAbsences >= 4 ? 'غير مستوفٍ لشروط الاستمرار' : 'تحذير'])]) + makeWorksheet('تفاصيل اللقاءات', detail) + makeWorksheet('الإجماليات', totalsSheet) + '</Workbook>'
    const blob = new Blob(['\ufeff' + xml], { type: 'application/vnd.ms-excel;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = url; a.download = 'Horus-Attendance-Report.xls'; a.click()
    URL.revokeObjectURL(url)
  }

  function exportPdf() {
    const popup = window.open('', '_blank')
    if (!popup) { setError('المتصفح منع نافذة الطباعة. اسمح بالنوافذ المنبثقة ثم حاول مرة أخرى.'); return }
    const summaryRowsHtml = reportSummaries.map(row => '<tr><td>' + escapeXml(row.trainee) + '</td><td>' + row.present + '</td><td>' + row.late + '</td><td>' + row.absent + '</td><td>' + row.excused + '</td><td>' + row.pending + '</td><td>' + row.lateMinutes + '</td><td>' + (row.decided ? row.attendanceRate + '%' : '—') + '</td></tr>').join('')
    const excuseRows = reportDetails.filter(row => row.status === 'غائب بعذر').map(row => '<tr><td>' + escapeXml(row.trainee) + '</td><td>' + escapeXml(row.session) + '</td><td>' + escapeXml(row.date) + '</td><td>' + escapeXml(row.excuseReason) + '</td></tr>').join('')
    const excuseSection = excuseRows ? '<section class="excuse-section"><h2>أسباب الغياب بعذر</h2><table><thead><tr><th>المتدرب</th><th>اللقاء</th><th>التاريخ</th><th>سبب العذر</th></tr></thead><tbody>' + excuseRows + '</tbody></table></section>' : ''
    const rows = reportDetails.map(row => '<tr><td>' + escapeXml(row.trainee) + '</td><td>' + escapeXml(row.session) + '</td><td>' + escapeXml(row.date) + '</td><td>' + escapeXml(row.status) + '</td><td>' + row.late + '</td><td>' + escapeXml(row.excuseReason) + '</td></tr>').join('')
    const continuationRows = reportSummaries.filter(row => row.annualAbsences >= 3).map(row => '<tr><td>' + escapeXml(row.trainee) + '</td><td>' + row.annualAbsences + '</td><td>' + (row.annualAbsences >= 4 ? '<strong>تجاوز الحد المسموح — غير مستوفٍ لشروط الاستمرار</strong>' : '<strong>تحذير (Warning) — بلغ الحد الأقصى</strong>') + '</td></tr>').join('')
    const continuationSection = '<section class="continuation-section"><h2>موقف المتدربين من استكمال الكورس</h2><p>يُعد تجاوز ثلاث مرات غياب خلال العام التدريبي سببًا لعدم استيفاء شروط الاستمرار في الكورس، مع خضوع الحالات الاستثنائية لمراجعة الإدارة. يُحتسب كل من الغياب بعذر معتمد والغياب بدون عذر ضمن هذا العدد. ثلاث مرات غياب تستوجب التحذير، ومن أربع مرات فأكثر لا يستوفي المتدرب شروط الاستمرار.</p>' + (continuationRows ? '<table><thead><tr><th>المتدرب</th><th>عدد مرات الغياب خلال العام التدريبي</th><th>الموقف</th></tr></thead><tbody>' + continuationRows + '</tbody></table>' : '<p>لا توجد حالات بلغت حد التحذير أو تجاوزته ضمن المتدربين المحددين.</p>') + '</section>'
    const detailsSection = showLectureDetailsInPdf ? '<section class="details-section"><h2>تفاصيل اللقاءات</h2><table><thead><tr><th>المتدرب</th><th>اللقاء</th><th>التاريخ</th><th>الحالة</th><th>دقائق التأخير</th><th>سبب العذر</th></tr></thead><tbody>' + rows + '</tbody></table></section>' : ''
    const generatedAt = new Date().toLocaleString('ar-EG')
    const reportPeriod = (from ? dateText(from) : 'كل الفترات') + ' – ' + (to ? dateText(to) : 'حتى الآن')
    popup.document.write('<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>تقرير الحضور والغياب</title><style>*{box-sizing:border-box}body{font-family:Arial,Tahoma,sans-serif;color:#172033;font-size:11px;line-height:1.65;margin:0}.print-header{position:fixed;top:-20mm;right:0;left:0;height:16mm;border-bottom:2px solid #b18a43;padding:0 0 7px;display:flex;align-items:center;justify-content:space-between;gap:15px}.brand{display:flex;align-items:center;gap:10px}.brand-mark{width:38px;height:38px;border:2px solid #b18a43;border-radius:50%;display:grid;place-items:center;color:#b18a43;font-size:17px;font-weight:bold}.brand-name{font-size:16px;font-weight:800;color:#172b4d}.brand-sub{font-size:10px;color:#8a6a32}.header-tag{text-align:left;color:#8a6a32;font-size:10px;font-weight:bold}.print-footer{position:fixed;bottom:-11mm;right:0;left:0;border-top:1px solid #d8c69f;padding-top:5px;display:flex;justify-content:space-between;color:#667085;font-size:9px}.page-number:after{content:counter(page)}h1{font-size:19px;color:#172b4d;margin:0 0 5px}h2{font-size:13px;color:#172b4d;margin:18px 0 8px;padding-right:8px;border-right:3px solid #b18a43;break-after:avoid;page-break-after:avoid}.excuse-section,.details-section{break-before:page;page-break-before:always}.continuation-section{break-inside:avoid;page-break-inside:avoid}.excuse-section h2{break-after:avoid;page-break-after:avoid}.excuse-section table{break-before:avoid;page-break-before:avoid}.report-intro{margin:0 0 13px;color:#596579}.meta{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}.meta span{background:#f7f5ef;border:1px solid #e8dfca;border-radius:6px;padding:6px 9px}.stats{display:flex;gap:7px;flex-wrap:wrap;margin:12px 0 18px}.stats span{border:1px solid #d8c69f;border-radius:7px;padding:6px 9px;background:#fcfbf8}table{width:100%;max-width:100%;border-collapse:collapse;table-layout:fixed;font-size:10px;margin-bottom:12px;break-inside:auto;page-break-inside:auto}thead{display:table-header-group}tbody{display:table-row-group}tr{break-inside:avoid;page-break-inside:avoid}th,td{border:1px solid #d6dbe3;padding:6px;text-align:right;overflow-wrap:anywhere;word-break:normal}th{background:#f0eee8;color:#34445d}tbody tr:nth-child(even){background:#fafbfc}.generated{text-align:left;color:#7a8494;font-size:9px;margin-top:10px}@page{size:A4 landscape;margin:23mm 12mm 18mm;@top-left{content:"تقرير إداري رسمي — الحضور والغياب";font-family:Arial,Tahoma,sans-serif;font-size:9px;font-weight:bold;color:#8a6a32;border-bottom:1px solid #b18a43;padding-bottom:5px;vertical-align:bottom}@top-right{content:"مجموعة حورس البحرية — قطاع إعداد قادة";font-family:Arial,Tahoma,sans-serif;font-size:10px;font-weight:bold;color:#172b4d;border-bottom:1px solid #b18a43;padding-bottom:5px;vertical-align:bottom}@bottom-left{content:"مجموعة حورس البحرية — قطاع إعداد قادة";font-family:Arial,Tahoma,sans-serif;font-size:9px;color:#667085;border-top:1px solid #d8c69f;padding-top:5px;vertical-align:top}@bottom-right{content:"صفحة " counter(page) " من " counter(pages);font-family:Arial,Tahoma,sans-serif;font-size:9px;color:#667085;border-top:1px solid #d8c69f;padding-top:5px;vertical-align:top}}@media screen{body{padding:30px}.print-header{position:static;margin-bottom:18px}.print-footer{position:static;margin-top:20px}}@media print{html,body,main{writing-mode:horizontal-tb!important;transform:none!important}body{width:auto;min-height:0;padding:0}.print-header,.print-footer{display:none!important}}</style></head><body><header class="print-header"><div class="brand"><div class="brand-mark">ح</div><div><div class="brand-name">مجموعة حورس البحرية</div><div class="brand-sub">قطاع إعداد قادة</div></div></div><div class="header-tag">تقرير إداري رسمي<br/>الحضور والغياب</div></header><main><h1>تقرير الحضور والغياب</h1><p class="report-intro">ملخص متابعة انتظام المتدربين وسجل الحضور والتأخير والغياب خلال الفترة المحددة.</p><div class="meta"><span><b>الدفعة:</b> ' + escapeXml(selectedCohort?.name || '') + '</span><span><b>الفترة:</b> ' + escapeXml(reportPeriod) + '</span><span><b>عدد اللقاءات:</b> ' + sessions.length + '</span><span><b>عدد المتدربين:</b> ' + reportSummaries.length + '</span></div><section class="summary-section"><h2>ملخص المتدربين</h2><table><thead><tr><th>المتدرب</th><th>حضور</th><th>مرات التأخير</th><th>غياب بدون عذر</th><th>غياب بعذر</th><th>معلق</th><th>دقائق التأخير</th><th>نسبة الحضور</th></tr></thead><tbody>' + summaryRowsHtml + '</tbody></table></section>' + excuseSection + continuationSection + detailsSection + '<p class="generated">تاريخ ووقت استخراج التقرير: ' + escapeXml(generatedAt) + '</p></main><footer class="print-footer"><span>مجموعة حورس البحرية – قطاع إعداد قادة</span><span></span></footer><script>window.onload=()=>window.print()</script></body></html>')
    popup.document.close()
  }

  return <section className="attendance-reports">
    <div className="attendance-reports-heading"><div><span className="eyebrow">REPORTING & EXPORT</span><h2>تقارير الحضور والغياب</h2><p>ملخص لكل متدرب وتفاصيل كل لقاء، مع استبعاد الحالات المعلقة من الغياب النهائي.</p></div><button className="outline-btn" onClick={() => void loadReport()} disabled={loading}><RefreshCw size={15}/> تحديث التقرير</button></div>
    <div className="attendance-report-filters">
      <label>الدفعة<select value={cohortId} onChange={event => setCohortId(event.target.value)}><option value="">اختر الدفعة</option>{cohorts.map(row => <option key={row.id} value={row.id}>{row.name} · {row.year}</option>)}</select></label>
      <label>من تاريخ<input type="date" value={from} max={to || undefined} onChange={event => setFrom(event.target.value)}/></label>
      <label>إلى تاريخ<input type="date" value={to} min={from || undefined} onChange={event => setTo(event.target.value)}/></label>
      <button className="gold-btn" onClick={() => void loadReport()} disabled={loading || !cohortId}>عرض التقرير</button>
    </div>
    {loaded && summaries.length > 0 && <div className="attendance-report-trainee-filter">
      <div className="attendance-report-filter-title"><strong>اختيار المتدربين</strong><span>اختر متدربًا واحدًا أو أكثر لعرض تقريرهم.</span></div>
      <details className="attendance-report-trainee-dropdown">
        <summary>{selectedTraineeIds === null ? 'كل المتدربين' : `تم اختيار ${selectedTraineeIds.length} من ${summaries.length} متدرب`}</summary>
        <div className="attendance-report-trainee-list">
          <label className="attendance-report-select-all">
            <input type="checkbox" checked={selectedTraineeIds === null} onChange={event => setSelectedTraineeIds(event.target.checked ? null : [])}/>
            <strong>اختيار كل المتدربين</strong>
          </label>
          {summaries.map(row => <label className="attendance-report-trainee-option" key={row.traineeId}>
            <input type="checkbox" checked={selectedTraineeIds === null || selectedTraineeIds.includes(row.traineeId)} onChange={event => {
              if (event.target.checked) {
                const next = selectedTraineeIds === null ? summaries.map(item => item.traineeId) : [...selectedTraineeIds, row.traineeId]
                setSelectedTraineeIds(next.length === summaries.length ? null : next)
              } else {
                const current = selectedTraineeIds === null ? summaries.map(item => item.traineeId) : selectedTraineeIds
                setSelectedTraineeIds(current.filter(id => id !== row.traineeId))
              }
            }}/>
            {row.trainee}
          </label>)}
        </div>
      </details>
      <small>المحدد: {reportSummaries.length} من {summaries.length} متدرب</small>
    </div>}
    {error && <div className="notice">{error}</div>}
    {loading ? <div className="admin-empty">جارٍ تجهيز التقرير...</div> : loaded && !sessions.length ? <div className="admin-empty">لا توجد لقاءات في الفترة المحددة.</div> : loaded ? <>
      <div className="attendance-report-stats">
        <div><small>حاضر</small><strong>{totals.present}</strong></div><div><small>مرات التأخير</small><strong>{totals.late}</strong></div><div><small>غياب بدون عذر</small><strong>{totals.absent}</strong></div><div><small>غياب بعذر</small><strong>{totals.excused}</strong></div><div><small>معلق / Pending</small><strong>{totals.pending}</strong></div><div><small>دقائق التأخير</small><strong>{totals.lateMinutes}</strong></div>
      </div>
      <div className="attendance-report-actions"><button className="gold-btn" onClick={exportPdf} disabled={!reportDetails.length}><FileText size={16}/> تصدير PDF / طباعة</button><button className="outline-btn" onClick={exportExcel} disabled={!reportDetails.length}><FileSpreadsheet size={16}/> تصدير Excel</button><label className="attendance-report-pdf-details-toggle"><input type="checkbox" checked={showLectureDetailsInPdf} onChange={event => setShowLectureDetailsInPdf(event.target.checked)}/> إضافة جداول المحاضرات إلى PDF</label></div>
      <div className="attendance-report-table-wrap"><h3>موقف المتدربين من استكمال الكورس</h3><p>يُحتسب الغياب بعذر معتمد والغياب بدون عذر ضمن إجمالي الغياب خلال العام التدريبي. 3 مرات غياب = تحذير، ومن 4 مرات فأكثر = غير مستوفٍ لشروط الاستمرار، مع مراجعة الحالات الاستثنائية من الإدارة.</p><table className="attendance-report-table"><thead><tr><th>المتدرب</th><th>مرات الغياب خلال العام التدريبي</th><th>الموقف</th></tr></thead><tbody>{reportSummaries.filter(row => row.annualAbsences >= 3).map(row => <tr key={row.traineeId}><td>{row.trainee}</td><td>{row.annualAbsences}</td><td>{row.annualAbsences >= 4 ? 'تجاوز الحد المسموح — غير مستوفٍ لشروط الاستمرار' : 'تحذير (Warning) — بلغ الحد الأقصى'}</td></tr>)}{reportSummaries.every(row => row.annualAbsences < 3) && <tr><td colSpan={3}>لا توجد حالات بلغت حد التحذير أو تجاوزته.</td></tr>}</tbody></table></div>
      <div className="attendance-report-table-wrap"><h3>{reportSummaries.length === 1 ? 'ملخص المتدرب' : 'ملخص المتدربين'}</h3><table className="attendance-report-table"><thead><tr><th>المتدرب</th><th>حضور</th><th>تأخير</th><th>غياب بدون عذر</th><th>غياب بعذر</th><th>معلق</th><th>دقائق التأخير</th><th>نسبة الحضور</th></tr></thead><tbody>{reportSummaries.map(row => <tr key={row.traineeId}><td>{row.trainee}</td><td>{row.present}</td><td>{row.late}</td><td>{row.absent}</td><td>{row.excused}</td><td>{row.pending}</td><td>{row.lateMinutes}</td><td>{row.decided ? row.attendanceRate + '%' : '—'}</td></tr>)}</tbody></table></div>
      <div className="attendance-report-table-wrap"><h3>{reportSummaries.length === 1 ? 'تفاصيل لقاءات المتدرب' : 'تفاصيل اللقاءات'}</h3><table className="attendance-report-table"><thead><tr><th>المتدرب</th><th>اللقاء</th><th>التاريخ</th><th>الحالة</th><th>دقائق التأخير</th><th>سبب العذر</th></tr></thead><tbody>{reportDetails.map((row, index) => <tr key={row.sessionId + row.traineeId + index}><td>{row.trainee}</td><td>{row.session}</td><td>{row.date}</td><td>{row.status}</td><td>{row.late}</td><td>{row.excuseReason}</td></tr>)}</tbody></table></div>
    </> : <div className="admin-empty">اختر الدفعة والفترة ثم اضغط «عرض التقرير».</div>}
  </section>
}

