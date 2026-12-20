const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
let D;const KEY='myteacher.v1',ACC='myteacher.accounts',DATA=['students','groups','lessons','att','pays','onboarded','seq'];
const blank=()=>({students:[],groups:[],lessons:[],att:{},pays:[],onboarded:false,seq:1000});
let cur=sessionStorage.getItem('mt-cur')||'',token=sessionStorage.getItem('mt-token')||'',loaded=false,dirty=false,saveT=null;
const rd=k=>{try{return JSON.parse(localStorage.getItem(k))}catch(e){return null}};
D=Object.assign({user:{name:'Teacher'}},blank());
/* الداتا بتتحفظ على السيرفر (قاعدة البيانات)، ونسخة احتياطية في المتصفح */
async function api(path,method='GET',body){
const r=await fetch(path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
let j=null;try{j=await r.json()}catch(e){}
if(!r.ok){const e=new Error(j&&typeof j.detail==='string'?j.detail:'حدث خطأ، حاول مرة أخرى');e.status=r.status;throw e}
return j}
const payload=()=>Object.fromEntries(DATA.map(k=>[k,D[k]]));
const save=()=>{if(!cur||!loaded)return;try{localStorage.setItem('myteacher.backup.'+cur,JSON.stringify(payload()))}catch(e){}
dirty=true;clearTimeout(saveT);saveT=setTimeout(flush,500)};
async function flush(){clearTimeout(saveT);if(!dirty||!token||!loaded)return;dirty=false;
try{await api('/api/state','PUT',{data:payload()})}catch(e){if(e.status===401)return sessionLost();dirty=true;saveT=setTimeout(flush,5000)}}
window.addEventListener('pagehide',()=>{if(dirty&&token&&loaded)try{fetch('/api/state',{method:'PUT',keepalive:true,headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({data:payload()})})}catch(e){}});
function clearSession(){clearTimeout(saveT);token='';cur='';loaded=false;dirty=false;authed=false;Object.assign(D,blank());['mt-auth','mt-cur','mt-user','mt-token'].forEach(k=>sessionStorage.removeItem(k))}
function sessionLost(){clearSession();authMode='login';render();toast('انتهت الجلسة، سجّل دخولك تاني')}
/* أول مرة على السيرفر: لو فيه بيانات قديمة محفوظة في المتصفح بنفس الاسم، بنرفعها */
function legacyData(name){const d=rd('myteacher.data.'+name.trim().toLowerCase());
if(!d||!((d.students&&d.students.length)||(d.groups&&d.groups.length)))return null;
const old=rd(ACC)||rd(KEY)||{};let mx=Number(old.seq)||1000;
[d.students,d.groups,d.lessons,d.pays].forEach(a=>(a||[]).forEach(x=>{const n=parseInt(String(x.id).replace(/\D/g,''),10);if(n>mx)mx=n}));
d.seq=mx;return d}
async function loadState(){const r=await api('/api/state');let d=r.data,mig=false;
if(!d){d=legacyData(me);mig=!!d}
Object.assign(D,blank(),d||{});loaded=true;if(mig){dirty=true;flush();toast('تم نقل بياناتك القديمة للسيرفر')}}
const today=()=>new Date().toLocaleDateString('sv'),nowMin=()=>{const d=new Date();return d.getHours()*60+d.getMinutes()};
const tm=t=>{const[h,m]=t.split(':').map(Number);return h*60+m};
const money=n=>Number(n||0).toLocaleString('en')+' ج.م';
let view='home',hdate=today(),authed=false,date=today(),q='',gf='',af='',sel=null;
const stu=id=>D.students.find(s=>s.id===id);
const toast=m=>{const t=document.createElement('div');t.className='toast';t.textContent=m;document.body.append(t);setTimeout(()=>t.remove(),2600)};
function lstatus(l){if(l.cancelled)return'Cancelled';const t=today();if(l.date>t)return'Upcoming';if(l.date<t)return'Completed';const n=nowMin();return n<tm(l.start)?'Upcoming':n<tm(l.end)?'Progress':'Completed'}
const AR={Present:'حاضر',Late:'متأخر',Absent:'غائب',Excused:'بعذر',Upcoming:'قادمة',Progress:'جارية الآن',Completed:'منتهية',Cancelled:'ملغاة'},T=x=>AR[x]||x,lname=s=>T(s);
const akey=(l,s)=>l+'_'+s,getA=(l,s)=>D.att[akey(l,s)];
function lessonPrice(l){return Number(l.price)||0}
/* notifications: one per attendance event, never duplicated */
function setAtt(l,s,status,silent){const k=akey(l.id,s.id),cur=D.att[k];
if(cur&&cur.status===status)return;
D.att[k]={status,time:status==='Present'||status==='Late'?new Date().toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}):(cur&&cur.time)||''};
save()}
function autoAbsent(){let ch=0;const t=today(),n=nowMin();
D.lessons.forEach(l=>{if(l.cancelled)return;const due=l.date<t||(l.date===t&&n>=tm(l.start)+30);if(!due)return;
l.students.forEach(id=>{const s=stu(id);if(s&&!getA(l.id,id)){setAtt(l,s,'Absent');ch++}})});if(ch&&authed)render()}
setInterval(autoAbsent,20000);
/* checkin */
function checkin(code){code=code.trim().toUpperCase();const s=D.students.find(x=>x.id===code);if(!s)return{err:'لا يوجد طالب بهذا الرقم: '+esc(code)};
const t=today(),n=nowMin();const ls=D.lessons.filter(l=>l.date===t&&!l.cancelled&&l.students.includes(s.id)).sort((a,b)=>tm(a.start)-tm(b.start));
const l=ls.find(x=>n<tm(x.end)&&!(getA(x.id,s.id)&&['Present','Late'].includes(getA(x.id,s.id).status)))||ls.find(x=>n<tm(x.end));
if(!l)return{s,err:'لا توجد حصة للطالب '+esc(s.name)+' الآن.'};
const cur=getA(l.id,s.id);if(cur&&['Present','Late'].includes(cur.status))return{s,l,done:cur.status,time:cur.time};
const status=n<=tm(l.start)+0?'Present':(cur&&cur.status==='Absent')?'Late':n<=tm(l.start)+30?(n>tm(l.start)?'Late':'Present'):'Late';
setAtt(l,s,status);return{s,l,done:status,time:D.att[akey(l.id,s.id)].time,fresh:1}}
/* finance */
function fin(s){let att=0,abs=0,due=0;D.lessons.forEach(l=>{if(!l.students.includes(s.id))return;const a=getA(l.id,s.id);if(!a)return;if(a.status==='Present'||a.status==='Late'){att++;due+=lessonPrice(l)}else if(a.status==='Absent')abs++});
const paid=D.pays.filter(p=>p.sid===s.id).reduce((a,p)=>a+p.amt,0);return{att,abs,paid,out:Math.max(0,due-paid),due}}
const initials=s=>s.name.split(' ').map(w=>w[0]).slice(0,2).join('').toUpperCase();
const av=s=>s.photo?`<img class="avatar" src="${s.photo}" alt="">`:`<span class="avatar">${esc(initials(s))}</span>`;
const copy=id=>{navigator.clipboard&&navigator.clipboard.writeText(id).then(()=>toast('تم نسخ '+id)).catch(()=>toast(id))};
/* views */
function render(){const r=$('#root');if(!authed){r.innerHTML=authHtml();bindAuth();return}if(!D.onboarded&&!D.groups.length){r.innerHTML=welcomeHtml();bindWelcome();return}
const tabs=[['home','📋 جدولي'],['groups','👥 المجموعات'],['students','🎓 الطلاب'],['attendance','✅ الحضور']];
r.innerHTML=`<div class="app"><nav><h1><span class="logo">MT</span>My Teacher<small>${esc(me||'مكتب المدرس الخاص')}</small></h1>${tabs.map(t=>`<a tabindex="0" role="button" data-v="${t[0]}" class="${view===t[0]?'on':''}">${t[1]}</a>`).join('')}<a tabindex="0" role="button" data-v="out" style="margin-top:auto">🚪 تسجيل الخروج</a></nav><main class="enter">${({home,dashboard,groups,students,schedule,attendance,payments})[view]()}</main></div>`;
r.querySelectorAll('nav a').forEach(a=>{const go=async()=>{if(a.dataset.v==='out'){await flush();api('/api/auth/logout','POST').catch(()=>{});clearSession();view='home';sel=null}else{view=a.dataset.v;sel=null}render()};a.onclick=go;a.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();go()}}});
bind()}
let authMode=null,me=sessionStorage.getItem('mt-user')||'';
function authHtml(){const su=(authMode||'login')==='signup';
return`<div class="login auth"><form class="card" id="af"><div class="logo big-logo">MT</div><h2 style="text-align:center">${su?'إنشاء حساب جديد':'تسجيل الدخول'}</h2><p class="muted" style="text-align:center">${su?'أنشئ حسابك للبدء في إدارة طلابك وحصصك.':'أهلًا بعودتك. سجّل دخولك لمتابعة جدولك.'}</p><label>الاسم<input id="au" required autocomplete="username"></label><label>كلمة المرور<input id="ap" type="password" required minlength="6" autocomplete="${su?'new-password':'current-password'}"></label>${su?'<label>تأكيد كلمة المرور<input id="ap2" type="password" required minlength="6" autocomplete="new-password"></label>':''}<p id="ae" style="color:var(--bad);min-height:1.4em" role="alert"></p><button class="btn" style="width:100%">${su?'إنشاء الحساب':'دخول'}</button><p class="muted" style="text-align:center;margin-top:14px">${su?'لديك حساب؟':'ليس لديك حساب؟'} <a href="#" id="sw" class="linkbtn">${su?'تسجيل الدخول':'إنشاء حساب'}</a></p></form></div>`}
function bindAuth(){const su=(authMode||'login')==='signup';
$('#sw').onclick=e=>{e.preventDefault();authMode=su?'login':'signup';render()};
$('#af').onsubmit=async e=>{e.preventDefault();const nm=$('#au').value.trim(),p=$('#ap').value,err=t=>{$('#ae').textContent=t},btn=$('#af button');
if(su&&p!==$('#ap2').value)return err('كلمتا المرور غير متطابقتين.');
btn.disabled=true;err('');
try{if(su)await api('/api/auth/register','POST',{name:nm,password:p});
const res=await api('/api/auth/login','POST',{name:nm,password:p});
token=res.token;cur=String(res.teacher.id);me=res.teacher.name;
sessionStorage.setItem('mt-token',token);sessionStorage.setItem('mt-cur',cur);sessionStorage.setItem('mt-user',me);sessionStorage.setItem('mt-auth','1');
await loadState();authed=true;authMode=null;autoAbsent();render()}
catch(x){btn.disabled=false;err(x instanceof TypeError?'تعذّر الاتصال بالسيرفر. اتأكدي إنه شغال.':x.message)}}}
async function hash(s){try{const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));return[...new Uint8Array(b)].map(x=>x.toString(16).padStart(2,'0')).join('')}catch(e){return btoa(s)}}
function dashboard(){const t=today(),ym=t.slice(0,7),tl=D.lessons.filter(l=>l.date===t&&!l.cancelled).sort((a,b)=>a.start.localeCompare(b.start));
let pre=0,ab=0;tl.forEach(l=>l.students.forEach(id=>{const a=getA(l.id,id);if(a&&(a.status==='Present'||a.status==='Late'))pre++;if(a&&a.status==='Absent')ab++}));
const monthInc=D.pays.filter(p=>p.date.startsWith(ym)).reduce((a,p)=>a+p.amt,0),tot=D.pays.reduce((a,p)=>a+p.amt,0),out=D.students.reduce((a,s)=>a+fin(s).out,0);
const months=[...Array(6)].map((_,i)=>{const d=new Date();d.setMonth(d.getMonth()-5+i,1);const k=d.toLocaleDateString('sv').slice(0,7);return{k,l:d.toLocaleString('ar-EG',{month:'short'}),v:D.pays.filter(p=>p.date.startsWith(k)).reduce((a,p)=>a+p.amt,0)}});const mx=Math.max(1,...months.map(m=>m.v));
const c={Present:0,Late:0,Absent:0,Excused:0};Object.values(D.att).forEach(a=>c[a.status]++);const ct=Math.max(1,Object.values(c).reduce((a,b)=>a+b,0));
const up=D.lessons.filter(l=>!l.cancelled&&(l.date>t)).sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start)).slice(0,4);
const rec=Object.entries(D.att).slice(-5).reverse();
return`<h2>لوحة التحكم</h2><div class="grid g4">${[['إجمالي الطلاب',D.students.length],["حصص اليوم",tl.length],['دخل هذا الشهر',money(monthInc)],['المدفوعات المحصّلة',money(tot)],['الحاضرون اليوم',pre],['الغائبون اليوم',ab]].map(x=>`<div class="card stat"><b>${x[1]}</b><span>${x[0]}</span></div>`).join('')}</div><br>
<div class="grid g2"><div class="card"><h3>جدول اليوم</h3>${tl.map(lessonCard).join('')||'<p class="muted">لا توجد حصص اليوم.</p>'}</div>

<div class="card"><h3>الدخل الشهري</h3><div class="bars">${months.map(m=>`<div><i style="height:${Math.round(m.v/mx*100)}px"></i>${m.l}</div>`).join('')}</div></div>
<div class="card"><h3>إحصائيات الحضور</h3><div class="stack">${Object.keys(c).map(k=>`<span class="${k}" style="width:${c[k]/ct*100}%"></span>`).join('')}</div><p class="row">${Object.keys(c).map(k=>`<span><span class="pill ${k}">${T(k)}</span> ${c[k]}</span>`).join('')}</p></div>
<div class="card"><h3>آخر حضور</h3>${rec.map(([k,a])=>{const[lid,sid]=k.split('_');const s=stu(sid);return s?`<div>${esc(s.name)} <span class="pill ${a.status}">${T(a.status)}</span> <span class="muted">${a.time}</span></div>`:''}).join('')||'<p class="muted">لا توجد سجلات بعد.</p>'}</div>
<div class="card"><h3>آخر المدفوعات</h3>${D.pays.slice(0,5).map(p=>`<div>${esc(stu(p.sid)?.name||'طالب محذوف')} <b>${money(p.amt)}</b> <span class="muted">${p.date}</span></div>`).join('')||'<p class="muted">لا توجد مدفوعات بعد.</p>'}</div></div>
<br><div class="card"><h3>إجراءات سريعة</h3><div class="row"><button class="btn" data-act="newGroup">إضافة مجموعة</button><button class="btn" data-act="newStudent">إضافة طالب</button><button class="btn alt" data-act="newLesson">إضافة حصة إضافية</button><button class="btn alt" data-act="goAtt">تسجيل حضور طالب</button><button class="btn alt" data-act="newPay">تسجيل دفعة</button></div></div>`}
function lessonCard(l){const st=lstatus(l);return`<div class="lesson ${st}"><b>${l.title?esc(l.title):'حصة'}</b> <span class="pill ${st}">${lname(st)}</span><br><span class="muted">${l.date} · ${l.start}–${l.end} (${tm(l.end)-tm(l.start)} دقيقة) · ${l.students.length} طالب · ${money(l.price)}</span><br>${l.students.map(i=>esc(stu(i)?.name||'?')).join(', ')}<div class="row" style="margin-top:6px"><button class="btn alt sm" data-edit="${l.id}">تعديل</button>${l.cancelled?'':`<button class="btn alt sm" data-cancel="${l.id}">إلغاء الحصة</button>`}</div></div>`}
function students(){if(sel)return profile(stu(sel));
const list=D.students.filter(s=>(!q||(s.name+s.id).toLowerCase().includes(q.toLowerCase()))&&(!gf||s.grade===gf)&&(!af||D.lessons.some(l=>l.date===today()&&l.students.includes(s.id)&&getA(l.id,s.id)?.status===af)));
const gr=[...new Set(D.students.map(s=>s.grade))];
return`<h2>الطلاب</h2><div class="card"><div class="row"><input id="q" placeholder="ابحث بالاسم أو رقم الطالب" value="${esc(q)}"><select id="gf"><option value="">كل الصفوف</option>${gr.map(g=>`<option ${g===gf?'selected':''}>${esc(g)}</option>`).join('')}</select><button class="btn" data-act="newStudent">إضافة طالب</button></div></div><br><div class="card scroll"><table><tr><th>الطالب</th><th>الرقم</th><th>المجموعة</th><th>الصف</th><th></th></tr>${list.map(s=>`<tr><td>${av(s)}${esc(s.name)}</td><td><span class="sid" data-copy="${s.id}" title="نسخ الرقم">${s.id}</span></td><td>${esc(gname(s))}</td><td>${esc(s.grade)}</td><td><button class="btn alt sm" data-open="${s.id}">الملف</button> <button class="btn alt sm" data-editS="${s.id}">تعديل</button> <button class="btn red sm" data-del="${s.id}">حذف</button></td></tr>`).join('')||'<tr><td colspan="5" class="muted">لا يوجد طلاب. أضف أول طالب ليحصل على رقم.</td></tr>'}</table></div>`}
function profile(s){const f=fin(s),ls=D.lessons.filter(l=>l.students.includes(s.id)).sort((a,b)=>b.date.localeCompare(a.date));
return`<button class="btn alt" data-act="back">العودة للطلاب</button><br><br><div class="card"><div class="row" style="align-items:flex-start"><div>${av(s)}<b style="font-size:20px">${esc(s.name)}</b><p>رقم الطالب <span class="sid" data-copy="${s.id}" title="نسخ الرقم">${s.id}</span></p><div id="qr" data-id="${s.id}" style="background:#fff;display:inline-block;padding:4px;border-radius:8px"></div><br><button class="btn alt sm" id="qrp" style="margin-top:6px">طباعة بطاقة QR</button><p class="muted">${esc(gname(s))} · ${esc(s.grade)}${s.phone?`<br>هاتف الطالب: ${esc(s.phone)}`:''}</p></div>
<div class="grid g4">${[['حضر',f.att],['غاب',f.abs],['المدفوع',money(f.paid)]].map(x=>`<div class="card stat"><b>${x[1]}</b><span>${x[0]}</span></div>`).join('')}</div></div></div><br>
<div class="grid g2"><div class="card scroll"><h3>سجل الحضور</h3><table><tr><th>التاريخ</th><th>الوقت</th><th>الحالة</th></tr>${ls.map(l=>{const a=getA(l.id,s.id);return`<tr><td>${l.date}</td><td>${l.start}</td><td>${a?`<span class="pill ${a.status}">${T(a.status)}</span>`:'<span class="muted">لم يُسجّل</span>'}</td></tr>`}).join('')||'<tr><td class="muted">لا توجد حصص بعد.</td></tr>'}</table></div>
<div class="card scroll"><h3>سجل المدفوعات</h3><table><tr><th>التاريخ</th><th>المبلغ</th></tr>${D.pays.filter(p=>p.sid===s.id).map(p=>`<tr><td>${p.date}</td><td>${money(p.amt)}</td></tr>`).join('')||'<tr><td class="muted">لا توجد مدفوعات بعد.</td></tr>'}</table></div></div>`}
function schedule(){const d=new Date(date+'T00:00');const wk=[...Array(7)].map((_,i)=>{const x=new Date(d);x.setDate(d.getDate()-((d.getDay()+6)%7)+i);return x.toLocaleDateString('sv')});
return`<h2>الجدول</h2><div class="card"><div class="row"><input type="date" id="dt" value="${date}"><button class="btn alt" data-act="prev">الأسبوع السابق</button><button class="btn alt" data-act="next">الأسبوع التالي</button><button class="btn" data-act="newLesson">إضافة حصة</button></div></div><br><div class="grid" style="grid-template-columns:repeat(auto-fit,minmax(200px,1fr))">${wk.map(w=>`<div class="card"><b>${new Date(w+'T00:00').toLocaleDateString('ar-EG',{weekday:'long',day:'numeric',month:'short'})}</b>${w===today()?' <span class="pill Progress">اليوم</span>':''}<br><br>${D.lessons.filter(l=>l.date===w).sort((a,b)=>a.start.localeCompare(b.start)).map(lessonCard).join('')||'<span class="muted">فارغ</span>'}</div>`).join('')}</div>`}
function attendance(){const t=today(),ls=D.lessons.filter(l=>l.date===t&&!l.cancelled).sort((a,b)=>a.start.localeCompare(b.start));
return`<h2>الحضور</h2><div class="card"><label>رقم الطالب<input class="big" id="sidin" placeholder="اكتب رقم الطالب ثم اضغط Enter" autofocus autocomplete="off"></label><div id="res"></div></div><br><div class="card"><h3>مسح رمز QR</h3><div class="row"><button class="btn" id="scanbtn">تشغيل الكاميرا للمسح</button><button class="btn alt" id="scanstop" style="display:none">إيقاف الكاميرا</button></div><video id="vid" playsinline muted style="display:none;width:100%;max-width:420px;border-radius:10px;margin-top:10px"></video><canvas id="cv" style="display:none"></canvas></div><br><div class="card scroll"><h3>حصص اليوم</h3><p class="muted">الطالب الذي لا يسجّل حضوره بعد 30 دقيقة من بداية الحصة يُسجّل غائبًا تلقائيًا.</p><table><tr><th>الحصة</th><th>الطالب</th><th>الحالة</th><th>وقت الوصول</th><th>تصحيح</th></tr>${ls.flatMap(l=>l.students.map(id=>{const s=stu(id);if(!s)return'';const a=getA(l.id,id);return`<tr><td>${l.start}–${l.end}</td><td>${esc(s.name)}</td><td>${a?`<span class="pill ${a.status}">${T(a.status)}</span>`:'<span class="muted">في الانتظار</span>'}</td><td>${a?.time||''}</td><td><select data-fix="${l.id}|${id}"><option value="">اختر الحالة</option>${['Present','Late','Absent','Excused'].map(x=>`<option value="${x}">${T(x)}</option>`).join('')}</select></td></tr>`})).join('')||'<tr><td class="muted">لا توجد حصص اليوم.</td></tr>'}</table></div>`}
function payments(){return`<h2>المدفوعات</h2><div class="card"><button class="btn" data-act="newPay">تسجيل دفعة</button></div><br><div class="card scroll"><table><tr><th>الطالب</th><th>المستحق حتى الآن</th><th>المدفوع</th><th>المتبقي</th></tr>${D.students.map(s=>{const f=fin(s);return`<tr><td>${esc(s.name)}</td><td>${money(f.due)}</td><td>${money(f.paid)}</td><td>${money(f.out)}</td></tr>`}).join('')||'<tr><td class="muted">لا يوجد طلاب بعد.</td></tr>'}</table></div><br><div class="card scroll"><h3>سجل المدفوعات</h3><table><tr><th>التاريخ</th><th>الطالب</th><th>المبلغ</th></tr>${D.pays.map(p=>`<tr><td>${p.date}</td><td>${esc(stu(p.sid)?.name||'طالب محذوف')}</td><td>${money(p.amt)}</td></tr>`).join('')||'<tr><td class="muted">لا توجد مدفوعات بعد.</td></tr>'}</table></div>`}
/* QR scanning */
let stream=null,lastCode='',lastT=0;
async function startScan(){try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}})}catch(e){toast('الكاميرا محظورة. يرجى السماح بالوصول للكاميرا ثم المحاولة مرة أخرى.');return}attachVid();tick()}
function attachVid(){const v=$('#vid');if(!v||!stream)return;v.srcObject=stream;v.style.display='block';v.play().catch(()=>{});$('#scanbtn').style.display='none';$('#scanstop').style.display=''}
function stopScan(){stream&&stream.getTracks().forEach(t=>t.stop());stream=null;render()}
function tick(){if(!stream)return;const v=$('#vid');if(!v){stream.getTracks().forEach(t=>t.stop());stream=null;return}
if(v.readyState>=2&&window.jsQR){const c=$('#cv'),x=c.getContext('2d',{willReadFrequently:true});c.width=v.videoWidth;c.height=v.videoHeight;x.drawImage(v,0,0);const r=jsQR(x.getImageData(0,0,c.width,c.height).data,c.width,c.height);
if(r&&r.data){const code=r.data.trim().toUpperCase(),now=Date.now();if(code!==lastCode||now-lastT>6000){lastCode=code;lastT=now;handleScan(code)}}}requestAnimationFrame(tick)}
function handleScan(code){const r=checkin(code);
render();const res=$('#res');if(!res)return;
if(r.err&&!r.s){res.innerHTML=`<p style="color:var(--bad)">${r.err}</p>`;return}
const body=r.err?`<p style="color:var(--bad)">${r.err}</p>`:`<p>${r.fresh?'تم تسجيل الحضور':'تم تسجيل الحضور مسبقًا'}: <span class="pill ${r.done}">${T(r.done)}</span> الساعة ${r.time}<br>الحصة ${r.l.start}–${r.l.end}</p>`;
res.innerHTML=`<div class="card">${av(r.s)}<b>${esc(r.s.name)}</b> <span class="muted">${r.s.id}</span>${body}</div>`;
}
/* home: Arabic weekly timetable */
function home(){const d=new Date(hdate+'T00:00'),st=new Date(d);st.setDate(d.getDate()-((d.getDay()+1)%7));
const wk=[...Array(7)].map((_,i)=>{const x=new Date(st);x.setDate(st.getDate()+i);return x.toLocaleDateString('sv')});
const SN={Upcoming:'قادمة',Progress:'جارية الآن',Completed:'منتهية',Cancelled:'ملغاة'};
const ft=t=>{const[h,m]=t.split(':').map(Number);return new Date(2000,0,1,h,m).toLocaleTimeString('ar-EG',{hour:'numeric',minute:'2-digit'})};
const fd=w=>new Date(w+'T00:00').toLocaleDateString('ar-EG',{weekday:'long',day:'numeric',month:'long'});
const tl=D.lessons.filter(l=>l.date===today()&&!l.cancelled).length;
const rows=wk.map(w=>{const ls=D.lessons.filter(l=>l.date===w).sort((a,b)=>a.start.localeCompare(b.start)),isT=w===today(),tag=isT?' <span class="pill Progress">اليوم</span>':'';
if(!ls.length)return`<tr class="${isT?'today':''}"><td class="day">${fd(w)}${tag}</td><td colspan="5" class="muted">لا توجد حصص</td></tr>`;
return ls.map((l,i)=>{const stt=lstatus(l),g=D.groups.find(x=>x.id===l.gid);return`<tr class="${isT?'today':''}">${i===0?`<td class="day" rowspan="${ls.length}">${fd(w)}${tag}</td>`:''}<td>${ft(l.start)} – ${ft(l.end)}</td><td><b>${esc(l.title||g?.name||'حصة')}</b></td><td>${stt==='Upcoming'||stt==='Cancelled'?l.students.length.toLocaleString('ar-EG')+' طالب':'حضر <b>'+l.students.filter(id=>{const a=getA(l.id,id);return a&&(a.status==='Present'||a.status==='Late')}).length.toLocaleString('ar-EG')+'</b> من '+l.students.length.toLocaleString('ar-EG')}</td><td><span class="pill ${stt}">${SN[stt]}</span></td></tr>`}).join('')}).join('');
return`<div dir="rtl" class="rtl"><div class="head"><div><h2>جدولي الأسبوعي</h2><p class="muted">${fd(wk[0])} – ${fd(wk[6])} · عدد حصص اليوم: ${tl.toLocaleString('ar-EG')}</p></div><div class="row"><button class="btn alt sm" data-act="hnext">الأسبوع التالي ◀</button><button class="btn sm" data-act="hnow">هذا الأسبوع</button><button class="btn alt sm" data-act="hprev">▶ الأسبوع السابق</button></div></div><div class="card scroll"><table class="tt"><tr><th>اليوم</th><th>الوقت</th><th>المجموعة</th><th>الحضور</th><th>الحالة</th></tr>${rows}</table></div></div>`}
/* groups */
const DAYS=['الإثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت','الأحد'],hhmm=e=>String(Math.floor(e/60)%24).padStart(2,'0')+':'+String(e%60).padStart(2,'0'),gname=s=>D.groups.find(g=>g.id===s.groupId)?.name||'بدون مجموعة';
function genLessons(g){const base=new Date();base.setHours(0,0,0,0);const t=today();
for(let i=0;i<56;i++){const d=new Date(base);d.setDate(base.getDate()+i);const ds=d.toLocaleDateString('sv'),wd=(d.getDay()+6)%7;
g.slots.filter(x=>x.day===wd).forEach(x=>{if(ds===t&&tm(x.start)<=nowMin())return;if(D.lessons.some(l=>l.gid===g.id&&l.date===ds&&l.start===x.start))return;D.seq++;D.lessons.push({id:'L'+D.seq,gid:g.id,title:g.name,date:ds,start:x.start,end:hhmm(tm(x.start)+x.dur),price:g.price,students:D.students.filter(y=>y.groupId===g.id).map(y=>y.id)})})}}
function syncStudent(st){const t=today();D.lessons.forEach(l=>{if(!l.gid||l.date<t)return;const has=l.students.includes(st.id);if(l.gid===st.groupId){if(!has&&!(l.date===t&&tm(l.start)<=nowMin()))l.students.push(st.id)}else if(has&&!getA(l.id,st.id))l.students=l.students.filter(x=>x!==st.id)})}
function groupFields(g){g=g||{slots:[]};return`<label>اسم المجموعة<input name="name" required placeholder="مثال: كيمياء - مجموعة أ" value="${esc(g.name)}"></label><div class="row"><label>الصف الدراسي<input name="grade" required value="${esc(g.grade)}"></label></div><b class="muted">الجدول الأسبوعي: اختر الأيام وحدد الوقت</b>${DAYS.map((d,i)=>{const x=g.slots.find(y=>y.day===i);return`<div class="slot"><label class="chk"><input type="checkbox" name="d${i}" ${x?'checked':''}>${d}</label><input type="time" name="t${i}" value="${x?.start||'16:00'}"><select name="u${i}">${[45,60,90,120].map(m=>`<option value="${m}" ${(x?.dur||60)===m?'selected':''}>${m} دقيقة</option>`).join('')}</select></div>`}).join('')}`}
function saveGroup(g,v){const slots=[];DAYS.forEach((d,i)=>{if(v['d'+i])slots.push({day:i,start:v['t'+i],dur:+v['u'+i]})});if(!slots.length){toast('اختر يومًا واحدًا على الأقل.');return false}
const o={name:v.name,grade:v.grade,subject:v.subject,price:0,slots};
if(g){Object.assign(g,o);D.students.filter(x=>x.groupId===g.id).forEach(x=>{x.grade=g.grade;x.subject=g.subject;x.price=g.price});const t=today();D.lessons=D.lessons.filter(l=>!(l.gid===g.id&&(l.date>t||(l.date===t&&tm(l.start)>nowMin()))&&!Object.keys(D.att).some(k=>k.startsWith(l.id+'_'))))}
else{D.seq++;g={id:'G'+D.seq,...o};D.groups.push(g)}
genLessons(g);save();return true}
function groupModal(g){modal(`<h3>${g?'تعديل مجموعة':'إضافة مجموعة'}</h3>${groupFields(g)}`,v=>saveGroup(g,v))}
function groups(){return`<div class="head"><h2>المجموعات</h2><button class="btn" data-act="newGroup">إضافة مجموعة</button></div><div class="grid g2">${D.groups.map(g=>{const n=D.students.filter(s=>s.groupId===g.id).length;return`<div class="card hov"><h3>${esc(g.name)}</h3><p class="muted">${esc(g.grade)}  · ${n} طالب</p><div>${g.slots.map(x=>`<span class="chip">${DAYS[x.day]} ${x.start} · ${x.dur} دقيقة</span>`).join('')}</div><div class="row" style="margin-top:12px"><button class="btn alt sm" data-gedit="${g.id}">تعديل</button><button class="btn red sm" data-gdel="${g.id}">حذف</button></div></div>`}).join('')||'<div class="card"><p class="muted">لا توجد مجموعات بعد. أضف مجموعة بجدولها الأسبوعي.</p></div>'}</div>`}
function welcomeHtml(){return`<div class="login welcome"><form class="card" id="wf"><h2>أهلًا بك في My Teacher 👋</h2><p class="muted">ابدأ بإضافة أول مجموعة وجدولها الأسبوعي. الطلاب الذين تضيفهم لاحقًا ينضمون لمجموعة ويحصلون على حصصها تلقائيًا.</p>${groupFields()}<button class="btn" style="width:100%;margin-top:14px">حفظ الجدول والبدء</button><button type="button" class="btn alt" id="skip" style="width:100%;margin-top:8px">تخطي الآن</button></form></div>`}
function bindWelcome(){$('#wf').onsubmit=e=>{e.preventDefault();if(saveGroup(null,Object.fromEntries(new FormData(e.target)))){D.onboarded=true;save();view='home';render()}};$('#skip').onclick=()=>{D.onboarded=true;save();render()}}
/* dialogs */
function modal(html,onsubmit){const m=document.createElement('div');m.className='modal';m.innerHTML=`<form class="card">${html}<div class="row" style="margin-top:10px"><button class="btn">حفظ</button><button type="button" class="btn alt" id="x">إلغاء</button></div></form>`;document.body.append(m);m.querySelector('#x').onclick=()=>m.remove();m.querySelector('form').onsubmit=e=>{e.preventDefault();if(onsubmit(Object.fromEntries(new FormData(e.target)),e.target)===false)return;m.remove();save();render()};const f=m.querySelector('input,select');f&&f.focus();return m}
function studentForm(s){s=s||{};if(!D.groups.length){toast('أنشئ مجموعة أولًا.');view='groups';render();return}const m=modal(`<h3>${s.id?'تعديل طالب':'إضافة طالب'}</h3><label>الاسم الكامل<input name="name" required value="${esc(s.name)}"></label><label>المجموعة<select name="groupId" required>${D.groups.map(g=>`<option value="${g.id}" ${g.id===s.groupId?'selected':''}>${esc(g.name)}</option>`).join('')}</select></label><label>هاتف الطالب (اختياري)<input name="phone" value="${esc(s.phone)}"></label>`,(v,f)=>{const done=photo=>{const g=D.groups.find(x=>x.id===v.groupId),ex={grade:g.grade,subject:g.subject,price:g.price};let st;if(s.id){Object.assign(s,v,ex);if(photo)s.photo=photo;st=s}else{D.seq++;st={id:'MT'+D.seq,...v,...ex,photo};D.students.push(st)}syncStudent(st);save();render()};const file=null;if(file){const r=new FileReader();r.onload=()=>{const i=new Image();i.onload=()=>{const c=document.createElement('canvas');c.width=c.height=96;c.getContext('2d').drawImage(i,0,0,96,96);done(c.toDataURL('image/jpeg',.7))};i.src=r.result};r.readAsDataURL(file)}else done()})}
function lessonForm(l){l=l||{};if(!D.students.length){toast('أضف طالبًا أولًا.');return}
modal(`<h3>${l.id?'تعديل الحصة':'إضافة حصة'}</h3><label>العنوان (اختياري)<input name="title" value="${esc(l.title)}"></label><div class="row"><label>التاريخ<input type="date" name="date" required value="${l.date||date}"></label><label>البداية<input type="time" name="start" id="st" required value="${l.start||'16:00'}"></label><label>المدة (بالدقائق)<input type="number" id="du" min="15" step="5" value="${l.end?tm(l.end)-tm(l.start):60}"></label></div><label>السعر لكل طالب (ج.م)<input name="price" type="number" min="0" required value="${l.price??''}"></label><b class="muted">الطلاب</b>${D.students.map(s=>`<label class="chk"><input type="checkbox" name="stu" value="${s.id}" ${l.students?.includes(s.id)?'checked':''}>${esc(s.name)} <span class="muted">${s.id}</span></label>`).join('')}`,(v,f)=>{const ids=[...f.querySelectorAll('[name=stu]:checked')].map(x=>x.value);const e=tm(v.start)+Number(f.querySelector('#du').value),end=String(Math.floor(e/60)%24).padStart(2,'0')+':'+String(e%60).padStart(2,'0');const o={title:v.title,date:v.date,start:v.start,end,price:+v.price,students:ids};if(l.id)Object.assign(l,o);else{D.seq++;D.lessons.push({id:'L'+D.seq,...o})}})}
function payForm(){modal(`<h3>تسجيل دفعة</h3><label>الطالب<select name="sid" required>${D.students.map(s=>`<option value="${s.id}">${esc(s.name)} (${s.id})</option>`).join('')}</select></label><div class="row"><label>المبلغ (ج.م)<input name="amt" type="number" min="1" required></label><label>التاريخ<input name="date" type="date" value="${today()}" required></label></div>`,v=>{D.pays.unshift({id:'P'+(++D.seq),sid:v.sid,amt:+v.amt,date:v.date})})}
function bind(){const r=$('#root');
const sb=$('#scanbtn');if(sb){sb.onclick=startScan;$('#scanstop').onclick=stopScan;if(stream)attachVid()}
const qb=$('#qr');if(qb&&window.qrcode){const qq=qrcode(0,'M');qq.addData(qb.dataset.id);qq.make();qb.innerHTML=qq.createImgTag(5,4)}
const qp=$('#qrp');if(qp)qp.onclick=()=>{const s=stu(sel),w=window.open('','_blank');if(!w)return;w.document.write('<body style="font-family:sans-serif;text-align:center;padding:30px"><h2>'+esc(s.name)+'</h2>'+$('#qr').innerHTML.replace('<img','<img width="220"')+'<h3>'+s.id+'</h3></body>');w.document.close();w.print()};
r.querySelectorAll('[data-copy]').forEach(e=>e.onclick=()=>copy(e.dataset.copy));
r.querySelectorAll('[data-gedit]').forEach(e=>e.onclick=()=>groupModal(D.groups.find(g=>g.id===e.dataset.gedit)));
r.querySelectorAll('[data-gdel]').forEach(e=>e.onclick=()=>{const g=D.groups.find(x=>x.id===e.dataset.gdel);if(D.students.some(x=>x.groupId===g.id)){toast('انقل طلاب المجموعة أو احذفهم أولًا.');return}if(confirm('هل تريد حذف هذه المجموعة وحصصها القادمة؟')){const t=today();D.lessons=D.lessons.filter(l=>!(l.gid===g.id&&l.date>=t&&!Object.keys(D.att).some(k=>k.startsWith(l.id+'_'))));D.groups=D.groups.filter(x=>x!==g);save();render()}});
r.querySelectorAll('[data-open]').forEach(e=>e.onclick=()=>{sel=e.dataset.open;render()});
r.querySelectorAll('[data-editS]').forEach(e=>e.onclick=()=>studentForm(stu(e.dataset.edits)));
r.querySelectorAll('[data-edit]').forEach(e=>e.onclick=()=>lessonForm(D.lessons.find(l=>l.id===e.dataset.edit)));
r.querySelectorAll('[data-cancel]').forEach(e=>e.onclick=()=>{if(confirm('هل تريد إلغاء هذه الحصة؟')){D.lessons.find(l=>l.id===e.dataset.cancel).cancelled=true;save();render()}});
r.querySelectorAll('[data-del]').forEach(e=>e.onclick=()=>{if(confirm('هل تريد حذف هذا الطالب وإزالته من الحصص؟')){const id=e.dataset.del;D.students=D.students.filter(s=>s.id!==id);D.lessons.forEach(l=>l.students=l.students.filter(x=>x!==id));save();render()}});
r.querySelectorAll('[data-act]').forEach(e=>e.onclick=()=>{const a=e.dataset.act;({hprev:()=>{const d=new Date(hdate+'T00:00');d.setDate(d.getDate()-7);hdate=d.toLocaleDateString('sv');render()},hnext:()=>{const d=new Date(hdate+'T00:00');d.setDate(d.getDate()+7);hdate=d.toLocaleDateString('sv');render()},hnow:()=>{hdate=today();render()},newGroup:()=>groupModal(),newStudent:()=>studentForm(),newLesson:()=>lessonForm(),newPay:()=>D.students.length?payForm():toast('أضف طالبًا أولًا.'),goAtt:()=>{view='attendance';render()},back:()=>{sel=null;render()},prev:()=>{const d=new Date(date+'T00:00');d.setDate(d.getDate()-7);date=d.toLocaleDateString('sv');render()},next:()=>{const d=new Date(date+'T00:00');d.setDate(d.getDate()+7);date=d.toLocaleDateString('sv');render()}})[a]()});
const dt=$('#dt');dt&&(dt.onchange=()=>{date=dt.value||today();render()});
const qi=$('#q');if(qi){qi.oninput=()=>{q=qi.value;const p=qi.selectionStart;render();const n=$('#q');n.focus();n.setSelectionRange(p,p)};$('#gf').onchange=e=>{gf=e.target.value;render()}}
const si=$('#sidin');if(si){si.focus();si.onkeydown=e=>{if(e.key!=='Enter')return;const r=checkin(si.value);const res=$('#res');
if(r.err&&!r.s){res.innerHTML=`<p style="color:var(--bad)">${r.err}</p>`;return}
const body=r.err?`<p style="color:var(--bad)">${r.err}</p>`:`<p>${r.fresh?'تم تسجيل الحضور':'تم تسجيل الحضور مسبقًا'}: <span class="pill ${r.done}">${T(r.done)}</span> الساعة ${r.time}<br>الحصة ${r.l.start}–${r.l.end}</p>`;
res.innerHTML=`<div class="card">${av(r.s)}<b>${esc(r.s.name)}</b> <span class="muted">${r.s.id}</span>${body}</div>`;if(r.fresh){const x=$('#sidin');x.value='';render();$('#res').innerHTML=`<div class="card">${av(r.s)}<b>${esc(r.s.name)}</b> <span class="muted">${r.s.id}</span>${body}</div>`;$('#sidin').focus()}}}
r.querySelectorAll('[data-fix]').forEach(e=>e.onchange=()=>{if(!e.value)return;const[l,s]=e.dataset.fix.split('|');setAtt(D.lessons.find(x=>x.id===l),stu(s),e.value);render()});
}
if(token&&cur){$('#root').innerHTML='<div class="login"><p class="muted">جاري التحميل...</p></div>';
loadState().then(()=>{authed=true;autoAbsent();render()}).catch(e=>{clearSession();authMode='login';render()})}else render();
