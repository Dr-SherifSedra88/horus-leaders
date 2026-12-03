import { useCallback, useEffect, useMemo, useState } from 'react'
import { Download, FileSpreadsheet, FileText, RefreshCw } from 'lucide-react'
import { supabase } from './supabase'

type Cohort = { id: string; name: string; year: number }
type Session = { id: string; cohort_id: string; title: string; starts_at: string; ends_at: string | null }
type Trainee = { id: string; full_name: string }
type Attendance = { session_id: string; trainee_id: string; status: string; late_minutes: number | null; excuse_reason: string | null; excuse_emergency: boolean | null; recorded_at: string | null; arrival_at: string | null; checkin_at: string | null }
type Detail = { traineeId: string; trainee: string; sessionId: string; session: string; date: string; status: string; late: number; excuseType: string; excuseReason: string; recordedAt: string; arrivalAt: string }
type Summary = { traineeId: string; trainee: string; present: number; late: number; absent: number; excused: number; pending: number; lateMinutes: number; decided: number; attendanceRate: number }

const statusNames: Record<string, string> = {
  present: 'حاضر', late: 'متأخر', absent: 'غائب بدون عذر', excused: 'غائب بعذر',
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
  const [sessions, setSessions] = useState<Session[]>([])
  const [summaries, setSummaries] = useState<Summary[]>([])
  const [details, setDetails] = useState<Detail[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [loaded, setLoaded] = useState(false)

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
      supabase.from('attendance').select('session_id,trainee_id,status,late_minutes,excuse_reason,excuse_emergency,recorded_at,arrival_at,checkin_at').in('session_id', filteredSessions.map(row => row.id))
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
      present: 0, late: 0, absent: 0, excused: 0, pending: 0, lateMinutes: 0, decided: 0, attendanceRate: 0
    }))
    const summaryMap = new Map(summaryRows.map(row => [row.traineeId, row]))
    for (const session of filteredSessions) {
      for (const trainee of trainees) {
        const record = recordMap.get(session.id + ':' + trainee.id)
        const status = record?.status || 'pending'
        const summary = summaryMap.get(trainee.id)!
        if (status === 'present') { summary.present++; summary.decided++ }
        else if (status === 'late') { summary.late++; summary.decided++; summary.lateMinutes += Math.max(0, Number(record?.late_minutes || 0)) }
        else if (status === 'absent') { summary.absent++; summary.decided++ }
        else if (status === 'excused') { summary.excused++ }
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
    summaryRows.forEach(row => { row.attendanceRate = row.decided ? Math.round(((row.present + row.late) / row.decided) * 1000) / 10 : 0 })
    setSummaries(summaryRows.sort((a, b) => a.trainee.localeCompare(b.trainee, 'ar')))
    setDetails(detailRows)
    setLoaded(true); setLoading(false)
  }, [cohortId, from, to])

  useEffect(() => { if (cohortId) void loadReport() }, [cohortId, loadReport])

  const totals = useMemo(() => summaries.reduce((acc, row) => ({
    present: acc.present + row.present, late: acc.late + row.late, absent: acc.absent + row.absent,
    excused: acc.excused + row.excused, pending: acc.pending + row.pending, lateMinutes: acc.lateMinutes + row.lateMinutes
  }), { present: 0, late: 0, absent: 0, excused: 0, pending: 0, lateMinutes: 0 }), [summaries])

  function exportExcel() {
    const summary = [
      ['تقرير الحضور والغياب - مجموعة حورس البحرية'],
      ['الدفعة', selectedCohort?.name || '', 'الفترة من', from || 'كل الفترات', 'إلى', to || 'كل الفترات'],
      [],
      ['المتدرب', 'حضور', 'تأخير', 'غياب بدون عذر', 'غياب بعذر', 'حالات معلقة', 'إجمالي دقائق التأخير', 'نسبة الحضور %'],
      ...summaries.map(row => [row.trainee, row.present, row.late, row.absent, row.excused, row.pending, row.lateMinutes, row.attendanceRate])
    ]
    const detail = [
      ['المتدرب', 'اللقاء', 'التاريخ', 'الحالة', 'دقائق التأخير', 'نوع العذر', 'سبب العذر', 'وقت التسجيل', 'وقت الوصول'],
      ...details.map(row => [row.trainee, row.session, row.date, row.status, row.late, row.excuseType, row.excuseReason, row.recordedAt, row.arrivalAt])
    ]
    const totalsSheet = [['المؤشر', 'الإجمالي'], ['حاضر', totals.present], ['متأخر', totals.late], ['غائب بدون عذر', totals.absent], ['غائب بعذر', totals.excused], ['معلق / Pending', totals.pending], ['دقائق التأخير', totals.lateMinutes], ['عدد المتدربين', summaries.length], ['عدد اللقاءات', sessions.length]]
    const xml = '<?xml version="1.0" encoding="UTF-8"?><?mso-application progid="Excel.Sheet"?>' +
      '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">' +
      makeWorksheet('ملخص المتدربين', summary) + makeWorksheet('تفاصيل اللقاءات', detail) + makeWorksheet('الإجماليات', totalsSheet) + '</Workbook>'
    const blob = new Blob(['\ufeff' + xml], { type: 'application/vnd.ms-excel;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a'); a.href = url; a.download = 'Horus-Attendance-Report.xls'; a.click()
    URL.revokeObjectURL(url)
  }

  function exportPdf() {
    const popup = window.open('', '_blank')
    if (!popup) { setError('المتصفح منع نافذة الطباعة. اسمح بالنوافذ المنبثقة ثم حاول مرة أخرى.'); return }
    const summaryRowsHtml = summaries.map(row => '<tr><td>' + escapeXml(row.trainee) + '</td><td>' + row.present + '</td><td>' + row.late + '</td><td>' + row.absent + '</td><td>' + row.excused + '</td><td>' + row.pending + '</td><td>' + row.lateMinutes + '</td><td>' + (row.decided ? row.attendanceRate + '%' : '—') + '</td></tr>').join('')
    const rows = details.map(row => '<tr><td>' + escapeXml(row.trainee) + '</td><td>' + escapeXml(row.session) + '</td><td>' + escapeXml(row.date) + '</td><td>' + escapeXml(row.status) + '</td><td>' + row.late + '</td><td>' + escapeXml(row.excuseReason) + '</td></tr>').join('')
    popup.document.write('<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>تقرير الحضور والغياب</title><style>body{font-family:Arial,Tahoma,sans-serif;padding:24px;color:#172033}h1{font-size:22px}p{color:#596579}.stats{display:flex;gap:18px;flex-wrap:wrap;margin:18px 0}.stats span{border:1px solid #ddd;padding:8px 12px;border-radius:8px}table{width:100%;border-collapse:collapse;font-size:11px}th,td{border:1px solid #cfd5df;padding:7px;text-align:right}th{background:#f0f2f5} @media print{button{display:none}body{padding:0}@page{size:landscape;margin:12mm}}</style></head><body><h1>مجموعة حورس البحرية – تقرير الحضور والغياب</h1><p>الدفعة: ' + escapeXml(selectedCohort?.name || '') + ' | الفترة: ' + escapeXml(from || 'كل الفترات') + ' إلى ' + escapeXml(to || 'كل الفترات') + '</p><div class="stats"><span>حاضر: ' + totals.present + '</span><span>متأخر: ' + totals.late + '</span><span>غائب بدون عذر: ' + totals.absent + '</span><span>غائب بعذر: ' + totals.excused + '</span><span>معلق: ' + totals.pending + '</span><span>دقائق التأخير: ' + totals.lateMinutes + '</span></div><h2>ملخص المتدربين</h2><table><thead><tr><th>المتدرب</th><th>حضور</th><th>تأخير</th><th>غياب بدون عذر</th><th>غياب بعذر</th><th>معلق</th><th>دقائق التأخير</th><th>نسبة الحضور</th></tr></thead><tbody>' + summaryRowsHtml + '</tbody></table><h2>تفاصيل اللقاءات</h2><table><thead><tr><th>المتدرب</th><th>اللقاء</th><th>التاريخ</th><th>الحالة</th><th>دقائق التأخير</th><th>سبب العذر</th></tr></thead><tbody>' + rows + '</tbody></table><script>window.onload=()=>window.print()</script></body></html>')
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
    {error && <div className="notice">{error}</div>}
    {loading ? <div className="admin-empty">جارٍ تجهيز التقرير...</div> : loaded && !sessions.length ? <div className="admin-empty">لا توجد لقاءات في الفترة المحددة.</div> : loaded ? <>
      <div className="attendance-report-stats">
        <div><small>حاضر</small><strong>{totals.present}</strong></div><div><small>متأخر</small><strong>{totals.late}</strong></div><div><small>غياب بدون عذر</small><strong>{totals.absent}</strong></div><div><small>غياب بعذر</small><strong>{totals.excused}</strong></div><div><small>معلق / Pending</small><strong>{totals.pending}</strong></div><div><small>دقائق التأخير</small><strong>{totals.lateMinutes}</strong></div>
      </div>
      <div className="attendance-report-actions"><button className="gold-btn" onClick={exportPdf} disabled={!details.length}><FileText size={16}/> تصدير PDF / طباعة</button><button className="outline-btn" onClick={exportExcel} disabled={!details.length}><FileSpreadsheet size={16}/> تصدير Excel</button></div>
      <div className="attendance-report-table-wrap"><h3>ملخص المتدربين</h3><table className="attendance-report-table"><thead><tr><th>المتدرب</th><th>حضور</th><th>تأخير</th><th>غياب بدون عذر</th><th>غياب بعذر</th><th>معلق</th><th>دقائق التأخير</th><th>نسبة الحضور</th></tr></thead><tbody>{summaries.map(row => <tr key={row.traineeId}><td>{row.trainee}</td><td>{row.present}</td><td>{row.late}</td><td>{row.absent}</td><td>{row.excused}</td><td>{row.pending}</td><td>{row.lateMinutes}</td><td>{row.decided ? row.attendanceRate + '%' : '—'}</td></tr>)}</tbody></table></div>
      <div className="attendance-report-table-wrap"><h3>تفاصيل اللقاءات</h3><table className="attendance-report-table"><thead><tr><th>المتدرب</th><th>اللقاء</th><th>التاريخ</th><th>الحالة</th><th>دقائق التأخير</th><th>سبب العذر</th></tr></thead><tbody>{details.map((row, index) => <tr key={row.sessionId + row.traineeId + index}><td>{row.trainee}</td><td>{row.session}</td><td>{row.date}</td><td>{row.status}</td><td>{row.late}</td><td>{row.excuseReason}</td></tr>)}</tbody></table></div>
    </> : <div className="admin-empty">اختر الدفعة والفترة ثم اضغط «عرض التقرير».</div>}
  </section>
}
