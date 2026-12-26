import { useEffect, useMemo, useState } from 'react'
import { Church, BookOpen, Save, LoaderCircle, RefreshCw, FileText, CheckCircle2, XCircle } from 'lucide-react'
import { supabase } from './supabase'

type SpiritualTab = 'mass' | 'notebook'
type Role = 'super_admin' | 'admin' | 'trainee' | null
type MassRecord = { cohort_id: string; trainee_id: string; month_number: number; attended: boolean }
type Cohort = { id: string; name: string; year: number; status: string }
type Enrollment = { cohort_id: string; trainee_id: string }
type Trainee = { id: string; full_name: string }
type AdminRow = { id: string; full_name: string; count: number; rate: number; months: Record<number, boolean> }

const months = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر']
const ACCEPTABLE_MASSES = 9

export default function SpiritualFollowupPage({ role }: { role: Role }) {
  const canManage = role === 'admin' || role === 'super_admin'
  const [tab, setTab] = useState<SpiritualTab>('mass')
  const [loading, setLoading] = useState(true)
  const [adminLoading, setAdminLoading] = useState(false)
  const [savingMonth, setSavingMonth] = useState<number | null>(null)
  const [cohortId, setCohortId] = useState('')
  const [traineeId, setTraineeId] = useState('')
  const [saved, setSaved] = useState<Record<number, boolean>>({})
  const [draft, setDraft] = useState<Record<number, boolean>>({})
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')
  const [cohorts, setCohorts] = useState<Cohort[]>([])
  const [selectedAdminCohort, setSelectedAdminCohort] = useState('')
  const [adminRows, setAdminRows] = useState<AdminRow[]>([])
  const [reportMode, setReportMode] = useState<'all' | 'single'>('all')
  const [selectedReportTrainee, setSelectedReportTrainee] = useState('')
  const [detailTrainee, setDetailTrainee] = useState('')
  const [reportStatus, setReportStatus] = useState<'all' | 'accepted' | 'below'>('all')
  const [includeSummary, setIncludeSummary] = useState(true)
  const [includeStatus, setIncludeStatus] = useState(true)
  const [includeMonths, setIncludeMonths] = useState(true)

  useEffect(() => {
    let active = true
    async function loadTrainee() {
      if (!supabase) { setError('تعذر الاتصال بقاعدة البيانات.'); setLoading(false); return }
      const { data: userData, error: userError } = await supabase.auth.getUser()
      if (userError || !userData.user) {
        if (active) { setError('سجّل الدخول أولًا لفتح المتابعة الروحية.'); setLoading(false) }
        return
      }
      const { data: enrollment, error: enrollmentError } = await supabase
        .from('enrollments').select('cohort_id').eq('trainee_id', userData.user.id)
        .order('enrolled_at', { ascending: false }).limit(1).maybeSingle()
      if (enrollmentError || !enrollment) {
        if (active) { setError(enrollmentError?.message || 'لا توجد دفعة مرتبطة بحسابك حتى الآن.'); setLoading(false) }
        return
      }
      const { data: records, error: recordsError } = await supabase
        .from('spiritual_mass_attendance').select('month_number,attended')
        .eq('cohort_id', enrollment.cohort_id).eq('trainee_id', userData.user.id)
      if (!active) return
      if (recordsError) setError('تعذر تحميل تسجيلات القداسات. ' + recordsError.message)
      else {
        const values = Object.fromEntries(((records ?? []) as Pick<MassRecord, 'month_number' | 'attended'>[]).map(row => [row.month_number, row.attended]))
        setSaved(values)
        setDraft(values)
      }
      setCohortId(enrollment.cohort_id)
      setTraineeId(userData.user.id)
      setLoading(false)
    }

    async function loadAdminCohorts() {
      if (!supabase) { setError('تعذر الاتصال بقاعدة البيانات.'); setLoading(false); return }
      const { data, error: cohortError } = await supabase
        .from('cohorts').select('id,name,year,status').order('year', { ascending: false })
      if (!active) return
      if (cohortError) {
        setError('تعذر تحميل الدفعات: ' + cohortError.message)
        setLoading(false)
        return
      }
      const loaded = (data ?? []) as Cohort[]
      setCohorts(loaded)
      const initial = loaded.find(item => item.status === 'active')?.id ?? loaded[0]?.id ?? ''
      setSelectedAdminCohort(current => current && loaded.some(item => item.id === current) ? current : initial)
      setLoading(false)
    }

    setLoading(true)
    setError('')
    if (canManage) void loadAdminCohorts()
    else if (role === 'trainee') void loadTrainee()
    else setLoading(false)
    return () => { active = false }
  }, [canManage, role])

  useEffect(() => {
    if (!canManage || !selectedAdminCohort || !supabase) {
      if (canManage && !selectedAdminCohort) setAdminRows([])
      return
    }
    let active = true
    async function loadSelectedCohort() {
      setAdminLoading(true)
      setError('')

      // Load the cohort roster independently from the spiritual table.
      // A missing spiritual table must never hide the trainees' names.
      const { data: enrollmentData, error: enrollmentError } = await supabase!
        .from('enrollments').select('cohort_id,trainee_id').eq('cohort_id', selectedAdminCohort)

      if (!active) return
      if (enrollmentError) {
        setError('تعذر تحميل قائمة المتدربين في الدفعة: ' + enrollmentError.message)
        setAdminRows([])
        setAdminLoading(false)
        return
      }

      const enrollments = (enrollmentData ?? []) as Enrollment[]
      const traineeIds = [...new Set(enrollments.map(item => item.trainee_id))]
      if (!traineeIds.length) {
        setAdminRows([])
        setAdminLoading(false)
        return
      }

      const [profileResult, recordResult] = await Promise.all([
        supabase!.from('profiles').select('id,full_name').in('id', traineeIds).eq('role', 'trainee'),
        supabase!.from('spiritual_mass_attendance').select('cohort_id,trainee_id,month_number,attended').eq('cohort_id', selectedAdminCohort)
      ])
      if (!active) return

      if (profileResult.error) {
        setError('تم تحميل الدفعة لكن تعذر قراءة أسماء المتدربين: ' + profileResult.error.message)
        setAdminRows([])
        setAdminLoading(false)
        return
      }

      const traineeMap = new Map(((profileResult.data ?? []) as Trainee[]).map(person => [person.id, person.full_name || 'متدرب بدون اسم']))
      const records = (recordResult.data ?? []) as MassRecord[]
      const rows = enrollments.flatMap(enrollment => {
        const fullName = traineeMap.get(enrollment.trainee_id)
        if (!fullName) return []
        const monthsForTrainee: Record<number, boolean> = {}
        records.filter(record => record.trainee_id === enrollment.trainee_id).forEach(record => {
          monthsForTrainee[record.month_number] = record.attended
        })
        const count = Object.values(monthsForTrainee).filter(Boolean).length
        return [{ id: enrollment.trainee_id, full_name: fullName, count, rate: Math.round((count / 12) * 1000) / 10, months: monthsForTrainee }]
      }).sort((a, b) => a.full_name.localeCompare(b.full_name, 'ar'))

      setAdminRows(rows)
      setSelectedReportTrainee(current => rows.some(row => row.id === current) ? current : rows[0]?.id ?? '')
      setDetailTrainee(current => rows.some(row => row.id === current) ? current : '')

      if (recordResult.error) {
        const missingTable = recordResult.error.code === '42P01' || recordResult.error.code === 'PGRST205' || /spiritual_mass_attendance.*does not exist|could not find the table.*spiritual_mass_attendance/i.test(recordResult.error.message)
        setError(missingTable
          ? 'تم تحميل أسماء المتدربين، لكن جدول تسجيل القداسات غير موجود بعد. طبّق ملف supabase/spiritual_followup.sql في Supabase لتفعيل الحفظ والتقارير.'
          : 'تم تحميل أسماء المتدربين، لكن تعذر تحميل تسجيلات القداسات: ' + recordResult.error.message)
      }
      setAdminLoading(false)
    }
    void loadSelectedCohort()
    return () => { active = false }
  }, [canManage, selectedAdminCohort])

  async function saveMonth(monthNumber: number) {
    if (!supabase || !cohortId || !traineeId) {
      setError('بيانات الدفعة أو حساب المتدرب غير مكتملة؛ تعذر بدء الحفظ.')
      return
    }
    setSavingMonth(monthNumber); setError(''); setSuccess('')
    const attended = Boolean(draft[monthNumber])
    const { error: saveError } = await supabase.from('spiritual_mass_attendance').upsert({
      cohort_id: cohortId, trainee_id: traineeId, month_number: monthNumber, attended,
      updated_at: new Date().toISOString()
    }, { onConflict: 'cohort_id,trainee_id,month_number' })
    setSavingMonth(null)
    if (saveError) {
      const missingTable = saveError.code === '42P01' || saveError.code === 'PGRST205' || /spiritual_mass_attendance.*does not exist|could not find the table.*spiritual_mass_attendance/i.test(saveError.message)
      setError(missingTable
        ? 'جدول القداسات غير موجود في قاعدة البيانات. يلزم تطبيق ملف supabase/spiritual_followup.sql في Supabase أولًا. تفاصيل الخطأ: ' + saveError.message
        : 'تعذر حفظ تسجيل الشهر: ' + saveError.message + (saveError.code ? ' (' + saveError.code + ')' : ''))
    } else {
      setSaved(current => ({ ...current, [monthNumber]: attended }))
      setSuccess('تم حفظ تسجيل ' + months[monthNumber - 1] + '.')
    }
  }


  const reportRows = useMemo(() => {
    const byTrainee = reportMode === 'single'
      ? adminRows.filter(person => person.id === selectedReportTrainee)
      : adminRows
    return byTrainee.filter(person => reportStatus === 'all'
      || (reportStatus === 'accepted' ? person.count >= ACCEPTABLE_MASSES : person.count < ACCEPTABLE_MASSES))
  }, [adminRows, reportMode, selectedReportTrainee, reportStatus])
  const selectedDetail = adminRows.find(person => person.id === detailTrainee) ?? null
  const acceptedCount = reportRows.filter(person => person.count >= ACCEPTABLE_MASSES).length
  const belowCount = reportRows.length - acceptedCount
  const escapeHtml = (value: unknown) => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

  function exportMassReport() {
    if (!reportRows.length) { setError('لا توجد بيانات مطابقة للفلاتر الحالية لتصديرها.'); return }
    if (!includeSummary && !includeStatus && !includeMonths) { setError('اختر قسمًا واحدًا على الأقل ليظهر في التقرير.'); return }
    const popup = window.open('', '_blank')
    if (!popup) { setError('المتصفح منع نافذة الطباعة. اسمح بالنوافذ المنبثقة ثم حاول مرة أخرى.'); return }
    const summarySection = includeSummary ? '<section><h2>ملخص وإحصائيات إجمالية</h2><div class="stats"><span>عدد المتدربين: <b>' + reportRows.length + '</b></span><span>مقبول: <b>' + acceptedCount + '</b></span><span>أقل من الحد: <b>' + belowCount + '</b></span><span>معيار القبول: <b>9 من 12 (75%)</b></span></div><table><thead><tr><th>المؤشر</th><th>العدد</th><th>النسبة</th></tr></thead><tbody><tr><td>مقبول</td><td>' + acceptedCount + '</td><td>' + (reportRows.length ? Math.round(acceptedCount / reportRows.length * 100) : 0) + '%</td></tr><tr><td>أقل من الحد</td><td>' + belowCount + '</td><td>' + (reportRows.length ? Math.round(belowCount / reportRows.length * 100) : 0) + '%</td></tr></tbody></table></section>' : ''
    const statusSection = includeStatus ? '<section><h2>حالة كل متدرب</h2><table><thead><tr><th>م</th><th>اسم المتدرب</th><th>عدد القداسات</th><th>النسبة</th><th>الحالة</th></tr></thead><tbody>' + reportRows.map((person, index) => '<tr><td>' + (index + 1) + '</td><td>' + escapeHtml(person.full_name) + '</td><td>' + person.count + ' / 12</td><td>' + person.rate + '%</td><td>' + (person.count >= ACCEPTABLE_MASSES ? 'مقبول' : 'أقل من الحد المقبول') + '</td></tr>').join('') + '</tbody></table></section>' : ''
    const monthsSection = includeMonths ? '<section class="months-section"><h2>تفاصيل الشهور الـ 12</h2><table><thead><tr><th>المتدرب</th>' + months.map(month => '<th>' + month + '</th>').join('') + '<th>الإجمالي</th></tr></thead><tbody>' + reportRows.map(person => '<tr><td>' + escapeHtml(person.full_name) + '</td>' + months.map((_, index) => '<td>' + (person.months[index + 1] ? 'حضر' : 'لم يسجل') + '</td>').join('') + '<td>' + person.count + ' / 12</td></tr>').join('') + '</tbody></table></section>' : ''
    const cohort = cohorts.find(item => item.id === selectedAdminCohort)
    const generatedAt = new Date().toLocaleString('ar-EG')
    const filterLabel = reportStatus === 'all' ? 'كل الحالات' : reportStatus === 'accepted' ? 'مقبول فقط' : 'أقل من الحد فقط'
    popup.document.write('<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>تقرير القداسات الشهرية</title><style>*{box-sizing:border-box}body{font-family:Arial,Tahoma,sans-serif;color:#172033;font-size:11px;line-height:1.65;margin:0}.print-header{position:fixed;top:-20mm;right:0;left:0;height:16mm;border-bottom:2px solid #b18a43;padding:0 0 7px;display:flex;align-items:center;justify-content:space-between;gap:15px}.brand{display:flex;align-items:center;gap:10px}.brand-mark{width:38px;height:38px;border:2px solid #b18a43;border-radius:50%;display:grid;place-items:center;color:#b18a43;font-size:17px;font-weight:bold}.brand-name{font-size:16px;font-weight:800;color:#172b4d}.brand-sub{font-size:10px;color:#8a6a32}.header-tag{text-align:left;color:#8a6a32;font-size:10px;font-weight:bold}.print-footer{position:fixed;bottom:-11mm;right:0;left:0;border-top:1px solid #d8c69f;padding-top:5px;display:flex;justify-content:space-between;color:#667085;font-size:9px}.page-number:after{content:counter(page)}h1{font-size:19px;color:#172b4d;margin:0 0 5px}h2{font-size:13px;color:#172b4d;margin:18px 0 8px;padding-right:8px;border-right:3px solid #b18a43;break-after:avoid;page-break-after:avoid}section{break-inside:auto}.months-section{break-before:page;page-break-before:always}.report-intro{margin:0 0 13px;color:#596579}.meta{display:flex;gap:8px;flex-wrap:wrap;margin:12px 0}.meta span{background:#f7f5ef;border:1px solid #e8dfca;border-radius:6px;padding:6px 9px}.stats{display:flex;gap:7px;flex-wrap:wrap;margin:12px 0 18px}.stats span{border:1px solid #d8c69f;border-radius:7px;padding:6px 9px;background:#fcfbf8}table{width:100%;max-width:100%;border-collapse:collapse;table-layout:fixed;font-size:10px;margin-bottom:12px;break-inside:auto;page-break-inside:auto}thead{display:table-header-group}tbody{display:table-row-group}tr{break-inside:avoid;page-break-inside:avoid}th,td{border:1px solid #d6dbe3;padding:6px;text-align:right;overflow-wrap:anywhere;word-break:normal}th{background:#f0eee8;color:#34445d}tbody tr:nth-child(even){background:#fafbfc}.generated{text-align:left;color:#7a8494;font-size:9px;margin-top:10px}@page{size:A4 landscape;margin:23mm 12mm 18mm;@top-left{content:"تقرير إداري رسمي — القداسات الشهرية";font-family:Arial,Tahoma,sans-serif;font-size:9px;font-weight:bold;color:#8a6a32;border-bottom:1px solid #b18a43;padding-bottom:5px;vertical-align:bottom}@top-right{content:"مجموعة حورس البحرية — قطاع إعداد قادة";font-family:Arial,Tahoma,sans-serif;font-size:10px;font-weight:bold;color:#172b4d;border-bottom:1px solid #b18a43;padding-bottom:5px;vertical-align:bottom}@bottom-left{content:"مجموعة حورس البحرية — قطاع إعداد قادة";font-family:Arial,Tahoma,sans-serif;font-size:9px;color:#667085;border-top:1px solid #d8c69f;padding-top:5px;vertical-align:top}@bottom-right{content:"صفحة " counter(page) " من " counter(pages);font-family:Arial,Tahoma,sans-serif;font-size:9px;color:#667085;border-top:1px solid #d8c69f;padding-top:5px;vertical-align:top}}@media screen{body{padding:30px}.print-header{position:static;margin-bottom:18px}.print-footer{position:static;margin-top:20px}}@media print{html,body,main{writing-mode:horizontal-tb!important;transform:none!important}body{width:auto;min-height:0;padding:0}.print-header,.print-footer{display:none!important}}</style></head><body><header class="print-header"><div class="brand"><div class="brand-mark">ح</div><div><div class="brand-name">مجموعة حورس البحرية</div><div class="brand-sub">قطاع إعداد قادة</div></div></div><div class="header-tag">تقرير إداري رسمي<br/>القداسات الشهرية</div></header><main><h1>تقرير القداسات الشهرية</h1><p class="report-intro">تقرير متابعة انتظام المتدربين في القداسات الشهرية خلال الدفعة المحددة.</p><div class="meta"><span><b>الدفعة:</b> ' + escapeHtml(cohort?.name || '') + '</span><span><b>نطاق المتدربين:</b> ' + (reportMode === 'single' ? 'متدرب واحد' : 'كل المتدربين') + '</span><span><b>فلتر الحالة:</b> ' + filterLabel + '</span><span><b>عدد المتدربين:</b> ' + reportRows.length + '</span><span><b>تاريخ الاستخراج:</b> ' + escapeHtml(generatedAt) + '</span></div>' + summarySection + statusSection + monthsSection + '<p class="generated">تاريخ ووقت استخراج التقرير: ' + escapeHtml(generatedAt) + '</p></main><footer class="print-footer"><span>مجموعة حورس البحرية – قطاع إعداد قادة</span><span></span></footer><script>window.onload=()=>window.print()</script></body></html>')
    popup.document.close()
  }

  return <section className="spiritual-page" dir="rtl">
    <div className="spiritual-heading">
      <div><span className="eyebrow">HORUS LEADERS · SPIRITUAL FOLLOW-UP</span><h1>المتابعة الروحية</h1></div>
      {canManage && <button className="outline-btn" type="button" onClick={() => window.location.reload()}><RefreshCw size={15}/> تحديث البيانات</button>}
    </div>
    <nav className="spiritual-tabs" aria-label="أقسام المتابعة الروحية">
      <button type="button" className={tab === 'mass' ? 'active' : ''} onClick={() => setTab('mass')}><Church size={19}/>القداس الشهري</button>
      <button type="button" className={tab === 'notebook' ? 'active' : ''} onClick={() => setTab('notebook')}><BookOpen size={19}/>النوتة الروحية</button>
    </nav>
    {error && <div className="notice">{error}</div>}
    {success && <div className="attendance-success">{success}</div>}
    {tab === 'mass' ? <section className="spiritual-panel">
      <div className="spiritual-panel-heading"><Church size={23}/><h2>القداس الشهري</h2></div>
      {canManage ? <>
        <label className="spiritual-admin-cohort">اختر الدفعة
          <select value={selectedAdminCohort} onChange={event => { setSelectedAdminCohort(event.target.value); setDetailTrainee('') }}>
            {cohorts.map(cohort => <option key={cohort.id} value={cohort.id}>{cohort.name} · {cohort.year}</option>)}
          </select>
        </label>
        {loading || adminLoading ? <div className="admin-empty"><LoaderCircle size={18}/> جارٍ تحميل بيانات القداسات...</div>
          : !selectedAdminCohort ? <div className="admin-empty">لا توجد دفعات مسجلة حتى الآن.</div>
          : !adminRows.length ? <div className="admin-empty">لا يوجد متدربون مسجلون في هذه الدفعة.</div>
          : <>
            <div className="spiritual-report-toolbar">
              <label>نطاق التقرير
                <select value={reportMode} onChange={event => { setReportMode(event.target.value as 'all' | 'single'); setDetailTrainee('') }}>
                  <option value="all">كل المتدربين</option><option value="single">متدرب واحد</option>
                </select>
              </label>
              {reportMode === 'single' && <label>اختر المتدرب
                <select value={selectedReportTrainee} onChange={event => { setSelectedReportTrainee(event.target.value); setDetailTrainee(event.target.value) }}>
                  {adminRows.map(person => <option key={person.id} value={person.id}>{person.full_name}</option>)}
                </select>
              </label>}
              <label>حالة التقييم
                <select value={reportStatus} onChange={event => setReportStatus(event.target.value as 'all' | 'accepted' | 'below')}>
                  <option value="all">كل الحالات</option><option value="accepted">مقبول فقط</option><option value="below">أقل من الحد فقط</option>
                </select>
              </label>
            </div>
            <details className="spiritual-report-content-dropdown">
              <summary>أقسام التقرير المراد طباعتها</summary>
              <div className="spiritual-report-content-options">
                <label><input type="checkbox" checked={includeSummary} onChange={event => setIncludeSummary(event.target.checked)}/>ملخص وإحصائيات إجمالية</label>
                <label><input type="checkbox" checked={includeStatus} onChange={event => setIncludeStatus(event.target.checked)}/>حالة كل متدرب (مقبول / أقل من الحد)</label>
                <label><input type="checkbox" checked={includeMonths} onChange={event => setIncludeMonths(event.target.checked)}/>تفاصيل الشهور الـ 12</label>
              </div>
            </details>
            <div className="spiritual-report-summary">
              <div><span>عدد المتدربين في التقرير</span><strong>{reportRows.length}</strong></div>
              <div><span>مقبول / أقل من الحد</span><strong>{acceptedCount} / {belowCount}</strong></div>
              <div><span>معيار القبول</span><strong>9 من 12 (75%)</strong></div>
            </div>
            <button type="button" className="spiritual-export-btn" onClick={exportMassReport}><FileText size={16}/> تصدير PDF / طباعة</button>
            <div className="spiritual-admin-list">
              {reportRows.map(person => <article className="spiritual-admin-row spiritual-report-row" key={person.id}>
                <div className="spiritual-report-person">
                  <strong>{person.full_name}</strong>
                  <span>{person.count} / 12 قداس · {person.rate}%</span>
                  <small className={person.count >= ACCEPTABLE_MASSES ? 'spiritual-accepted' : 'spiritual-below'}>
                    {person.count >= ACCEPTABLE_MASSES ? <CheckCircle2 size={14}/> : <XCircle size={14}/>}
                    {person.count >= ACCEPTABLE_MASSES ? 'مقبول' : 'أقل من الحد المقبول'}
                  </small>
                </div>
                <div className="spiritual-report-actions">
                  <div className="spiritual-admin-rate"><strong>{person.rate}%</strong><small>{person.count} من 12</small></div>
                  <button type="button" className="spiritual-details-btn" onClick={() => { setDetailTrainee(current => current === person.id ? '' : person.id); setReportMode('single'); setSelectedReportTrainee(person.id) }}>
                    <FileText size={14}/>{detailTrainee === person.id ? 'إخفاء التفاصيل' : 'تفاصيل'}
                  </button>
                </div>
              </article>)}
            </div>
            {selectedDetail && reportMode === 'single' && <section className="spiritual-trainee-detail">
              <div className="spiritual-detail-heading"><div><strong>{selectedDetail.full_name}</strong><span>سجل القداسات الشهري</span></div><span className={selectedDetail.count >= ACCEPTABLE_MASSES ? 'spiritual-accepted' : 'spiritual-below'}>{selectedDetail.count} / 12 · {selectedDetail.rate}%</span></div>
              <div className="spiritual-detail-months">
                {months.map((month, index) => {
                  const attended = Boolean(selectedDetail.months[index + 1])
                  return <div className="spiritual-detail-month" key={month}>
                    <span>{month}</span>
                    <strong className={attended ? 'spiritual-accepted' : 'spiritual-below'}>{attended ? 'حضر' : 'لم يسجل'}</strong>
                  </div>
                })}
              </div>
            </section>}
          </>}
      </> : loading ? <div className="admin-empty"><LoaderCircle size={18}/> جارٍ تحميل تسجيلاتك...</div> : role !== 'trainee' ? <div className="admin-empty">سجّل الدخول أولًا لفتح المتابعة الروحية.</div> : <>
        <div className="spiritual-month-list">
          {months.map((month, index) => {
            const monthNumber = index + 1
            const isDirty = Boolean(draft[monthNumber]) !== Boolean(saved[monthNumber])
            return <div className="spiritual-month-row" key={month}>
              <label className="spiritual-month-choice">
                <input type="checkbox" checked={Boolean(draft[monthNumber])} onChange={event => setDraft(current => ({ ...current, [monthNumber]: event.target.checked }))}/>
                <span>{month}</span>
              </label>
              {isDirty ? <button className="spiritual-save-btn" type="button" onClick={() => void saveMonth(monthNumber)} disabled={savingMonth !== null}><Save size={15}/>{savingMonth === monthNumber ? 'جارٍ الحفظ...' : 'Save'}</button> : <span className="spiritual-save-placeholder" aria-hidden="true"/>}
            </div>
          })}
        </div>
      </>}
    </section> : <section className="spiritual-panel spiritual-notebook-panel">
      <div className="spiritual-panel-heading"><BookOpen size={23}/><h2>النوتة الروحية</h2></div>
      <div className="spiritual-notebook-placeholder"><BookOpen size={34}/><strong>النوتة الروحية</strong><p>هنجهّز الشهور والبنود والأعداد والمرفقات من ملف Excel المعتمد بعد رفعه، من غير ما نفترض أي بنود من عندنا.</p></div>
    </section>}
  </section>
}
