import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react'
import { BookOpen, Search, Upload, Download, Trash2, FileText, RefreshCw, X, Eye, EyeOff, FolderOpen } from 'lucide-react'
import { supabase } from './supabase'

type LibraryItem = { id:string; title:string; description:string|null; item_type:string; file_path:string|null; external_url:string|null; is_core:boolean; cohort_id:string|null; published:boolean; created_at:string; mime_type?:string|null; file_size?:number|null }
const MAX_SIZE = 20 * 1024 * 1024
const ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.txt,.csv,.jpg,.jpeg,.png,.webp,.gif'
function sizeLabel(size:number|null|undefined){return size ? size >= 1024*1024 ? (size/1024/1024).toFixed(1)+' MB' : (size/1024).toFixed(0)+' KB' : 'رابط خارجي'}
export default function LibraryPage({role}:{role:'super_admin'|'admin'|'trainee'|null}){
 const canManage=role==='admin'||role==='super_admin'
 const [items,setItems]=useState<LibraryItem[]>([])
 const [loading,setLoading]=useState(true)
 const [saving,setSaving]=useState(false)
 const [query,setQuery]=useState('')
 const [filter,setFilter]=useState<'all'|'published'|'draft'>('all')
 const [showForm,setShowForm]=useState(false)
 const [title,setTitle]=useState('')
 const [description,setDescription]=useState('')
 const [file,setFile]=useState<File|null>(null)
 const [error,setError]=useState('')
 const [success,setSuccess]=useState('')
 const load=useCallback(async()=>{
  if(!supabase){setError('تعذر الاتصال بقاعدة البيانات.');setLoading(false);return}
  setLoading(true);setError('')
  const {data,error}=await supabase.from('library_items').select('id,title,description,item_type,file_path,external_url,is_core,cohort_id,published,created_at,mime_type,file_size').order('created_at',{ascending:false})
  if(error)setError('تعذر تحميل المكتبة: '+error.message)
  setItems((data??[]) as LibraryItem[]);setLoading(false)
 },[])
 useEffect(()=>{void load()},[load])
 const visible=useMemo(()=>items.filter(item=>(filter==='all'||(filter==='published'?item.published:!item.published))&&((item.title+' '+(item.description??'')).toLowerCase().includes(query.toLowerCase()))),[items,filter,query])
 function reset(){setTitle('');setDescription('');setFile(null);setShowForm(false)}
 async function addItem(e:FormEvent){
  e.preventDefault();if(!supabase||!canManage||!title.trim())return
  if(!file){setError('اختار الملف المطلوب رفعه.');return}
  if(file.size>MAX_SIZE){setError('حجم الملف أكبر من 20 ميجابايت.');return}
  setSaving(true);setError('');setSuccess('')
  const safe=file.name.replace(/[^a-zA-Z0-9._-]/g,'_').slice(-100)||'library-file'
  const path=crypto.randomUUID()+'/'+safe
  const {error:uploadError}=await supabase.storage.from('library-files').upload(path,file,{contentType:file.type||undefined,upsert:false})
  if(uploadError){setSaving(false);setError('تعذر رفع الملف: '+uploadError.message);return}
  const {data:user}=await supabase.auth.getUser()
  const {error:insertError}=await supabase.from('library_items').insert({title:title.trim(),description:description.trim()||null,item_type:'file',file_path:path,is_core:true,published:true,created_by:user.user?.id??null})
  if(insertError){await supabase.storage.from('library-files').remove([path]);setSaving(false);setError('تم رفع الملف لكن تعذر تسجيله: '+insertError.message);return}
  setSaving(false);reset();setSuccess('تمت إضافة الملف إلى المكتبة بنجاح.');await load()
 }
 async function openItem(item:LibraryItem){
  if(!supabase)return
  if(item.external_url){window.open(item.external_url,'_blank','noopener,noreferrer');return}
  if(!item.file_path)return
  const {data,error}=await supabase.storage.from('library-files').createSignedUrl(item.file_path,300)
  if(error||!data?.signedUrl){setError('تعذر فتح الملف: '+(error?.message??'الرابط غير متاح.'));return}
  window.open(data.signedUrl,'_blank','noopener,noreferrer')
 }
 async function togglePublished(item:LibraryItem){
  if(!supabase||!canManage)return
  const {error}=await supabase.from('library_items').update({published:!item.published}).eq('id',item.id)
  if(error){setError('تعذر تحديث حالة النشر: '+error.message);return}
  setItems(current=>current.map(row=>row.id===item.id?{...row,published:!row.published}:row))
 }
 async function removeItem(item:LibraryItem){
  if(!supabase||!canManage)return
  if(!window.confirm('حذف "'+item.title+'" من المكتبة نهائيًا؟'))return
  if(item.file_path){const {error}=await supabase.storage.from('library-files').remove([item.file_path]);if(error){setError('تعذر حذف الملف من التخزين: '+error.message);return}}
  const {error}=await supabase.from('library_items').delete().eq('id',item.id)
  if(error){setError('تعذر حذف سجل الملف: '+error.message);return}
  setItems(current=>current.filter(row=>row.id!==item.id));setSuccess('تم حذف الملف من المكتبة.')
 }
 return <section className="page-panel library-page">
  <div className="library-heading"><div><div className="page-icon"><BookOpen size={28}/></div><span className="eyebrow">HORUS LEADERS · RESOURCE CENTER</span><h1>مكتبة المحاضرات</h1><p>المصدر الرئيسي للملفات والمراجع التدريبية المشتركة.</p></div><button className="outline-btn" onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/> تحديث</button></div>
  {error&&<div className="notice">{error}</div>}{success&&<div className="admin-success">{success}</div>}
  <div className="library-toolbar"><div className="library-search"><Search size={17}/><input value={query} onChange={e=>setQuery(e.target.value)} placeholder="ابحث باسم الملف أو وصفه..."/></div><select value={filter} onChange={e=>setFilter(e.target.value as typeof filter)}><option value="all">كل الملفات</option><option value="published">منشور</option><option value="draft">غير منشور</option></select>{canManage&&<button className="gold-btn" onClick={()=>{setShowForm(v=>!v);setError('')}}><Upload size={16}/> رفع ملف للمكتبة</button>}</div>
  {showForm&&canManage&&<form className="library-upload-form" onSubmit={addItem}><div className="library-form-title"><strong>إضافة ملف جديد للمكتبة</strong><button type="button" onClick={reset} aria-label="إغلاق"><X size={18}/></button></div><label>اسم الملف أو عنوانه<input value={title} onChange={e=>setTitle(e.target.value)} required maxLength={180} placeholder="مثال: دليل إعداد القادة"/></label><label>وصف مختصر (اختياري)<textarea value={description} onChange={e=>setDescription(e.target.value)} rows={2} placeholder="نبذة عن محتوى الملف..."/></label><label className="library-file-picker">الملف<span><Upload size={16}/> {file?file.name:'اختيار ملف من الجهاز'}</span><input type="file" accept={ACCEPT} onChange={e=>setFile(e.target.files?.[0]??null)}/><small>PDF وWord وExcel وPowerPoint والصور والملفات النصية · 20 MB كحد أقصى.</small></label><div className="library-form-actions"><button className="gold-btn" type="submit" disabled={saving||!file}>{saving?'جارٍ الرفع والحفظ...':'حفظ في المكتبة'}</button><button type="button" className="outline-btn" onClick={reset}>إلغاء</button></div></form>}
  <div className="library-summary"><span><FolderOpen size={16}/> إجمالي الملفات</span><strong>{items.length}</strong><span>النتائج المعروضة: {visible.length}</span></div>
  {loading?<div className="admin-empty">جارٍ تحميل المكتبة...</div>:visible.length===0?<div className="empty-state"><div className="empty-icon"><FileText size={30}/></div><b>{items.length?'لا توجد نتائج مطابقة':'المكتبة لسه فاضية'}</b><span>{items.length?'جرّب تغيير كلمات البحث أو الفلتر.':'ابدأ برفع الملفات الأساسية، وبعدها هنربطها باللقاءات مباشرة.'}</span></div>:<div className="library-list">{visible.map(item=><article className="library-item" key={item.id}><div className="library-file-icon"><FileText size={21}/></div><div className="library-item-info"><strong>{item.title}</strong>{item.description&&<p>{item.description}</p>}<small>{sizeLabel(item.file_size)} · {new Date(item.created_at).toLocaleDateString('ar-EG')}</small></div><span className={item.published?'library-status published':'library-status'}>{item.published?'منشور':'مسودة'}</span><div className="library-item-actions"><button type="button" onClick={()=>void openItem(item)} title="فتح أو تنزيل"><Download size={16}/></button>{canManage&&<><button type="button" onClick={()=>void togglePublished(item)} title={item.published?'إخفاء عن المتدربين':'نشر للمتدربين'}>{item.published?<EyeOff size={16}/>:<Eye size={16}/>}</button><button type="button" onClick={()=>void removeItem(item)} title="حذف"><Trash2 size={16}/></button></>}</div></article>)}</div>}
 </section>
}
