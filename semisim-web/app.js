import {stages,equipments,totalSensors,initial,addLot,advance,replace,forecast} from './model.js';
import * as DB from './db.js';
import {visualMarkup, retainVisuals, startProcessMotion} from './process-motion.js';
const $=s=>document.querySelector(s), esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const nf=n=>Number(n).toLocaleString('ko-KR'), time=t=>new Date(t).toLocaleTimeString('ko-KR',{hour12:false}), pct=(n,d)=>d?((100*n/d).toFixed(1)+'%'):'—';
const stateNames={normal:'정상',soon:'교체 임박',due:'교체 기준 도달',learning:'학습 중',uncertain:'예측 보류'};
let db,state,history=[],latest=null, busy=false,queued=false,route='',selectedSensor=0,selectedEq='',level=0,eqFilter='all',lotFilter='all', guideCache={},guideLoading=new Set(),toastTimer;
const say=message=>{const t=$('#toast');t.textContent=message;t.style.display='block';clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.style.display='none',3400);};
const badge=(t,kind='')=>`<span class="pill ${kind}"><i class="dot"></i>${esc(t)}</span>`;
const statusBadge=f=>badge(stateNames[f.state],f.state==='due'?'bad':f.state==='soon'||f.state==='uncertain'?'warn':'');
const stageLots=i=>state.lots.filter(l=>l.stage===i&&l.status==='running');
const activeAlerts=()=>state.alarms.filter(a=>a.active);
const finished=()=>state.lots.filter(l=>l.status!=='running');
const bindLink=(path,label,number='')=>`<a class="nav ${route===path?'active':''}" href="${path}" data-nav><span class="num">${number}</span>${label}</a>`;
function currentRoute(){let p=location.pathname.replace(/\/$/,'');if(p==='')p='/dashboard';return p;}
function stageIndex(){return stages.findIndex(s=>route==='/dashboard/processes/'+s.id);}
function renderShell(){
 const i=stageIndex(), title=i>=0?stages[i].name:route.endsWith('/lots')?'로트 추적':route.endsWith('/equipment')?'설비 관리':'공장 통합 현황';
 $('#sidebar').innerHTML=`<div class="brand"><div class="logo">▦</div><div><b>SemiSim</b><small>FAB CONTROL SYSTEM</small></div></div><div class="nav-label">관제</div>${bindLink('/dashboard','전체 현황','⌂')}${bindLink('/dashboard/lots','로트 추적','▤')}<div class="nav-label">반도체 8대 공정</div>${stages.map((s,i)=>bindLink('/dashboard/processes/'+s.id,s.name,String(i+1).padStart(2,'0'))).join('')}<div class="nav-label">관리</div>${bindLink('/dashboard/equipment','설비 관리','⚙')}<div class="sidefoot">SIMULATION MODE<br>가상 센서 · 로컬 DB</div>`;
 $('#header').innerHTML=`<div><div class="crumb">SemiSim / ${i>=0?'공정 관제':'통합 관제'}</div><h1 class="header-title">${title}</h1></div><div class="controls"><span id="live-status"></span><button class="btn primary" data-action="lot" data-type="건식">＋ 건식 투입</button><button class="btn" data-action="lot" data-type="습식">＋ 습식 투입</button><button class="btn" data-action="toggle" id="toggle"></button><select id="speed" aria-label="시뮬레이션 배속">${[1,2,4,8].map(v=>`<option value="${v}" ${v===state.speed?'selected':''}>${v}×</option>`).join('')}</select><button class="btn" data-action="reset" title="시뮬레이션 초기화">초기화</button></div>`;
 renderStatus();
}
function renderStatus(){
 $('#live-status').innerHTML=badge(state.running?'실시간 수집':'일시정지',state.running?'':'warn');
 $('#toggle').textContent=state.running?'일시정지':'재개';
}
const stat=(label,val,sub,color='')=>`<div class="stat"><div class="label">${label}</div><strong class="${color}">${val}</strong><small>${sub}</small></div>`;
function stats(){
 const f=finished(), good=f.reduce((n,l)=>n+l.good,0),total=f.reduce((n,l)=>n+l.total,0);
 return `<div class="stats">${stat('진행 로트',nf(state.lots.length-f.length)+'<small> LOT</small>','8대 공정 · 가상 웨이퍼','blue')}${stat('완료 웨이퍼',nf(total)+'<small> 장</small>',`완료 로트 ${f.length}개`)}${stat('누적 양품률',pct(good,total),`양품 ${good} / ${total}장`,'green')}${stat('활성 경보',activeAlerts().length+'<small> 건</small>',`DB 수집 ${nf(history.length)} 배치`,activeAlerts().length?'red':'green')}</div>`;
}
function lotTable(list,compact=false){
 if(!list.length)return '<div class="empty">아직 투입된 로트가 없습니다. 상단에서 건식 또는 습식 재료를 투입하세요.</div>';
 return `<div class="table-wrap"><table><thead><tr><th>로트 ID</th><th>레시피</th><th>현재 공정</th><th>공정 진행</th><th>양품</th><th>상태</th></tr></thead><tbody>${list.map(l=>`<tr><td><b>${esc(l.id)}</b></td><td>${esc(l.type)}</td><td>${l.status==='running'?stages[l.stage].name:'완료'}</td><td><div class="lot-steps" aria-label="${l.stage}개 공정 통과">${stages.map((s,i)=>`<i title="${s.name}" class="${l.defects.includes(i)?'failed':i<l.stage?'passed':i===l.stage?'current':''}"></i>`).join('')}</div></td><td>${l.good}/${l.total}</td><td>${badge(l.status==='running'?`${Math.min(100,l.progress).toFixed(0)}% 진행`:l.status==='done'?'완료':'불량 포함',l.status==='defect'?'bad':'')}</td></tr>`).join('')}</tbody></table></div>`;
}
function alarms(i=null,all=false){
 const arr=(all?state.alarms:activeAlerts()).filter(a=>i===null||a.stage===i).slice(0,all?30:6);
 if(!arr.length)return '<div class="empty"><span class="green">✓ 정상</span><br>현재 측정값이 정상 범위 안에 있습니다.</div>';
 return `<div class="panel-body">${arr.map(a=>`<div class="alarm" style="${a.active?'':'opacity:.65;border-color:#aeb9b0'}"><b>${esc(stages[a.stage].name)} · ${esc(a.name)}</b><br><span class="tiny muted">${time(a.at)} · ${esc(a.tag)} · ${a.value} ${esc(a.unit)} · ${a.active?'활성':'해제'}</span></div>`).join('')}</div>`;
}
function dashboard(){
 return stats()+`<div class="section-head"><h2>공정 라인 현황</h2><span class="muted tiny">전공정 6개 · 후공정 2개　|　공정 카드를 선택하세요</span></div><div class="stage-grid">${stages.map((s,i)=>{
 const lots=stageLots(i),a=activeAlerts().filter(x=>x.stage===i),m=latest?.values[s.id]?.at(-1),progress=lots.length?Math.max(...lots.map(x=>x.progress)):0;
 return `<a class="stage-card" data-nav href="/dashboard/processes/${s.id}"><div class="stage-img">${visualMarkup(i,s.name)}<span>${String(i+1).padStart(2,'0')} / ${s.en.split(' ')[0]}</span></div><div class="stage-body"><div class="stage-title">${s.name}${badge(a.length?'경보':lots.length?'가동':'대기',a.length?'bad':'')}</div><div class="stage-meta"><span>로트 <b>${lots.length}</b> · 설비 ${s.steps.length}대</span><span>${m?m.value+' '+s.sensors.at(-1).unit:'—'}</span></div><div class="stage-progress"><i style="width:${Math.min(100,progress)}%"></i></div></div></a>`;
 }).join('')}</div><div class="lower"><section class="panel"><div class="panel-head"><h2>로트 진행 현황</h2><a class="tiny muted" data-nav href="/dashboard/lots">전체 로트 보기 ›</a></div>${lotTable(state.lots.slice(0,8),true)}</section><section class="panel"><div class="panel-head"><h2>실시간 공정 경보</h2>${badge(activeAlerts().length+'건',activeAlerts().length?'bad':'')}</div>${alarms()}</section></div>`;
}
function sensorRows(s){return s.sensors.map((x,j)=>{const v=latest?.values[s.id]?.[j];return `<tr data-sensor="${j}" class="${selectedSensor===j?'selected':''}"><td class="blue">${x.tag}</td><td>${x.name}</td><td>${v?String(v.raw).padStart(5,'0'):'—'}</td><td class="${v?.outside?'red':''}"><b>${v?v.value.toFixed(x.dec):'—'}</b> ${x.unit}</td><td>${x.lo} – ${x.hi}</td><td>${badge(v?.outside?'범위 이탈':'정상',v?.outside?'bad':'')}</td></tr>`;}).join('');}
function healthFor(e){const h=state.health[e.id];const points=history.slice(-60).map(x=>x.health[e.id]).filter(p=>p&&p.cycle===h.cycle);return {points,forecast:forecast(points,e.limit)};}
function guideHTML(i){
 const data=guideCache[i];if(!data){if(!guideLoading.has(i)){guideLoading.add(i);fetch('/guides/p'+(i+1)+'.json').then(r=>r.json()).then(x=>{guideCache[i]=x;guideLoading.delete(i);if(stageIndex()===i)renderContent();}).catch(()=>{guideCache[i]={levels:[]};guideLoading.delete(i);});}return '<div class="empty">공정 해설 로딩 중…</div>';}
 const levels=data.levels||[];if(!levels.length)return '<div class="empty">해설 자료가 없습니다.</div>';
 const l=levels[Math.min(level,levels.length-1)];const text=r=>(r||[]).map(x=>Array.isArray(x)?(x[1]?'<b>'+esc(x[0])+'</b>':esc(x[0])):x.m?' <span class="muted">[수식]</span> ':'').join('');
 return `<div class="panel-body guide"><div class="toolbar"><select id="guide-level" aria-label="해설 난이도">${levels.map((a,j)=>`<option value="${j}" ${j===level?'selected':''}>${esc(a.n)}</option>`).join('')}</select><span class="tiny muted">Finalv1 내장 해설</span></div><p>${esc(l.d)}</p><div class="guide-scroll">${(l.b||[]).map(b=>b.t==='h'?'<h3>'+esc(b.s)+'</h3>':b.t==='p'||b.t==='li'||b.t==='ol'?'<p>'+((b.t==='li')?'• ':b.t==='ol'?esc(b.k)+'. ':'')+text(b.r)+'</p>':b.t==='eq'?'<p class="formula">'+esc(b.n)+'<br>'+esc(b.tex||'')+'</p>':'').join('')}</div></div>`;
}
function detail(i){
 const s=stages[i],lots=stageLots(i),sensors=latest?.values[s.id]||[],a=activeAlerts().filter(x=>x.stage===i),eq=equipments.filter(e=>e.stage===i);
 const d=s.sensors[selectedSensor]; const e=eq.find(x=>x.id===selectedEq)||eq[0];selectedEq=e.id; const f=healthFor(e).forecast;
 return `<div class="detail-top"><section class="panel hero">${visualMarkup(i,s.name)}<div class="hero-caption"><span class="pill">${i+1} / 8　${s.en}</span><h2>${s.name}</h2><span>${s.description}</span></div></section><section class="panel"><div class="panel-head"><h2>설비 운전 현황</h2>${badge(a.length?'이상 발생':lots.length?'가동 중':'대기',a.length?'bad':'')}</div><div class="panel-body"><div class="equipment-list">${eq.map(x=>`<button class="equipment ${e.id===x.id?'selected':''}" data-action="eq-select" data-id="${x.id}"><strong>${x.name}</strong><small>${x.id}</small><br>${statusBadge(healthFor(x).forecast)}</button>`).join('')}</div><div class="section-head"><span class="muted">선택 설비 · ${e.name}</span><b class="${f.state==='soon'?'amber':f.state==='due'?'red':'green'}">${f.remaining!==undefined?f.remaining.toFixed(1)+' h 잔여':'학습/예측 보류'}</b></div><div class="tiny muted">공정 로트 ${lots.map(l=>l.id).join(', ')||'없음'}　·　가상 운전시간 ${state.health[e.id].age.toFixed(2)} h</div></div></section></div><div class="detail-grid"><div><section class="panel"><div class="panel-head"><h2>실시간 센서 원시값</h2><span class="tiny muted">IndexedDB · 1초 주기</span></div><div class="sensor-grid">${s.sensors.map((x,j)=>`<button data-sensor="${j}" class="sensor-tile ${selectedSensor===j?'active':''}"><span>${x.name}</span><strong class="${sensors[j]?.outside?'red':'green'}">${sensors[j]?.value?.toFixed(x.dec)??'—'}</strong> <small>${x.unit}</small><span>${x.tag}</span></button>`).join('')}</div><div class="table-wrap"><table><thead><tr><th>TAG</th><th>측정 항목</th><th>RAW</th><th>현재값</th><th>정상 범위</th><th>상태</th></tr></thead><tbody>${sensorRows(s)}</tbody></table></div></section><section class="panel" style="margin-top:14px"><div class="panel-head"><h2>${d.name} 실시간 추세</h2><span class="tiny muted">최근 60개 샘플 / ${d.unit}</span></div><div class="panel-body"><canvas class="chart" id="sensor-chart" aria-label="${d.name} 실시간 그래프"></canvas></div></section><section class="panel" style="margin-top:14px"><div class="panel-head"><h2>현재 공정 로트</h2></div>${lotTable(lots)}</section></div><div><section class="panel"><div class="panel-head"><h2>레시피 · 가상 제어</h2></div><div class="panel-body settings"><div class="tiny muted">선택 센서의 목표값을 변경하면 시뮬레이션 측정값에 반영됩니다.</div><form id="recipe-form"><label class="field" for="setpoint">${d.name}<input id="setpoint" name="setpoint" type="number" step="any" required value="${state.settings[s.id]?.[d.tag]??d.nom}"></label><div class="toolbar" style="margin-top:10px"><button class="btn primary" type="submit">설정 적용</button><button class="btn" type="button" data-action="recipe-reset">기준값</button></div></form><hr style="border:0;border-top:1px solid var(--line);width:100%"><button class="btn danger" data-action="fault">${state.faults[s.id]?'이상 해제':'선택 센서 이상 주입'}</button><button class="btn" data-action="export" data-stage="${s.id}">센서 로그 CSV 저장</button></div></section><section class="panel" style="margin-top:14px"><div class="panel-head"><h2>공정 경보</h2></div>${alarms(i)}</section><section class="panel" style="margin-top:14px"><div class="panel-head"><h2>공정 원리 해설</h2></div>${guideHTML(i)}</section></div></div>`;
}
function lotsPage(){
 const f=finished(),rows=state.lots.filter(l=>lotFilter==='all'||(lotFilter==='running'?l.status==='running':l.status!=='running'));
 return stats()+`<section class="panel"><div class="panel-head"><h2>로트 이력</h2><div class="toolbar"><select id="lot-filter" aria-label="로트 필터"><option value="all">전체</option><option value="running" ${lotFilter==='running'?'selected':''}>진행 중</option><option value="done" ${lotFilter==='done'?'selected':''}>완료</option></select><button class="btn" data-action="export-lots">CSV 저장</button></div></div>${lotTable(rows)}</section><section class="panel" style="margin-top:14px"><div class="panel-head"><h2>공정 이상 이력</h2></div>${alarms(null,true)}</section>`;
}
function equipmentPage(){
 const eq=equipments.filter(x=>eqFilter==='all'||String(x.stage)===eqFilter);const e=equipments.find(x=>x.id===selectedEq&&eq.includes(x))||eq[0];selectedEq=e.id;const {points,forecast:f}=healthFor(e),current=state.health[e.id];
 const all=equipments.map(x=>healthFor(x).forecast);
 return `<div class="stats">${stat('가상 설비',equipments.length+'대','8대 공정')}${stat('교체 임박',all.filter(x=>x.state==='soon').length+'대','잔여 운전시간 24h 이하','amber')}${stat('교체 기준 도달',all.filter(x=>x.state==='due').length+'대','열화 지표 100 이상','red')}${stat('정비 이력',state.events.length+'건','가상 교체 기록','blue')}</div><div class="detail-grid"><section class="panel"><div class="panel-head"><h2>설비 예지보전</h2><select id="eq-filter" aria-label="공정 선택"><option value="all">전체 공정</option>${stages.map((s,i)=>`<option value="${i}" ${eqFilter===String(i)?'selected':''}>${s.name}</option>`).join('')}</select></div><div class="table-wrap"><table><thead><tr><th>설비</th><th>운전시간</th><th>열화 지표</th><th>예상 잔여</th><th>상태</th></tr></thead><tbody>${eq.map(x=>{const h=state.health[x.id],p=healthFor(x).forecast;return `<tr data-action="eq-select" data-id="${x.id}" class="${x.id===e.id?'selected':''}" style="cursor:pointer"><td><b>${x.name}</b><br><span class="muted">${x.id} · ${stages[x.stage].name}</span></td><td>${h.age.toFixed(1)} h</td><td>${h.wear.toFixed(1)}</td><td>${p.remaining!==undefined?p.remaining.toFixed(1)+' h':'—'}</td><td>${statusBadge(p)}</td></tr>`}).join('')}</tbody></table></div></section><div><section class="panel"><div class="panel-head"><h2>${e.name}</h2>${statusBadge(f)}</div><div class="panel-body"><div class="muted tiny">예상 잔여 가상 운전시간</div><div class="forecast-big ${f.state==='due'?'red':f.state==='soon'?'amber':'green'}">${f.remaining!==undefined?f.remaining.toFixed(1)+' h':'—'}</div><p class="muted">열화 ${current.wear.toFixed(2)} / 100 · 사용 ${current.age.toFixed(1)} h</p><p class="tiny muted">R² ${f.r2?.toFixed(3)??'—'}　t ${f.t?.toFixed(2)??'—'}　n ${f.n}<br>교체 기준: n≥8, 양의 기울기, R²≥0.65, t≥1.943</p><canvas class="chart" id="health-chart" aria-label="설비 열화 추세 그래프"></canvas><button class="btn primary" data-action="replace" data-id="${e.id}">선택 설비 가상 교체</button></div></section><section class="panel" style="margin-top:14px"><div class="panel-head"><h2>교체 이력</h2></div><div class="panel-body">${state.events.length?state.events.slice(0,10).map(x=>`<p class="tiny muted">${esc(x.id)} · ${time(x.at)} · 이전 사용 ${x.age.toFixed(1)}h</p>`).join(''):'<div class="empty">교체 이력이 없습니다.</div>'}</div></section></div></div>`;
}
function drawChart(el,points,opts={}){
 if(!el||!points.length)return;const rect=el.getBoundingClientRect(),dpi=devicePixelRatio||1,w=rect.width,h=rect.height;el.width=w*dpi;el.height=h*dpi;const ctx=el.getContext('2d');ctx.scale(dpi,dpi);
 const l=50,r=w-12,t=12,b=h-30;let vals=points.map(x=>x.value),min=Math.min(...vals),max=Math.max(...vals);
 if(opts.limit!==undefined)max=Math.max(max,opts.limit);
 const pad=Math.max((max-min)*.13,.001);min-=pad;max+=pad;
 let x=j=>l+(r-l)*j/Math.max(1,points.length-1),y=v=>b-(v-min)/(max-min)*(b-t);
 ctx.font='11px sans-serif';ctx.textAlign='right';ctx.fillStyle='#67736a';ctx.strokeStyle='#e0e5dd';
 for(let k=0;k<5;k++){let yy=t+(b-t)*k/4;ctx.beginPath();ctx.moveTo(l,yy);ctx.lineTo(r,yy);ctx.stroke();ctx.fillText((max-(max-min)*k/4).toFixed(opts.dec??1),l-5,yy+4);}
 for(let bound of [opts.lo,opts.hi,opts.limit])if(bound!==undefined&&bound>=min&&bound<=max){ctx.strokeStyle='#a36418';ctx.setLineDash([5,4]);ctx.beginPath();ctx.moveTo(l,y(bound));ctx.lineTo(r,y(bound));ctx.stroke();ctx.setLineDash([]);}
 ctx.strokeStyle='#397456';ctx.lineWidth=2;ctx.beginPath();points.forEach((p,j)=>j?ctx.lineTo(x(j),y(p.value)):ctx.moveTo(x(j),y(p.value)));ctx.stroke();
 points.forEach((p,j)=>{if(p.outside||j===points.length-1){ctx.fillStyle=p.outside?'#b63e3e':'#397456';ctx.beginPath();ctx.arc(x(j),y(p.value),3,0,Math.PI*2);ctx.fill();}});
 ctx.fillStyle='#67736a';ctx.textAlign='left';ctx.fillText(points[0].label,l,b+18);ctx.textAlign='right';ctx.fillText(points.at(-1).label,r,b+18);
}
function renderContent(){
 if(!state)return;const i=stageIndex(),guideScroll=$('.guide-scroll')?.scrollTop||0;
 retainVisuals($('#content'),(i>=0?detail(i):route.endsWith('/lots')?lotsPage():route.endsWith('/equipment')?equipmentPage():dashboard())+`<div class="footer">1초당 가상 0.25 h × 배속 · SIMULATION ONLY · 모든 측정값, 정상 범위 및 교체 예측은 교육용 가정값입니다. 실제 장비 제어 및 정비 판단에 사용하지 마세요.　·　DB 최근 수집 ${latest?time(latest.ts):'—'}</div>`);
 if($('.guide-scroll'))$('.guide-scroll').scrollTop=guideScroll;
 if(i>=0){const s=stages[i],d=s.sensors[selectedSensor];drawChart($('#sensor-chart'),history.slice(-60).map(b=>({...b.values[s.id][selectedSensor],label:time(b.ts)})),{lo:d.lo,hi:d.hi,dec:d.dec});}
 if(route.endsWith('/equipment')){const e=equipments.find(e=>e.id===selectedEq);if(e){const {points}=healthFor(e);drawChart($('#health-chart'),points.map(p=>({value:p.indicator,label:p.age.toFixed(1)+'h',outside:p.indicator>=e.limit})),{limit:e.limit});}}
}
function navigate(path,push=true){route=path;selectedSensor=0;selectedEq='';level=0;if(push)window.history.pushState({},'',path);renderShell();renderContent();window.scrollTo(0,0);}
function safeRefresh(){if(!document.activeElement?.matches('input, select'))renderContent();renderStatus();}
async function tick(force=false){
 if(busy||!state||(!state.running&&!force))return;busy=true;
 try{const sample=advance(state);await DB.save(db,state,sample);latest=await DB.latest(db,sample.seq);if(!latest)throw Error('DB sample missing');history.push(latest);if(history.length>1800)history.shift();safeRefresh();}
 catch(e){state.running=false;say('DB 오류: '+e.message);renderStatus();}finally{busy=false;}
}
async function persist(){try{await DB.save(db,state);}catch(e){say('저장 실패: '+e.message);}}
function download(name,rows){const csv=rows.map(row=>row.map(v=>'"'+String(v??'').replaceAll('"','""')+'"').join(',')).join('\r\n');const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\ufeff',csv],{type:'text/csv;charset=utf-8'}));a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1000);}
document.addEventListener('click',async e=>{
 const nav=e.target.closest('[data-nav]');if(nav){e.preventDefault();navigate(nav.getAttribute('href'));return;}
 const s=e.target.closest('[data-sensor]');if(s){selectedSensor=Number(s.dataset.sensor);renderContent();return;}
 const el=e.target.closest('[data-action]');if(!el||!state)return;const action=el.dataset.action,i=stageIndex(),st=stages[i];
 if(action==='lot'){addLot(state,el.dataset.type);await persist();renderContent();say('새 로트를 투입했습니다.');}
 else if(action==='toggle'){state.running=!state.running;await persist();renderStatus();say(state.running?'수집 재개':'수집 일시정지');}
 else if(action==='reset'){
  if(busy){say('샘플 저장 중입니다. 잠시 후 다시 눌러주세요.');return;}if(!confirm('이 브라우저의 시뮬레이션 기록을 초기화하시겠습니까?'))return;
  busy=true;try{await DB.reset(db);state=initial();history=[];latest=null;await persist();}finally{busy=false;}await tick(true);renderShell();renderContent();say('가상 공장 초기화 완료');
 }else if(action==='fault'&&st){if(state.faults[st.id])delete state.faults[st.id];else state.faults[st.id]=st.sensors[selectedSensor].tag;await persist();renderContent();say(state.faults[st.id]?'가상 이상치 주입 중':'이상 주입 해제');}
 else if(action==='eq-select'){selectedEq=el.dataset.id;renderContent();}
 else if(action==='recipe-reset'&&st){delete state.settings[st.id]?.[st.sensors[selectedSensor].tag];await persist();renderContent();say('기준 설정값으로 복귀');}
 else if(action==='replace'){if(!confirm('선택 설비의 가상 교체 이력을 기록하고 열화 주기를 초기화할까요?'))return;replace(state,el.dataset.id);await persist();renderContent();say('가상 교체 기록 저장 완료');}
 else if(action==='export'){const st=stages.find(s=>s.id===el.dataset.stage);const rows=[['batch','timestamp','process','tag','value','unit','raw_count','alarm']];for(const b of history)for(let j=0;j<st.sensors.length;j++){const x=b.values[st.id][j];rows.push([b.seq,new Date(b.ts).toISOString(),st.name,x.tag,x.value,st.sensors[j].unit,x.raw,x.outside?1:0]);}download(st.id+'-sensors.csv',rows);}
 else if(action==='export-lots'){download('lots.csv',[['lot','recipe','stage','status','good','total'],...state.lots.map(l=>[l.id,l.type,stages[l.stage]?.name||'완료',l.status,l.good,l.total])]);}
});
document.addEventListener('change',async e=>{const t=e.target;if(t.id==='speed'){state.speed=Number(t.value);await persist();}else if(t.id==='guide-level'){level=Number(t.value);renderContent();}else if(t.id==='eq-filter'){eqFilter=t.value;renderContent();}else if(t.id==='lot-filter'){lotFilter=t.value;renderContent();}});
document.addEventListener('submit',async e=>{if(e.target.id!=='recipe-form')return;e.preventDefault();const s=stages[stageIndex()],d=s.sensors[selectedSensor],v=Number($('#setpoint').value);if(!Number.isFinite(v))return;const span=d.hi-d.lo;if(v<d.lo-2*span||v>d.hi+2*span){say('교육용 가상 설정 범위를 벗어났습니다.');return;}state.settings[s.id]??={};state.settings[s.id][d.tag]=v;await persist();document.activeElement?.blur();renderContent();say('설정값 적용 완료');});
window.addEventListener('popstate',()=>navigate(currentRoute(),false));window.addEventListener('resize',()=>{if(state)safeRefresh();});
async function boot(){
 try{db=await DB.open();const saved=await DB.load(db);state=saved.state||initial();history=saved.history;latest=history.at(-1)||null;
 if(!latest){for(let j=0;j<32;j++){const sample=advance(state,Date.now()-(31-j)*1000);await DB.save(db,state,sample);history.push(await DB.latest(db,sample.seq));}latest=history.at(-1);}
 navigate(currentRoute(),false);startProcessMotion(()=>state);setInterval(()=>tick(),1000);}
 catch(e){$('#content').innerHTML='<div class="panel panel-body">DB 초기화 실패: '+esc(e.message)+'</div>';}
}
boot();
