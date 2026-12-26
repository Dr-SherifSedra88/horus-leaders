import { useEffect, useMemo, useState } from 'react'
import { Church, BookOpen, Save, LoaderCircle, RefreshCw, FileText, CheckCircle2, XCircle, Printer } from 'lucide-react'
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
  const [printSummary, setPrintSummary] = useState(true)
  const [printMonthlyDetails, setPrintMonthlyDetails] = useState(false)
  const [printStatus, setPrintStatus] = useState(true)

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
        supabase!.from('profiles').select('id,full_name').in('id', traineeIds),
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

  const reportRows = useMemo(() => reportMode === 'single'
    ? adminRows.filter(person => person.id === selectedReportTrainee)
    : adminRows, [adminRows, reportMode, selectedReportTrainee])
  const selectedDetail = adminRows.find(person => person.id === detailTrainee) ?? null
  const reportAttendanceTotal = reportRows.reduce((total, person) => total + person.count, 0)
  const reportPossibleTotal = reportRows.length * 12
  const reportOverallRate = reportPossibleTotal ? Math.round((reportAttendanceTotal / reportPossibleTotal) * 1000) / 10 : 0
  const reportAcceptedCount = reportRows.filter(person => person.count >= ACCEPTABLE_MASSES).length
  const reportBelowCount = reportRows.length - reportAcceptedCount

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
              <label>نوع التقرير
                <select value={reportMode} onChange={event => { setReportMode(event.target.value as 'all' | 'single'); setDetailTrainee('') }}>
                  <option value="all">كل المتدربين</option>
                  <option value="single">متدرب واحد</option>
                </select>
              </label>
              {reportMode === 'single' && <label>اختر المتدرب
                <select value={selectedReportTrainee} onChange={event => { setSelectedReportTrainee(event.target.value); setDetailTrainee(event.target.value) }}>
                  {adminRows.map(person => <option key={person.id} value={person.id}>{person.full_name}</option>)}
                </select>
              </label>}
            </div>
            <div className="spiritual-report-summary">
              <div><span>عدد المتدربين في التقرير</span><strong>{reportRows.length}</strong></div>
              <div><span>معيار القبول</span><strong>9 من 12 (75%)</strong></div>
            </div>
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
            {selectedDetail && <section className="spiritual-trainee-detail">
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
            <section className="spiritual-export-panel">
              <div className="spiritual-export-heading"><div><strong>تجهيز التقرير للطباعة</strong><span>اختار البيانات اللي محتاج تظهر في النسخة النهائية.</span></div><Printer size={21}/></div>
              <div className="spiritual-export-options">
                <label><input type="checkbox" checked={printSummary} onChange={event => setPrintSummary(event.target.checked)}/> ملخص وإحصائيات إجمالية</label>
                <label><input type="checkbox" checked={printStatus} onChange={event => setPrintStatus(event.target.checked)}/> حالة كل متدرب (مقبول / أقل من الحد)</label>
                <label><input type="checkbox" checked={printMonthlyDetails} onChange={event => setPrintMonthlyDetails(event.target.checked)}/> تفاصيل الشهور الـ 12 لكل متدرب</label>
              </div>
              <button type="button" className="spiritual-export-btn" onClick={() => window.print()} disabled={!reportRows.length}><Printer size={16}/> طباعة / حفظ PDF</button>
            </section>
            <section className="spiritual-print-report" aria-hidden="true">
              <header className="spiritual-print-header">
                <div><strong>مجموعة حورس البحرية</strong><span>قطاع إعداد قادة · المتابعة الروحية</span></div>
                <div><strong>تقرير القداسات الشهرية</strong><span>{cohorts.find(item => item.id === selectedAdminCohort)?.name ?? ''}</span></div>
              </header>
              {printSummary && <div className="spiritual-print-summary">
                <div><span>عدد المتدربين</span><strong>{reportRows.length}</strong></div>
                <div><span>إجمالي القداسات المسجلة</span><strong>{reportAttendanceTotal} من {reportPossibleTotal}</strong></div>
                <div><span>نسبة الحضور الإجمالية</span><strong>{reportOverallRate}%</strong></div>
                <div><span>مقبول / أقل من الحد</span><strong>{reportAcceptedCount} / {reportBelowCount}</strong></div>
              </div>}
              <table className="spiritual-print-table">
                <thead><tr>
                  <th>المتدرب</th><th>عدد القداسات</th><th>النسبة</th>
                  {printStatus && <th>التقييم</th>}
                  {printMonthlyDetails && months.map(month => <th key={month}>{month}</th>)}
                </tr></thead>
                <tbody>{reportRows.map(person => <tr key={person.id}>
                  <td>{person.full_name}</td><td>{person.count} / 12</td><td>{person.rate}%</td>
                  {printStatus && <td>{person.count >= ACCEPTABLE_MASSES ? 'مقبول' : 'أقل من الحد المقبول'}</td>}
                  {printMonthlyDetails && months.map((month, index) => <td key={month}>{person.months[index + 1] ? 'حضر' : '—'}</td>)}
                </tr>)}</tbody>
              </table>
              <footer className="spiritual-print-footer"><span>تم إنشاء التقرير من منصة Horus Leaders</span><span>{new Date().toLocaleDateString('ar-EG')}</span></footer>
            </section>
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
