import { useEffect, useState } from 'react'
import { Church, BookOpen, FileSpreadsheet, Save, LoaderCircle } from 'lucide-react'
import { supabase } from './supabase'

type SpiritualTab = 'mass' | 'notebook'
type MassRecord = { month_number: number; attended: boolean }
const months = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر']

export default function SpiritualFollowupPage() {
  const [tab, setTab] = useState<SpiritualTab>('mass')
  const [loading, setLoading] = useState(true)
  const [savingMonth, setSavingMonth] = useState<number | null>(null)
  const [cohortId, setCohortId] = useState('')
  const [traineeId, setTraineeId] = useState('')
  const [saved, setSaved] = useState<Record<number, boolean>>({})
  const [draft, setDraft] = useState<Record<number, boolean>>({})
  const [error, setError] = useState('')
  const [success, setSuccess] = useState('')

  useEffect(() => {
    let active = true
    async function load() {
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
      if (recordsError) setError('تعذر تحميل تسجيلات القداسات. تأكد من تطبيق إعداد قاعدة البيانات الخاص بالقسم. ' + recordsError.message)
      else {
        const values = Object.fromEntries(((records ?? []) as MassRecord[]).map(row => [row.month_number, row.attended]))
        setSaved(values)
        setDraft(values)
      }
      setCohortId(enrollment.cohort_id)
      setTraineeId(userData.user.id)
      setLoading(false)
    }
    void load()
    return () => { active = false }
  }, [])

  async function saveMonth(monthNumber: number) {
    if (!supabase || !cohortId || !traineeId) return
    setSavingMonth(monthNumber); setError(''); setSuccess('')
    const attended = Boolean(draft[monthNumber])
    const { error: saveError } = await supabase.from('spiritual_mass_attendance').upsert({
      cohort_id: cohortId, trainee_id: traineeId, month_number: monthNumber, attended,
      updated_at: new Date().toISOString()
    }, { onConflict: 'cohort_id,trainee_id,month_number' })
    setSavingMonth(null)
    if (saveError) setError('تعذر حفظ تسجيل الشهر: ' + saveError.message)
    else {
      setSaved(current => ({ ...current, [monthNumber]: attended }))
      setSuccess('تم حفظ تسجيل ' + months[monthNumber - 1] + '.')
    }
  }

  function exportReport() {
    const attended = months.map((month, index) => ({ month, attended: Boolean(saved[index + 1]) }))
    const count = attended.filter(row => row.attended).length
    const rate = Math.round((count / 12) * 1000) / 10
    const escape = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    const rows = attended.map(row => '<tr><td>' + escape(row.month) + '</td><td>' + (row.attended ? 'حضر' : 'لم يسجل حضور') + '</td></tr>').join('')
    const html = '<!doctype html><html lang="ar" dir="rtl"><head><meta charset="utf-8"><title>تقرير القداس الشهري</title><style>body{font-family:Arial,Tahoma,sans-serif;color:#172b4d;padding:24px}h1{color:#172b4d;border-bottom:3px solid #d8b66d;padding-bottom:12px}table{width:100%;border-collapse:collapse;margin-top:20px}th,td{padding:12px;border:1px solid #d9dee7;text-align:right}th{background:#101d35;color:#d8b66d}.summary{background:#f7f3e9;padding:14px;border:1px solid #d8b66d;border-radius:8px}</style></head><body><h1>تقرير القداس الشهري – Horus Leaders</h1><div class="summary">عدد القداسات المسجلة: <b>' + count + ' من 12</b> · نسبة الحضور: <b>' + rate + '%</b></div><table><thead><tr><th>الشهر</th><th>الحالة</th></tr></thead><tbody>' + rows + '</tbody></table></body></html>'
    const blob = new Blob(['\ufeff', html], { type: 'application/vnd.ms-excel;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url; link.download = 'Horus-Spiritual-Monthly-Mass-Report.xls'; link.click()
    URL.revokeObjectURL(url)
  }

  const attendanceCount = months.filter((_, index) => saved[index + 1]).length
  const attendanceRate = Math.round((attendanceCount / 12) * 1000) / 10

  return <section className="spiritual-page" dir="rtl">
    <div className="spiritual-heading">
      <div><span className="eyebrow">HORUS LEADERS · SPIRITUAL FOLLOW-UP</span><h1>المتابعة الروحية</h1></div>
    </div>
    <nav className="spiritual-tabs" aria-label="أقسام المتابعة الروحية">
      <button type="button" className={tab === 'mass' ? 'active' : ''} onClick={() => setTab('mass')}><Church size={19}/>القداس الشهري</button>
      <button type="button" className={tab === 'notebook' ? 'active' : ''} onClick={() => setTab('notebook')}><BookOpen size={19}/>النوتة الروحية</button>
    </nav>
    {error && <div className="notice">{error}</div>}
    {success && <div className="attendance-success">{success}</div>}
    {tab === 'mass' ? <section className="spiritual-panel">
      <div className="spiritual-panel-heading"><Church size={23}/><h2>القداس الشهري</h2></div>
      {loading ? <div className="admin-empty"><LoaderCircle size={18}/> جارٍ تحميل تسجيلاتك...</div> : <div className="spiritual-month-list">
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
      </div>}
      <div className="spiritual-report-summary"><div><span>القداسات المسجلة</span><strong>{attendanceCount} / 12</strong></div><div><span>نسبة الحضور</span><strong>{attendanceRate}%</strong></div></div>
      <button className="spiritual-export-btn" type="button" onClick={exportReport} disabled={loading || !traineeId}><FileSpreadsheet size={17}/> تصدير تقرير القداسات</button>
    </section> : <section className="spiritual-panel spiritual-notebook-panel">
      <div className="spiritual-panel-heading"><BookOpen size={23}/><h2>النوتة الروحية</h2></div>
      <div className="spiritual-notebook-placeholder"><BookOpen size={34}/><strong>النوتة الروحية</strong><p>هنجهّز الشهور والبنود والأعداد والمرفقات من ملف Excel المعتمد بعد رفعه، من غير ما نفترض أي بنود من عندنا.</p></div>
    </section>}
  </section>
}
