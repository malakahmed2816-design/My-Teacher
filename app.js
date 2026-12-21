const $=s=>document.querySelector(s),esc=s=>String(s??'').replace(/[&<>\"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','\"':'&quot;'}[c]));
const blank=()=>({students:[],groups:[],lessons:[],att:{},onboarded:false});
let D=blank();
let cur=sessionStorage.getItem('mt-cur')||'',token=sessionStorage.getItem('mt-token')||'',loaded=false,busy=false;
/* كل البيانات بتتقرا وتتحفظ في جداول قاعدة البيانات عن طريق الـ API */
async function api(path,method='GET',body){
const r=await fetch(path,{method,headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
let j=null;try{j=await r.json()}catch(e){}
if(!r.ok){if(r.status===401&&token&&!path.startsWith('/api/auth/'))sessionLost();const e=new Error(j&&typeof j.detail==='string'?j.detail:'حدث خطأ، حاول مرة أخرى');e.status=r.status;throw e}
return j}
const fail=e=>{if(e.status===401)return;toast(e instanceof TypeError?'تعذّر الاتصال بالسيرفر. اتأكدي إنه شغال.':e.message)};
function clearSession(){token='';cur='';loaded=false;authed=false;Object.assign(D,blank());['mt-auth','mt-cur','mt-user','mt-token'].forEach(k=>sessionStorage.removeItem(k))}
function sessionLost(){if(!token)return;clearSession();authMode='login';render();toast('انتهت الجلسة، سجّل دخولك تاني')}
const today=()=>new Date().toLocaleDateString('sv'),nowMin=()=>{const d=new Date();return d.getHours()*60+d.getMinutes()};
const tm=t=>{const[h,m]=t.split(':').map(Number);return h*60+m};
const fmt12=t=>{const[h,m]=t.split(':').map(Number);return new Date(2000,0,1,h,m).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'})},cap=x=>x?x[0].toUpperCase()+x.slice(1):x;
let view='home',hdate=today(),authed=false,q='',gf='',af='',sel=null;
const stu=id=>D.students.find(s=>s.id===id);
const toast=m=>{const t=document.createElement('div');t.className='toast';t.textContent=m;document.body.append(t);setTimeout(()=>t.remove(),2600)};
function lstatus(l){if(l.cancelled)return'Cancelled';const t=today();if(l.date>t)return'Upcoming';if(l.date<t)return'Completed';const n=nowMin();return n<tm(l.start)?'Upcoming':n<tm(l.end)?'Progress':'Completed'}
const AR={Present:'حاضر',Late:'متأخر',Absent:'غائب',Excused:'بعذر',Upcoming:'قادمة',Progress:'جارية الآن',Completed:'منتهية',Cancelled:'ملغاة'},T=x=>AR[x]||x,lname=s=>T(s);
const akey=(l,s)=>l+'_'+s,getA=(l,s)=>D.att[akey(l,s)];
/* بتجيب المجموعات والطلاب والحصص والحضور من السيرفر. المعرّفات نصوص: المجموعة والحصة برقمها، والطالب بكوده (MT1001) */
async function loadData(){const a=new Date(),b=new Date();a.setDate(a.getDate()-365);b.setDate(b.getDate()+90);
const[gs,ss,ls]=await Promise.all([api('/api/groups'),api('/api/students'),api('/api/lessons?start='+a.toLocaleDateString('sv')+'&end='+b.toLocaleDateString('sv'))]);
D.groups=gs.map(g=>({id:String(g.id),name:g.name,grade:g.grade||'',slots:g.schedule.map(x=>({day:x.week_day,start:x.start_time,dur:x.duration_min}))}));
const gm=Object.fromEntries(D.groups.map(g=>[g.id,g]));
D.students=ss.map(s=>({id:s.student_code,sid:s.id,name:s.name,phone:s.phone||'',groupId:String(s.group_id),grade:gm[String(s.group_id)]?.grade||'',since:(s.created_at+' 00:00').slice(0,16)}));
D.lessons=ls.lessons.map(l=>{const gid=String(l.group_id),key=l.date+' '+l.start_time;return{id:String(l.id),gid,title:l.title,date:l.date,start:l.start_time,end:l.end_time,cancelled:l.cancelled,students:D.students.filter(s=>s.groupId===gid&&s.since<=key).map(s=>s.id)}});
D.att={};const byId=Object.fromEntries(D.students.map(s=>[s.sid,s.id]));
ls.attendance.forEach(a=>{const c=byId[a.student_id];if(c)D.att[akey(a.lesson_id,c)]={status:cap(a.status),time:a.arrival_time?fmt12(a.arrival_time):''}});
D.onboarded=D.groups.length>0||!!localStorage.getItem('mt-onb-'+cur);loaded=true}
/* مرة واحدة: لو الحساب كان بيحفظ في النسخة القديمة (app_state)، بننقل المجموعات والطلاب للجداول */
async function importLegacy(){let st;try{st=await api('/api/state')}catch(e){return null}
const d=st&&st.data;if(!d||d.migrated||!(d.groups&&d.groups.length))return null;
if((await api('/api/groups')).length)return null;
const map={};let ng=0,ns=0,bad=0;
for(const g of d.groups){try{const r=await api('/api/groups','POST',{name:g.name,grade:g.grade||'',schedule:(g.slots||[]).map(x=>({week_day:x.day,start_time:x.start,duration_min:x.dur}))});map[g.id]=r.id;ng++}catch(e){bad++}}
for(const s of d.students||[]){const gid=map[s.groupId];if(!gid){bad++;continue}
try{await api('/api/students','POST',{name:s.name,phone:s.phone||null,group_id:gid});ns++}catch(e){try{await api('/api/students','POST',{name:s.name,phone:null,group_id:gid});ns++}catch(x){bad++}}}
await api('/api/state','PUT',{data:Object.assign({},d,{migrated:true})});return{ng,ns,bad}}
const softRender=()=>{if($('.modal')||stream)return;const ae=document.activeElement;if(ae&&(ae.tagName==='SELECT'||(ae.tagName==='INPUT'&&ae.value)))return;render()};
async function refresh(){if(!authed||!loaded||busy)return;busy=true;try{await loadData();softRender()}catch(e){}busy=false}
setInterval(refresh,60000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
/* الحضور: بيتسجل في جدول attendance على السيرفر، والغياب التلقائي بيتسجل هناك برضه */
async function setAtt(l,s,status){const old=getA(l.id,s.id);if(old&&old.status===status)return;
const arr=status==='Present'||status==='Late'?new Date().toTimeString().slice(0,5):null;
try{await api('/api/lessons/'+l.id+'/attendance','PUT',{student_id:s.sid,status:status.toLowerCase(),arrival_time:arr})}catch(e){fail(e)}
try{await loadData()}catch(e){}}
/* checkin */
async function checkin(code){code=code.trim().toUpperCase();if(!code)return{err:'اكتب رقم الطالب.'};
let r;try{r=await api('/api/attendance/scan','POST',{student_code:code})}catch(e){fail(e);return{err:e instanceof TypeError?'تعذّر الاتصال بالسيرفر.':e.message}}
const s=D.students.find(x=>x.id===code)||(r.student?{id:code,name:r.student}:null);
if(!r.ok)return{s:r.student?s:undefined,err:r.msg};
return{s,l:{start:r.lesson.start,end:r.lesson.end},done:cap(r.status),time:r.time?fmt12(r.time):'',fresh:!r.already}}
/* student stats */
function stats(s){let att=0,abs=0;D.lessons.forEach(l=>{if(!l.students.includes(s.id))return;const a=getA(l.id,s.id);if(!a)return;if(a.status==='Present'||a.status==='Late')att++;else if(a.status==='Absent')abs++});return{att,abs}}
const initials=s=>s.name.split(' ').map(w=>w[0]).slice(0,2).join('').toUpperCase();
const av=s=>`<span class="avatar">${esc(initials(s))}</span>`;
const copy=id=>{navigator.clipboard&&navigator.clipboard.writeText(id).then(()=>toast('تم نسخ '+id)).catch(()=>toast(id))};
/* views */
function render(){const r=$('#root');if(!authed){r.innerHTML=authHtml();bindAuth();return}if(!D.onboarded&&!D.groups.length){r.innerHTML=welcomeHtml();bindWelcome();return}
const tabs=[['home','📋 جدولي'],['groups','👥 المجموعات'],['students','🎓 الطلاب'],['attendance','✅ الحضور']];
r.innerHTML=`<div class="app"><nav><h1><span class="logo">MT</span>My Teacher<small>${esc(me||'مكتب المدرس الخاص')}</small></h1>${tabs.map(t=>`<a tabindex="0" role="button" data-v="${t[0]}" class="${view===t[0]?'on':''}">${t[1]}</a>`).join('')}<a tabindex="0" role="button" data-v="out" style="margin-top:auto">🚪 تسجيل الخروج</a></nav><main class="enter">${({home,groups,students,attendance})[view]()}</main></div>`;
r.querySelectorAll('nav a').forEach(a=>{const go=async()=>{if(a.dataset.v==='out'){api('/api/auth/logout','POST').catch(()=>{});clearSession();view='home';sel=null}else{view=a.dataset.v;sel=null}render()};a.onclick=go;a.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();go()}}});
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
const imp=await importLegacy().catch(()=>null);await loadData();authed=true;authMode=null;render();if(imp)toast('تم نقل '+imp.ng+' مجموعة و'+imp.ns+' طالب من النسخة القديمة'+(imp.bad?' ('+imp.bad+' لم يُنقلوا)':'')+'. سجل الحضور القديم لم يُنقل.')}
catch(x){btn.disabled=false;err(x instanceof TypeError?'تعذّر الاتصال بالسيرفر. اتأكدي إنه شغال.':x.message)}}}



function students(){if(sel)return profile(stu(sel));
const list=D.students.filter(s=>(!q||(s.name+s.id).toLowerCase().includes(q.toLowerCase()))&&(!gf||s.grade===gf)&&(!af||D.lessons.some(l=>l.date===today()&&l.students.includes(s.id)&&getA(l.id,s.id)?.status===af)));
const gr=[...new Set(D.students.map(s=>s.grade))];
return`<h2>الطلاب</h2><div class="card"><div class="row"><input id="q" placeholder="ابحث بالاسم أو رقم الطالب" value="${esc(q)}"><select id="gf"><option value="">كل الصفوف</option>${gr.map(g=>`<option ${g===gf?'selected':''}>${esc(g)}</option>`).join('')}</select><button class="btn" data-act="newStudent">إضافة طالب</button></div></div><br><div class="card scroll"><table><tr><th>الطالب</th><th>الرقم</th><th>المجموعة</th><th>الصف</th><th></th></tr>${list.map(s=>`<tr><td>${av(s)}${esc(s.name)}</td><td><span class="sid" data-copy="${s.id}" title="نسخ الرقم">${s.id}</span></td><td>${esc(gname(s))}</td><td>${esc(s.grade)}</td><td><button class="btn alt sm" data-open="${s.id}">الملف</button> <button class="btn alt sm" data-editS="${s.id}">تعديل</button> <button class="btn red sm" data-del="${s.id}">حذف</button></td></tr>`).join('')||'<tr><td colspan="5" class="muted">لا يوجد طلاب. أضف أول طالب ليحصل على رقم.</td></tr>'}</table></div>`}
function profile(s){const f=stats(s),ls=D.lessons.filter(l=>l.students.includes(s.id)).sort((a,b)=>b.date.localeCompare(a.date));
return`<button class="btn alt" data-act="back">العودة للطلاب</button><br><br><div class="card"><div class="row" style="align-items:flex-start"><div>${av(s)}<b style="font-size:20px">${esc(s.name)}</b><p>رقم الطالب <span class="sid" data-copy="${s.id}" title="نسخ الرقم">${s.id}</span></p><div id="qr" data-id="${s.id}" style="background:#fff;display:inline-block;padding:4px;border-radius:8px"></div><br><button class="btn alt sm" id="qrp" style="margin-top:6px">طباعة بطاقة QR</button><p class="muted">${esc(gname(s))} · ${esc(s.grade)}${s.phone?`<br>هاتف الطالب: ${esc(s.phone)}`:''}</p></div>
<div class="grid g4">${[['حضر',f.att],['غاب',f.abs]].map(x=>`<div class="card stat"><b>${x[1]}</b><span>${x[0]}</span></div>`).join('')}</div></div></div><br>
<div class="grid g2"><div class="card scroll"><h3>سجل الحضور</h3><table><tr><th>التاريخ</th><th>الوقت</th><th>الحالة</th></tr>${ls.map(l=>{const a=getA(l.id,s.id);return`<tr><td>${l.date}</td><td>${l.start}</td><td>${a?`<span class="pill ${a.status}">${T(a.status)}</span>`:'<span class="muted">لم يُسجّل</span>'}</td></tr>`}).join('')||'<tr><td class="muted">لا توجد حصص بعد.</td></tr>'}</table></div></div>`}

function attendance(){const t=today(),ls=D.lessons.filter(l=>l.date===t&&!l.cancelled).sort((a,b)=>a.start.localeCompare(b.start));
return`<h2>الحضور</h2><div class="card"><label>رقم الطالب<input class="big" id="sidin" placeholder="اكتب رقم الطالب ثم اضغط Enter" autofocus autocomplete="off"></label><div id="res"></div></div><br><div class="card"><h3>مسح رمز QR</h3><div class="row"><button class="btn" id="scanbtn">تشغيل الكاميرا للمسح</button><button class="btn alt" id="scanstop" style="display:none">إيقاف الكاميرا</button></div><video id="vid" playsinline muted style="display:none;width:100%;max-width:420px;border-radius:10px;margin-top:10px"></video><canvas id="cv" style="display:none"></canvas></div><br><div class="card scroll"><h3>حصص اليوم</h3><p class="muted">الطالب الذي لا يسجّل حضوره بعد 30 دقيقة من بداية الحصة يُسجّل غائبًا تلقائيًا.</p><table><tr><th>الحصة</th><th>الطالب</th><th>الحالة</th><th>وقت الوصول</th><th>تصحيح</th></tr>${ls.flatMap(l=>l.students.map(id=>{const s=stu(id);if(!s)return'';const a=getA(l.id,id);return`<tr><td>${l.start}–${l.end}</td><td>${esc(s.name)}</td><td>${a?`<span class="pill ${a.status}">${T(a.status)}</span>`:'<span class="muted">في الانتظار</span>'}</td><td>${a?.time||''}</td><td><select data-fix="${l.id}|${id}"><option value="">اختر الحالة</option>${['Present','Late','Absent','Excused'].map(x=>`<option value="${x}">${T(x)}</option>`).join('')}</select></td></tr>`})).join('')||'<tr><td class="muted">لا توجد حصص اليوم.</td></tr>'}</table></div>`}

/* QR scanning */
let stream=null,lastCode='',lastT=0;
async function startScan(){try{stream=await navigator.mediaDevices.getUserMedia({video:{facingMode:'environment'}})}catch(e){toast('الكاميرا محظورة. يرجى السماح بالوصول للكاميرا ثم المحاولة مرة أخرى.');return}attachVid();tick()}
function attachVid(){const v=$('#vid');if(!v||!stream)return;v.srcObject=stream;v.style.display='block';v.play().catch(()=>{});$('#scanbtn').style.display='none';$('#scanstop').style.display=''}
function stopScan(){stream&&stream.getTracks().forEach(t=>t.stop());stream=null;render()}
function tick(){if(!stream)return;const v=$('#vid');if(!v){stream.getTracks().forEach(t=>t.stop());stream=null;return}
if(v.readyState>=2&&window.jsQR){const c=$('#cv'),x=c.getContext('2d',{willReadFrequently:true});c.width=v.videoWidth;c.height=v.videoHeight;x.drawImage(v,0,0);const r=jsQR(x.getImageData(0,0,c.width,c.height).data,c.width,c.height);
if(r&&r.data){const code=r.data.trim().toUpperCase(),now=Date.now();if(code!==lastCode||now-lastT>6000){lastCode=code;lastT=now;handleScan(code)}}}requestAnimationFrame(tick)}
function scanHtml(r){if(r.err&&!r.s)return`<p style="color:var(--bad)">${esc(r.err)}</p>`;
const body=r.err?`<p style="color:var(--bad)">${esc(r.err)}</p>`:`<p>${r.fresh?'تم تسجيل الحضور':'تم تسجيل الحضور مسبقًا'}: <span class="pill ${r.done}">${T(r.done)}</span> الساعة ${r.time}<br>الحصة ${r.l.start}–${r.l.end}</p>`;
return`<div class="card">${av(r.s)}<b>${esc(r.s.name)}</b> <span class="muted">${r.s.id}</span>${body}</div>`}
async function doScan(code){const r=await checkin(code);if(r.fresh)await loadData().catch(()=>{});render();const res=$('#res');if(res)res.innerHTML=scanHtml(r);const x=$('#sidin');x&&x.focus()}
function handleScan(code){doScan(code)}
/* home: Arabic weekly timetable */
function home(){const d=new Date(hdate+'T00:00'),st=new Date(d);st.setDate(d.getDate()-((d.getDay()+1)%7));
const wk=[...Array(7)].map((_,i)=>{const x=new Date(st);x.setDate(st.getDate()+i);return x.toLocaleDateString('sv')});
const SN={Upcoming:'قادمة',Progress:'جارية الآن',Completed:'منتهية',Cancelled:'ملغاة'};
const ft=t=>{const[h,m]=t.split(':').map(Number);return new Date(2000,0,1,h,m).toLocaleTimeString('ar-EG',{hour:'numeric',minute:'2-digit'})};
const fd=w=>new Date(w+'T00:00').toLocaleDateString('ar-EG',{weekday:'long',day:'numeric',month:'long'});
const tl=D.lessons.filter(l=>l.date===today()&&!l.cancelled).length;
const rows=wk.map(w=>{const ls=D.lessons.filter(l=>l.date===w).sort((a,b)=>a.start.localeCompare(b.start)),isT=w===today(),tag=isT?' <span class="pill Progress">اليوم</span>':'';
if(!ls.length)return`<tr class="${isT?'today':''}"><td class="day">${fd(w)}${tag}</td><td colspan="5" class="muted">لا توجد حصص</td></tr>`;
return ls.map((l,i)=>{const stt=lstatus(l),g=D.groups.find(x=>x.id===l.gid);return`<tr class="${isT?'today':''}">${i===0?`<td class="day" rowspan="${ls.length}">${fd(w)}${tag}</td>`:''}<td>${ft(l.start)} – ${ft(l.end)}</td><td><b>${esc(g?.name||l.title||'حصة')}</b></td><td>${stt==='Upcoming'||stt==='Cancelled'?l.students.length.toLocaleString('ar-EG')+' طالب':'حضر <b>'+l.students.filter(id=>{const a=getA(l.id,id);return a&&(a.status==='Present'||a.status==='Late')}).length.toLocaleString('ar-EG')+'</b> من '+l.students.length.toLocaleString('ar-EG')}</td><td><span class="pill ${stt}">${SN[stt]}</span></td></tr>`}).join('')}).join('');
return`<div dir="rtl" class="rtl"><div class="head"><div><h2>جدولي الأسبوعي</h2><p class="muted">${fd(wk[0])} – ${fd(wk[6])} · عدد حصص اليوم: ${tl.toLocaleString('ar-EG')}</p></div><div class="row"><button class="btn alt sm" data-act="hnext">الأسبوع التالي ◀</button><button class="btn sm" data-act="hnow">هذا الأسبوع</button><button class="btn alt sm" data-act="hprev">▶ الأسبوع السابق</button></div></div><div class="card scroll"><table class="tt"><tr><th>اليوم</th><th>الوقت</th><th>المجموعة</th><th>الحضور</th><th>الحالة</th></tr>${rows}</table></div></div>`}
/* groups */
const DAYS=['الإثنين','الثلاثاء','الأربعاء','الخميس','الجمعة','السبت','الأحد'],hhmm=e=>String(Math.floor(e/60)%24).padStart(2,'0')+':'+String(e%60).padStart(2,'0'),gname=s=>D.groups.find(g=>g.id===s.groupId)?.name||'بدون مجموعة';
function groupFields(g){g=g||{slots:[]};return`<label>اسم المجموعة<input name="name" required placeholder="مثال: كيمياء - مجموعة أ" value="${esc(g.name)}"></label><div class="row"><label>الصف الدراسي<input name="grade" required value="${esc(g.grade)}"></label></div><b class="muted">الجدول الأسبوعي: اختر الأيام وحدد الوقت</b>${DAYS.map((d,i)=>{const x=g.slots.find(y=>y.day===i);return`<div class="slot"><label class="chk"><input type="checkbox" name="d${i}" ${x?'checked':''}>${d}</label><input type="time" name="t${i}" value="${x?.start||'16:00'}"><select name="u${i}">${[45,60,90,120].map(m=>`<option value="${m}" ${(x?.dur||60)===m?'selected':''}>${m} دقيقة</option>`).join('')}</select></div>`}).join('')}`}
async function saveGroup(g,v){const slots=[];DAYS.forEach((d,i)=>{if(v['d'+i])slots.push({day:i,start:v['t'+i],dur:+v['u'+i]})});if(!slots.length){toast('اختر يومًا واحدًا على الأقل.');return false}
const body={name:v.name,grade:v.grade,schedule:slots.map(x=>({week_day:x.day,start_time:x.start,duration_min:x.dur}))};
try{if(g)await api('/api/groups/'+g.id,'PUT',body);else await api('/api/groups','POST',body);await loadData()}catch(e){fail(e);return false}
return true}
function groupModal(g){modal(`<h3>${g?'تعديل مجموعة':'إضافة مجموعة'}</h3>${groupFields(g)}`,v=>saveGroup(g,v))}
function groups(){return`<div class="head"><h2>المجموعات</h2><button class="btn" data-act="newGroup">إضافة مجموعة</button></div><div class="grid g2">${D.groups.map(g=>{const n=D.students.filter(s=>s.groupId===g.id).length;return`<div class="card hov"><h3>${esc(g.name)}</h3><p class="muted">${esc(g.grade)}  · ${n} طالب</p><div>${g.slots.map(x=>`<span class="chip">${DAYS[x.day]} ${x.start} · ${x.dur} دقيقة</span>`).join('')}</div><div class="row" style="margin-top:12px"><button class="btn alt sm" data-gedit="${g.id}">تعديل</button><button class="btn red sm" data-gdel="${g.id}">حذف</button></div></div>`}).join('')||'<div class="card"><p class="muted">لا توجد مجموعات بعد. أضف مجموعة بجدولها الأسبوعي.</p></div>'}</div>`}
function welcomeHtml(){return`<div class="login welcome"><form class="card" id="wf"><h2>أهلًا بك في My Teacher 👋</h2><p class="muted">ابدأ بإضافة أول مجموعة وجدولها الأسبوعي. الطلاب الذين تضيفهم لاحقًا ينضمون لمجموعة ويحصلون على حصصها تلقائيًا.</p>${groupFields()}<button class="btn" style="width:100%;margin-top:14px">حفظ الجدول والبدء</button><button type="button" class="btn alt" id="skip" style="width:100%;margin-top:8px">تخطي الآن</button></form></div>`}
function bindWelcome(){$('#wf').onsubmit=async e=>{e.preventDefault();if(await saveGroup(null,Object.fromEntries(new FormData(e.target)))){localStorage.setItem('mt-onb-'+cur,'1');D.onboarded=true;view='home';render()}};$('#skip').onclick=()=>{localStorage.setItem('mt-onb-'+cur,'1');D.onboarded=true;render()}}
/* dialogs */
function modal(html,onsubmit){const m=document.createElement('div');m.className='modal';m.innerHTML=`<form class="card">${html}<div class="row" style="margin-top:10px"><button class="btn">حفظ</button><button type="button" class="btn alt" id="x">إلغاء</button></div></form>`;document.body.append(m);m.querySelector('#x').onclick=()=>m.remove();m.querySelector('form').onsubmit=async e=>{e.preventDefault();const b=e.target.querySelector('.btn');b.disabled=true;let r;try{r=await onsubmit(Object.fromEntries(new FormData(e.target)),e.target)}finally{b.disabled=false}if(r===false)return;m.remove();render()};const f=m.querySelector('input,select');f&&f.focus();return m}
function studentForm(s){s=s||{};if(!D.groups.length){toast('أنشئ مجموعة أولًا.');view='groups';render();return}modal(`<h3>${s.id?'تعديل طالب':'إضافة طالب'}</h3><label>الاسم الكامل<input name="name" required value="${esc(s.name)}"></label><label>المجموعة<select name="groupId" required>${D.groups.map(g=>`<option value="${g.id}" ${g.id===s.groupId?'selected':''}>${esc(g.name)}</option>`).join('')}</select></label><label>هاتف الطالب (اختياري)<input name="phone" inputmode="tel" placeholder="01012345678" value="${esc(s.phone)}"></label>`,async v=>{const body={name:v.name,phone:v.phone||null,group_id:Number(v.groupId)};
try{if(s.id)await api('/api/students/'+s.sid,'PUT',body);else await api('/api/students','POST',body);await loadData()}catch(e){fail(e);return false}})}
function bind(){const r=$('#root');
const sb=$('#scanbtn');if(sb){sb.onclick=startScan;$('#scanstop').onclick=stopScan;if(stream)attachVid()}
const qb=$('#qr');if(qb&&window.qrcode){const qq=qrcode(0,'M');qq.addData(qb.dataset.id);qq.make();qb.innerHTML=qq.createImgTag(5,4)}
const qp=$('#qrp');if(qp)qp.onclick=()=>{const s=stu(sel),w=window.open('','_blank');if(!w)return;w.document.write('<body style="font-family:sans-serif;text-align:center;padding:30px"><h2>'+esc(s.name)+'</h2>'+$('#qr').innerHTML.replace('<img','<img width="220"')+'<h3>'+s.id+'</h3></body>');w.document.close();w.print()};
r.querySelectorAll('[data-copy]').forEach(e=>e.onclick=()=>copy(e.dataset.copy));
r.querySelectorAll('[data-gedit]').forEach(e=>e.onclick=()=>groupModal(D.groups.find(g=>g.id===e.dataset.gedit)));
r.querySelectorAll('[data-gdel]').forEach(e=>e.onclick=async()=>{const g=D.groups.find(x=>x.id===e.dataset.gdel);if(D.students.some(x=>x.groupId===g.id)){toast('انقل طلاب المجموعة أو احذفهم أولًا.');return}if(confirm('هل تريد حذف هذه المجموعة وكل حصصها؟')){try{await api('/api/groups/'+g.id,'DELETE');await loadData();render()}catch(x){fail(x)}}});
r.querySelectorAll('[data-open]').forEach(e=>e.onclick=()=>{sel=e.dataset.open;render()});
r.querySelectorAll('[data-editS]').forEach(e=>e.onclick=()=>studentForm(stu(e.dataset.edits)));
r.querySelectorAll('[data-del]').forEach(e=>e.onclick=async()=>{if(confirm('هل تريد حذف هذا الطالب وسجل حضوره؟')){const s=stu(e.dataset.del);try{await api('/api/students/'+s.sid,'DELETE');await loadData();render()}catch(x){fail(x)}}});
r.querySelectorAll('[data-act]').forEach(e=>e.onclick=()=>{const a=e.dataset.act;({hprev:()=>{const d=new Date(hdate+'T00:00');d.setDate(d.getDate()-7);hdate=d.toLocaleDateString('sv');render()},hnext:()=>{const d=new Date(hdate+'T00:00');d.setDate(d.getDate()+7);hdate=d.toLocaleDateString('sv');render()},hnow:()=>{hdate=today();render()},newGroup:()=>groupModal(),newStudent:()=>studentForm(),back:()=>{sel=null;render()}})[a]()});
const qi=$('#q');if(qi){qi.oninput=()=>{q=qi.value;const p=qi.selectionStart;render();const n=$('#q');n.focus();n.setSelectionRange(p,p)};$('#gf').onchange=e=>{gf=e.target.value;render()}}
const si=$('#sidin');if(si){si.focus();si.onkeydown=e=>{if(e.key!=='Enter')return;const v=si.value;si.value='';doScan(v)}}
r.querySelectorAll('[data-fix]').forEach(e=>e.onchange=async()=>{if(!e.value)return;const[l,c]=e.dataset.fix.split('|');await setAtt(D.lessons.find(x=>x.id===l),stu(c),e.value);render()});
}
if(token&&cur){$('#root').innerHTML='<div class="login"><p class="muted">جاري التحميل...</p></div>';
loadData().then(()=>{authed=true;render()}).catch(e=>{clearSession();authMode='login';render()})}else render();
