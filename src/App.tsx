import { useEffect, useState, type FormEvent, type ReactNode } from 'react'
import { Anchor, BookOpen, Church, CalendarCheck, ClipboardList, Home, LogIn, Menu, Megaphone, Settings, ShieldCheck, Users, X, ChevronLeft, FileText, Award, Bell, Eye, EyeOff } from 'lucide-react'
import { supabase } from './supabase'
import AdminDashboard from './AdminDashboard'
import CurrentCohort from './CurrentCohort'
import SessionsPage from './SessionsPage'
import AssignmentsPage from './AssignmentsPage'
import AttendancePage from './AttendancePage'
import SpiritualFollowupPage from './SpiritualFollowupPage'
import UserManagementPage from './UserManagementPage'
import LibraryPage from './LibraryPage'

type Page = 'home' | 'library' | 'assignments' | 'attendance' | 'spiritual' | 'cohort' | 'sessions' | 'admin' | 'users'
const nav: {id:Page; label:string; icon: typeof Home}[] = [
  {id:'home',label:'الرئيسية',icon:Home},{id:'sessions',label:'اللقاءات والمحاضرات',icon:CalendarCheck},{id:'library',label:'مكتبة المحاضرات',icon:BookOpen},{id:'assignments',label:'التكليفات',icon:ClipboardList},{id:'attendance',label:'الحضور',icon:CalendarCheck},{id:'spiritual',label:'المتابعة الروحية',icon:Church},{id:'cohort',label:'الدفعة الحالية',icon:Users},{id:'admin',label:'الإدارة',icon:Settings},{id:'users',label:'إدارة المستخدمين',icon:ShieldCheck}
]

