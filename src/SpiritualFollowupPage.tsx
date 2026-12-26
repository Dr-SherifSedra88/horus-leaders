import { useEffect, useState } from 'react'
import { Church, BookOpen, Save, LoaderCircle, RefreshCw, Users } from 'lucide-react'
import { supabase } from './supabase'

type SpiritualTab = 'mass' | 'notebook'
type Role = 'super_admin' | 'admin' | 'trainee' | null
type MassRecord = { cohort_id: string; trainee_id: string; month_number: number; attended: boolean }
type Cohort = { id: string; name: string; year: number; status: string }
type Enrollment = { cohort_id: string; trainee_id: string }
type Trainee = { id: string; full_name: string }
type AdminRow = { id: string; full_name: string; count: number; rate: number }
const months = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر']

export default function SpiritualFollowupPage({ role }: { role: Role }) {
  const canManage = role === 'admin' || role === 'super_admin'
  const [tab, setTab] = useState<SpiritualTab>('mass')
  const [loading, setLoading] = useState(true)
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

    async function loadAdmin() {
      if (!supabase) { setError('تعذر الاتصال بقاعدة البيانات.'); setLoading(false); return }
      const [cohortResult, enrollmentResult, profileResult, recordResult] = await Promise.all([
        supabase.from('cohorts').select('id,name,year,status').order('year', { ascending: false }),
        supabase.from('enrollments').select('cohort_id,trainee_id'),
        supabase.from('profiles').select('id,full_name').eq('role', 'trainee'),
        supabase.from('spiritual_mass_attendance').select('cohort_id,trainee_id,month_number,attended')
      ])
      if (!active) return
      const failed = [cohortResult, enrollmentResult, profileResult, recordResult].find(result => result.error)
      if (failed?.error) {
        setError('تعذر تحميل متابعة القداسات للإدارة: ' + failed.error.message)
        setLoading(false)
        return
      }
      const loadedCohorts = (cohortResult.data ?? []) as Cohort[]
      setCohorts(loadedCohorts)
      const initialCohort = loadedCohorts.find(item => item.status === 'active')?.id ?? loadedCohorts[0]?.id ?? ''
      setSelectedAdminCohort(current => current && loadedCohorts.some(item => item.id === current) ? current : initialCohort)
      const enrollments = (enrollmentResult.data ?? []) as Enrollment[]
      const trainees = (profileResult.data ?? []) as Trainee[]
      const records = (recordResult.data ?? []) as MassRecord[]
      const traineeMap = new Map(trainees.map(person => [person.id, person.full_name || 'متدرب بدون اسم']))
      const rowsByCohort = new Map<string, AdminRow[]>()
      for (const enrollment of enrollments) {
        const fullName = traineeMap.get(enrollment.trainee_id)
        if (!fullName) continue
        const count = records.filter(record => record.cohort_id === enrollment.cohort_id && record.trainee_id === enrollment.trainee_id && record.attended).length
        const rows = rowsByCohort.get(enrollment.cohort_id) ?? []
        rows.push({ id: enrollment.trainee_id, full_name: fullName, count, rate: Math.round((count / 12) * 1000) / 10 })
        rowsByCohort.set(enrollment.cohort_id, rows)
      }
      setAdminRows(rowsByCohort.get(initialCohort) ?? [])
      setLoading(false)
    }

    setLoading(true)
    setError('')
    if (canManage) void loadAdmin()
    else if (role === 'trainee') void loadTrainee()
    else setLoading(false)
    return () => { active = false }
  }, [canManage, role])

  useEffect(() => {
    if (!canManage || !selectedAdminCohort || !supabase) return
    let active = true
    async function loadSelectedCohort() {
      const [enrollmentResult, profileResult, recordResult] = await Promise.all([
        supabase!.from('enrollments').select('cohort_id,trainee_id').eq('cohort_id', selectedAdminCohort),
        supabase!.from('profiles').select('id,full_name').eq('role', 'trainee'),
        supabase!.from('spiritual_mass_attendance').select('cohort_id,trainee_id,month_number,attended').eq('cohort_id', selectedAdminCohort)
      ])
      if (!active) return
      const failed = [enrollmentResult, profileResult, recordResult].find(result => result.error)
      if (failed?.error) { setError('تعذر تحميل بيانات الدفعة: ' + failed.error.message); return }
      const traineeMap = new Map(((profileResult.data ?? []) as Trainee[]).map(person => [person.id, person.full_name || 'متدرب بدون اسم']))
      const records = (recordResult.data ?? []) as MassRecord[]
      setAdminRows(((enrollmentResult.data ?? []) as Enrollment[]).flatMap(enrollment => {
        const fullName = traineeMap.get(enrollment.trainee_id)
        if (!fullName) return []
        const count = records.filter(record => record.trainee_id === enrollment.trainee_id && record.attended).length
        return [{ id: enrollment.trainee_id, full_name: fullName, count, rate: Math.round((count / 12) * 1000) / 10 }]
      }))
    }
    void loadSelectedCohort()
    return () => { active = false }
  }, [canManage, selectedAdminCohort])

  async function saveMonth(monthNumber: number) {
    if (!supabase || !cohortId || !traineeId) return
    setSavingMonth(monthNumber); setError(''); setSuccess('')
    const attended = Boolean(draft[monthNumber])
    const { error: saveError } = await supabase.from('spiritual_mass_attendance').upsert({
      cohort_id: cohortId, trainee_id: traineeId, month_number: monthNumber, attended,
      updated_at: new Date().toISOString()
    }, { onConflict: 'cohort_id,trainee_id,month_number' })
    setSavingMonth(null)
    if (saveError) {
      const missingTable = saveError.code === '42P01' || /spiritual_mass_attendance.*does not exist/i.test(saveError.message)
      setError(missingTable
        ? 'جدول القداسات لم يتم إنشاؤه في قاعدة البيانات بعد. يلزم تطبيق ملف supabase/spiritual_followup.sql في Supabase SQL Editor أولًا.'
        : 'تعذر حفظ تسجيل الشهر: ' + saveError.message)
    } else {
      setSaved(current => ({ ...current, [monthNumber]: attended }))
      setSuccess('تم حفظ تسجيل ' + months[monthNumber - 1] + '.')
    }
  }

  const attendanceCount = months.filter((_, index) => saved[index + 1]).length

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
          <select value={selectedAdminCohort} onChange={event => setSelectedAdminCohort(event.target.value)}>
            {cohorts.map(cohort => <option key={cohort.id} value={cohort.id}>{cohort.name} · {cohort.year}</option>)}
          </select>
        </label>
        {loading ? <div className="admin-empty"><LoaderCircle size={18}/> جارٍ تحميل بيانات القداسات...</div>
          : !selectedAdminCohort ? <div className="admin-empty">لا توجد دفعات مسجلة حتى الآن.</div>
          : !adminRows.length ? <div className="admin-empty">لا يوجد متدربون مسجلون في هذه الدفعة.</div>
          : <div className="spiritual-admin-list">{adminRows.map(person => <article className="spiritual-admin-row" key={person.id}>
            <div><strong>{person.full_name}</strong><span>{person.count} من 12 قداس</span></div>
            <div className="spiritual-admin-rate"><strong>{person.rate}%</strong><small>نسبة الحضور</small></div>
          </article>)}</div>}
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