export default function App() {
  const [page,setPage] = useState<Page>('home')
  const [menu,setMenu] = useState(false)
  const [showLogin,setShowLogin] = useState(false)
  const [authMode,setAuthMode] = useState<'login'|'register'|'forgot'|'reset'>('login')
  const [authTab,setAuthTab] = useState<'google'|'email'>('email')
  const [fullName,setFullName] = useState('')
  const [email,setEmail] = useState('')
  const [password,setPassword] = useState('')
  const [confirmPassword,setConfirmPassword] = useState('')
  const [showPassword,setShowPassword] = useState(false)
  const [rememberMe,setRememberMe] = useState(false)
  const [notice,setNotice] = useState('')
  const [userRole,setUserRole] = useState<'super_admin'|'admin'|'trainee'|null>(null)
  const [userName,setUserName] = useState('')
  const [signedIn,setSignedIn] = useState(false)

  async function loadProfile(userId: string) {
    if (!supabase) return
    const {data,error} = await supabase.from('profiles').select('role, full_name').eq('id',userId).single()
    if (error) { setNotice('تم تسجيل الدخول، لكن تعذر تحميل صلاحيات الحساب.'); return }
    setUserRole(data.role)
    setUserName(data.full_name || '')
  }

  useEffect(() => {
    if (!supabase) return
    supabase.auth.getSession().then(({data}) => {
      const session = data.session
      setSignedIn(Boolean(session))
      if (session?.user) void loadProfile(session.user.id)
    })
    const {data:{subscription}} = supabase.auth.onAuthStateChange((event,session) => {
      setSignedIn(Boolean(session))
      if (event === 'PASSWORD_RECOVERY') {
        setAuthMode('reset')
        setShowLogin(true)
        setNotice('اكتب كلمة المرور الجديدة لحسابك.')
      } else if (event === 'SIGNED_IN' && (window.location.hash.includes('access_token') || window.location.hash.includes('token_hash') || window.location.search.includes('code='))) {
        setNotice('تم تأكيد بريدك الإلكتروني بنجاح. حسابك جاهز للاستخدام.')
        setShowLogin(false)
        window.history.replaceState({}, document.title, window.location.pathname)
      }
      if (session?.user) {
        Promise.resolve().then(() => loadProfile(session.user.id))
      } else {
        setUserRole(null)
        setUserName('')
      }
    })
    return () => subscription.unsubscribe()
  }, [])

  async function signOut() {
    if (!supabase) return
    const {error} = await supabase.auth.signOut()
    if (error) setNotice(error.message)
    else { setNotice('تم تسجيل الخروج.'); setPage('home') }
  }

  async function signInWithGoogle() {
    if (!supabase) { setNotice('تعذر الاتصال بقاعدة البيانات.'); return }
    setNotice('')
    const {error} = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: window.location.origin }
    })
    if (error) setNotice('تعذر تسجيل الدخول باستخدام Google: ' + error.message)
  }

  async function signIn(e: FormEvent) {
    e.preventDefault()
    if (!supabase) { setNotice('المنصة في مرحلة التجهيز. سيتم تفعيل تسجيل الحسابات بعد ربط قاعدة البيانات.'); return }
    localStorage.setItem('horus_remember_me', rememberMe ? 'true' : 'false')
    const {data,error} = await supabase.auth.signInWithPassword({email,password})
    if (error) { setNotice(error.message); return }
    setNotice('تم تسجيل الدخول بنجاح.')
    setShowLogin(false)
    setSignedIn(true)
    if (data.user) await loadProfile(data.user.id)
  }

  async function signUp(e: FormEvent) {
    e.preventDefault()
    if (!supabase) { setNotice('تعذر الاتصال بقاعدة البيانات.'); return }
    const {data,error} = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { data: { full_name: fullName.trim() }, emailRedirectTo: `${window.location.origin}/` }
    })
    if (error) { setNotice('لم نتمكن من إنشاء الحساب: ' + error.message); return }
    setPassword('')
    setFullName('')
    if (data.session && data.user) {
      setSignedIn(true)
      await loadProfile(data.user.id)
      setNotice('تم إنشاء حساب المتدرب وتسجيل الدخول بنجاح.')
      setShowLogin(false)
    } else {
      setAuthMode('login')
      setNotice('تم إنشاء الحساب. افتح رسالة التأكيد، وسيتم إرجاعك تلقائيًا إلى Horus Leaders بعد التحقق من بريدك الإلكتروني.')
    }
  }

  async function sendPasswordReset(e: FormEvent) {
    e.preventDefault()
    if (!supabase) { setNotice('تعذر الاتصال بقاعدة البيانات.'); return }
    const {error} = await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/` })
    if (error) setNotice('تعذر إرسال رابط الاستعادة: ' + error.message)
    else setNotice('لو البريد مسجل عندنا، هتوصلك رسالة فيها رابط آمن لتغيير كلمة المرور.')
  }

  async function updatePassword(e: FormEvent) {
    e.preventDefault()
    if (password !== confirmPassword) { setNotice('كلمتا المرور غير متطابقتين.'); return }
    if (!supabase) { setNotice('تعذر الاتصال بقاعدة البيانات.'); return }
    const {error} = await supabase.auth.updateUser({password})
    if (error) { setNotice('تعذر تحديث كلمة المرور: ' + error.message); return }
    setPassword('')
    setConfirmPassword('')
    setAuthMode('login')
    setNotice('تم تغيير كلمة المرور بنجاح. تقدر تسجل الدخول الآن.')
  }

  function openAuth(register = false) {
    setAuthMode(register ? 'register' : 'login')
    setNotice('')
    setPassword('')
    setShowLogin(true)
  }

  const current = nav.find(n=>n.id===page)!
  return <div className="app-shell">
    <aside className={`sidebar ${menu?'open':''}`}>
      <div className="brand"><div className="brand-mark"><img src="/horus-logo.webp" alt="شعار مجموعة حورس البحرية"/></div><div><b>HORUS LEADERS</b><small>مجموعة حورس البحرية</small></div><button className="close-menu" onClick={()=>setMenu(false)} aria-label="إغلاق"><X/></button></div>
      <div className="side-caption">مساحة التدريب</div>
      <nav>{nav.filter(item=>(item.id!=='admin'||userRole==='admin'||userRole==='super_admin')&&(item.id!=='users'||userRole==='super_admin')).map(item=>{const Icon=item.icon;return <button key={item.id} className={`nav-item ${page===item.id?'active':''}`} onClick={()=>{setPage(item.id);setMenu(false)}}><Icon size={19}/><span>{item.label}</span>{page===item.id&&<ChevronLeft size={16} className="nav-arrow"/>}</button>})}</nav>
      <div className="sidebar-bottom"><div className="support-card"><ShieldCheck size={19}/><b>رحلة إعداد القادة</b><p>نتعلم، نخدم، ونقود بروح الفريق.</p></div><small>الإصدار التجريبي 0.1</small></div>
    </aside>
    {menu&&<button className="scrim" onClick={()=>setMenu(false)} aria-label="إغلاق القائمة"/>}
    <main className="main-area">
      <header className="topbar"><button className="icon-btn mobile-menu" onClick={()=>setMenu(true)} aria-label="القائمة"><Menu/></button><div className="breadcrumb"><img className="topbar-horus-logo" src="/horus-logo.webp" alt="شعار مجموعة حورس البحرية"/><strong className="topbar-brand-name">Horus Leaders</strong><span>/</span> {current.label}</div><div className="top-actions"><button className="icon-btn" aria-label="الإشعارات"><Bell size={19}/><i/></button>{signedIn ? <><span className="breadcrumb">{userName || (userRole==='super_admin'?'مدير النظام':userRole==='admin'?'مدير المنصة':'متدرب')} · {userRole==='super_admin'?'Super Admin':userRole==='admin'?'Admin':'Trainee'}</span><button className="login-btn" onClick={signOut}>تسجيل الخروج</button></> : <><button className="login-btn" onClick={()=>openAuth(false)}><LogIn size={17}/> دخول المتدربين</button><button className="login-btn register-top-btn" onClick={()=>openAuth(true)}>إنشاء حساب</button></>}</div></header>
      <div className="content">
        {page!=='home'&&<div className="section-brand-strip" aria-label="شعارات المجموعة والكنيسة"><img className="church-section-logo" src="/church-logo.webp" alt="صورة السيدة العذراء مريم"/><img className="horus-section-logo" src="/horus-logo.webp" alt="شعار مجموعة حورس البحرية"/></div>}
        {notice&&!showLogin&&<div className="notice">{notice}</div>}
        {page==='home'&&<>
          <section className="welcome"><div className="welcome-copy"><span className="eyebrow">LEADERS PREPARATION SECTOR</span><h1>أهلاً بيك في <em>Horus Leaders</em></h1><p>مساحتك للتعلم والتدريب ومتابعة رحلتك في إعداد القادة.</p><button className="gold-btn" onClick={()=>openAuth(false)}>ابدأ رحلتك <ChevronLeft size={17}/></button></div><div className="welcome-art"><div className="orbit orbit-one"/><div className="orbit orbit-two"/><div className="compass"><img src="/horus-logo.webp" alt="شعار مجموعة حورس البحرية"/></div><span className="star s1">✦</span><span className="star s2">✧</span></div></section>
          <div className="section-heading"><div><span className="eyebrow">YOUR TRAINING SPACE</span><h2>كل اللي تحتاجه في مكان واحد</h2></div><span className="live-pill"><i/> مساحة التدريب</span></div>
          <section className="feature-grid">
            <Feature icon={<BookOpen/>} title="مكتبة المحاضرات" desc="المحتوى الأساسي والمراجع متاحة للرجوع إليها في أي وقت." tag="تعلم" onClick={()=>setPage('library')}/>
            <Feature icon={<ClipboardList/>} title="التكليفات والاختبارات" desc="تابع المطلوب منك وسلّم التكليفات واعرف تقييمك." tag="تطبيق" onClick={()=>setPage('assignments')}/>
            <Feature icon={<CalendarCheck/>} title="الحضور والمتابعة" desc="سجل حضورك وتابع تقدمك خلال البرنامج التدريبي." tag="متابعة" onClick={()=>setPage('attendance')}/>
            <Feature icon={<Users/>} title="دفعتك التدريبية" desc="اعرف مواعيد اللقاءات وآخر الإعلانات الخاصة بدفعتك." tag="مجتمع" onClick={()=>setPage('cohort')}/>
          </section>
          <section className="bottom-grid"><div className="panel announcement"><div className="panel-icon"><Megaphone size={20}/></div><div><span className="eyebrow">ANNOUNCEMENTS</span><h3>الإعلانات والتنبيهات</h3><p>هنا هتظهر أخبار المجموعة ومواعيد اللقاءات وأي تحديثات مهمة.</p></div><span className="coming">قريبًا</span></div><div className="panel progress-panel"><div className="progress-top"><div><span className="eyebrow">YOUR JOURNEY</span><h3>رحلتك التدريبية</h3></div><Award size={24}/></div><div className="progress-track"><span/></div><small>سجّل دخولك لمتابعة تقدمك</small></div></section>
        </>}
        {page==='users'&&userRole!=='super_admin' ? <section className="page-panel"><h1>غير مصرح بالدخول</h1><p>إدارة المستخدمين متاحة للمدير الأعلى فقط.</p></section> : page==='users' ? <UserManagementPage/> : page==='admin'&&userRole!=='admin'&&userRole!=='super_admin' ? <section className="page-panel"><h1>غير مصرح بالدخول</h1><p>هذه الصفحة مخصصة لمدير المنصة فقط.</p><button className="outline-btn" onClick={()=>setPage('home')}>العودة للرئيسية</button></section> : page==='admin' ? <AdminDashboard/> : page==='cohort' ? <CurrentCohort signedIn={signedIn}/> : page==='sessions' ? <SessionsPage role={userRole}/> : page==='assignments' ? <AssignmentsPage role={userRole}/> : page==='attendance' ? <AttendancePage role={userRole}/> : page==='spiritual' ? <SpiritualFollowupPage role={userRole}/> : page==='library' ? <LibraryPage role={userRole}/> : page!=='home'&&<section className="page-panel"><div className="page-icon"><current.icon size={28}/></div><span className="eyebrow">HORUS LEADERS</span><h1>{current.label}</h1><p>{pageDescription(page)}</p><div className="empty-state"><div className="empty-icon"><FileText size={30}/></div><b>المساحة دي تحت التجهيز</b><span>هنضيف المحتوى والبيانات بعد ربط قاعدة البيانات وتجهيز حسابات الإدارة.</span><button className="outline-btn" onClick={()=>setPage('home')}>العودة للرئيسية</button></div></section>}
        <footer><span>© 2026 Horus Leaders</span><span>مجموعة حورس البحرية – قطاع إعداد قادة</span></footer>
      </div>
    </main>
    {showLogin&&<div className="modal-backdrop" onClick={()=>setShowLogin(false)}><div className="login-modal" onClick={e=>e.stopPropagation()}><button className="modal-close" onClick={()=>setShowLogin(false)}><X/></button><div className="modal-brand"><div className="brand-mark"><Anchor/></div><span className="eyebrow">{authMode==='register'?'JOIN HORUS LEADERS':'WELCOME BACK'}</span><h2>{authMode==='register'?'إنشاء حساب متدرب':authMode==='forgot'?'استعادة كلمة المرور':authMode==='reset'?'تعيين كلمة مرور جديدة':'تسجيل الدخول'}</h2><p>{authMode==='register'?'سجّل بياناتك للانضمام إلى المنصة':authMode==='forgot'?'اكتب بريدك الإلكتروني لإرسال رابط استعادة كلمة المرور':authMode==='reset'?'اختار كلمة مرور جديدة لحسابك':'ادخل على حسابك لمتابعة رحلتك التدريبية'}</p></div>{(authMode==='login'||authMode==='register')&&<div className="auth-method-tabs" role="tablist" aria-label="طريقة تسجيل الدخول"><button type="button" role="tab" aria-selected={authTab==='google'} className={authTab==='google'?'selected':''} onClick={()=>{setAuthTab('google');setNotice('')}}><span className="google-letter">G</span>Google Account</button><button type="button" role="tab" aria-selected={authTab==='email'} className={authTab==='email'?'selected':''} onClick={()=>{setAuthTab('email');setNotice('')}}><span className="email-tab-icon">✉</span>E-mail</button></div>}{(authMode==='forgot'||authMode==='reset'||authTab==='email')&&<form onSubmit={authMode==='register'?signUp:authMode==='forgot'?sendPasswordReset:authMode==='reset'?updatePassword:signIn}>{authMode==='register'&&<><label>الاسم بالكامل</label><input type="text" placeholder="الاسم كما سيظهر في المنصة" value={fullName} onChange={e=>setFullName(e.target.value)} required maxLength={100}/></>}{authMode!=='reset'&&<><label>البريد الإلكتروني</label><input type="email" placeholder="name@example.com" value={email} onChange={e=>setEmail(e.target.value)} required/></>}{(authMode==='login'||authMode==='register'||authMode==='reset')&&<><label>كلمة المرور</label><div className="password-field"><input type={showPassword ? "text" : "password"} placeholder="••••••••" value={password} onChange={e=>setPassword(e.target.value)} required minLength={8}/><button type="button" className="password-toggle" onClick={()=>setShowPassword(value=>!value)} aria-label={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"} title={showPassword ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"}>{showPassword ? <EyeOff size={18}/> : <Eye size={18}/>}</button></div></>}{authMode==='reset'&&<><label>تأكيد كلمة المرور</label><input type="password" placeholder="أعد كتابة كلمة المرور" value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)} required minLength={8}/></>}{authMode==='login'&&<label className="remember-me"><input className="remember-checkbox" type="checkbox" checked={rememberMe} onChange={e=>setRememberMe(e.target.checked)}/><span>تذكرني على هذا الجهاز</span></label>}<button className="gold-btn full" type="submit">{authMode==='register'?'إنشاء الحساب':authMode==='forgot'?'إرسال رابط الاستعادة':authMode==='reset'?'حفظ كلمة المرور الجديدة':'تسجيل الدخول'} <ChevronLeft size={17}/></button></form>}{(authMode==='login'||authMode==='register')&&authTab==='google'&&<div className="google-auth-panel"><p>{authMode==='register'?'أنشئ حسابك على Horus Leaders باستخدام حساب Google.':'استخدم حساب Google لتسجيل الدخول إلى Horus Leaders.'}</p><button type="button" className="google-auth-button" onClick={signInWithGoogle}><span className="google-letter">G</span>{authMode==='register'?'Sign up with Google':'Sign in with Google'}</button></div>}{notice&&<div className="notice">{notice}</div>}{authMode==='login'&&<button className="auth-switch" onClick={()=>{setAuthMode('forgot');setNotice('')}}>نسيت كلمة المرور؟</button>}{authMode==='forgot'&&<button className="auth-switch" onClick={()=>{setAuthMode('login');setAuthTab('email');setNotice('')}}>العودة لتسجيل الدخول</button>}{authMode==='reset'&&<button className="auth-switch" onClick={()=>{setAuthMode('login');setAuthTab('email');setNotice('');setPassword('');setConfirmPassword('')}}>العودة لتسجيل الدخول</button>}{(authMode==='login'||authMode==='register')&&<button className="auth-switch" onClick={()=>{setAuthMode(authMode==='register'?'login':'register');setAuthTab('email');setNotice('');setPassword('')}}>{authMode==='register'?'عندك حساب بالفعل؟ سجّل الدخول':'مستخدم جديد؟ أنشئ حساب متدرب'}</button>}<small className="privacy-note">كل حساب جديد يحصل تلقائيًا على صلاحية متدرب فقط. لا نطلب مستندات إثبات هوية.</small></div></div>}
  </div>
}

function Feature({icon,title,desc,tag,onClick}:{icon:ReactNode;title:string;desc:string;tag:string;onClick:()=>void}){return <button className="feature-card" onClick={onClick}><div className="feature-top"><div className="feature-icon">{icon}</div><span>{tag}</span></div><h3>{title}</h3><p>{desc}</p><div className="feature-link">استكشف <ChevronLeft size={16}/></div></button>}
function pageDescription(page:Page){return ({sessions:'مواعيد اللقاءات وتفاصيلها وروابطها والمواد التعليمية الخاصة بكل دفعة.',library:'المحاضرات الأساسية والمراجع والمواد التدريبية المشتركة بين الدفعات.',assignments:'التكليفات المطلوبة ومواعيد التسليم والاختبارات والتقييمات.',attendance:'متابعة الحضور والغياب وسجل المشاركة في اللقاءات.',spiritual:'متابعة القداسات والنوتة الروحية.',cohort:'معلومات الدفعة الحالية ومواعيد اللقاءات والإعلانات.',admin:'إدارة المتدربين والمحتوى والدفعات والتقارير.',users:'إدارة الحسابات والأدوار وسجل تغييرات الصلاحيات.',home:''})[page]}
