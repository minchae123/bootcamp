const sensor=(tag,name,unit,nom,lo,hi,dec=1)=>({tag,name,unit,nom,lo,hi,dec});
const stage=(id,name,en,steps,sensors,metric,description)=>({id,name,en,steps,sensors,metric,description});
export const stages=[
 stage('wafer','웨이퍼 제조','WAFER', ['단결정 성장로','와이어 쏘','연마 장비','세정 장비','검사 장비'],[sensor('TT-101','융액 온도','°C',1420,1414,1435),sensor('ST-102','인상 속도','mm/min',.5,.3,.7,2),sensor('LC-103','와이어 장력','N',25,23,27,2),sensor('PT-104','연마 압력','bar',.15,.12,.18,3),sensor('FT-105','초순수 유량','L/min',17,14.5,19.5),sensor('DT-106','웨이퍼 두께','µm',775,765,785)],'웨이퍼 두께','실리콘 단결정 성장부터 절단·연마·세정까지 웨이퍼 기판을 제조합니다.'),
 stage('oxidation','산화','OXIDATION',['확산로','가스 공급','막 두께 측정'],[sensor('TT-201','튜브 온도','°C',1000,980,1020),sensor('FT-202','산소 유량','sccm',2000,1800,2200,0),sensor('FT-203','질소 유량','sccm',3000,2700,3300,0),sensor('PT-204','챔버 압력','Torr',760,745,775),sensor('DT-205','산화막 두께','nm',100,95,105)],'산화막 두께','웨이퍼 표면에 산화막을 성장시켜 절연층을 형성합니다.'),
 stage('photo','포토','LITHOGRAPHY',['감광막 도포','베이크','정렬·노광','현상·측정'],[sensor('ET-301','노광량','mJ/cm²',25,24.2,25.8,2),sensor('TT-302','렌즈 온도','°C',22,21.98,22.02,3),sensor('ZT-303','초점 위치','nm',0,-22,22),sensor('ST-304','스캔 속도','mm/s',600,560,640,0),sensor('CT-305','선폭','nm',45,42,48,2)],'선폭','감광액과 마스크를 이용해 웨이퍼 표면에 회로 패턴을 전사합니다.'),
 stage('etch','식각','ETCH',['플라즈마 챔버','가스·진공','종점 검사'],[sensor('JT-401','RF 소스 출력','W',800,740,860,0),sensor('PT-402','챔버 압력','mTorr',25,22,28),sensor('FT-403','반응 가스 유량','sccm',60,55,65),sensor('TT-404','웨이퍼 온도','°C',65,55,80),sensor('DT-405','식각 깊이','nm',150,142,158)],'식각 깊이','플라즈마와 반응 가스로 불필요한 막을 제거하여 패턴을 형성합니다.'),
 stage('deposition','증착 · 이온주입','DEPOSITION / IMPLANT',['박막 증착기','이온 주입기','열처리 장비'],[sensor('TT-501','증착 온도','°C',300,285,315),sensor('PT-502','챔버 압력','mTorr',12,10,14),sensor('FT-503','전구체 유량','sccm',100,90,110),sensor('ET-504','이온 에너지','keV',50,47,53),sensor('DT-505','박막 두께','nm',30,28,32,2)],'박막 두께','박막 형성과 이온 주입으로 반도체의 전기적 특성을 조절합니다.'),
 stage('metal','금속 배선','METALLIZATION',['금속 증착','구리 도금','CMP'],[sensor('JT-601','스퍼터 전력','W',1200,1100,1300,0),sensor('TT-602','도금액 온도','°C',25,23,27),sensor('IT-603','도금 전류','A',15,13,17),sensor('PT-604','CMP 압력','bar',.2,.17,.23,3),sensor('RT-605','배선 저항','Ω',.8,.7,.9,3)],'배선 저항','구리와 금속층을 형성해 칩 내부의 소자를 연결합니다.'),
 stage('eds','EDS','ELECTRICAL DIE SORT',['웨이퍼 프로버','전기 특성 검사'],[sensor('ET-701','테스트 전압','V',1.2,1.14,1.26,3),sensor('IT-702','누설 전류','µA',.25,0,.5,3),sensor('TT-703','척 온도','°C',25,23,27),sensor('RT-704','접촉 저항','Ω',.1,.05,.2,3),sensor('YT-705','다이 양품률','%',98,95,100,2)],'다이 양품률','웨이퍼 위의 각 다이를 전기적으로 검사하여 양품과 불량을 분류합니다.'),
 stage('packaging','패키징','PACKAGING',['백그라인딩','다이싱','본딩·봉지'],[sensor('ST-801','블레이드 회전','rpm',30000,28000,32000,0),sensor('TT-802','본딩 온도','°C',180,170,190),sensor('PT-803','본딩 압력','N',3,2.7,3.3,2),sensor('DT-804','접합 높이','µm',25,23,27,2),sensor('YT-805','최종 검사 양품률','%',99,96,100,2)],'최종 검사 양품률','개별 칩을 절단하고 접합·봉지하여 완제품으로 만듭니다.')
];
export const equipments=stages.flatMap((s,i)=>s.steps.map((name,j)=>({id:`EQ-${String(i+1).padStart(2,'0')}-${j+1}`,name,stage:i,limit:100,rate:.28+(i+j)%5*.075,initial:48+(i*9+j*7)%38})));
export const totalSensors=stages.reduce((n,s)=>n+s.sensors.length,0);
export const initial=()=>({seq:0,simSeconds:0,running:true,speed:1,lotNo:0,lots:[],alarms:[],faults:{},settings:{},health:Object.fromEntries(equipments.map(e=>[e.id,{age:0,wear:e.initial,cycle:1}])),events:[]});
export function addLot(state,type){state.lotNo++;state.lots.unshift({id:`LOT-${String(state.lotNo).padStart(4,'0')}`,type,stage:0,progress:0,good:25,total:25,defects:[],status:'running',created:Date.now()});}
export function advance(state,now=Date.now(),random=Math.random){
 state.seq++;state.simSeconds+=state.speed;
 const values={},health={};let abnormal=[];
 for(let i=0;i<stages.length;i++){
  const s=stages[i], readings=[];
  values[s.id]=s.sensors.map((x,j)=>{
   const span=x.hi-x.lo, target=state.settings[s.id]?.[x.tag]??x.nom;
   let v=target+(random()-.5)*span*.27+Math.sin(state.seq*.14+j*1.4)*span*.10;
   // Educational coupled process model; coefficients are illustrative.
   if(j===s.sensors.length-1){
    const r=k=>readings[k]-s.sensors[k].nom;
    const wet=state.lots.some(l=>l.status==='running'&&l.stage===1&&l.type==='습식');
    v+=[
     ()=>-1.1*r(2)-80*r(3)+.2*r(4),
     ()=>.18*r(0)+.002*r(1)+(wet?1.5:0),
     ()=>-.9*r(0)+.025*Math.abs(r(2))+.002*r(3),
     ()=>.025*r(0)-.5*r(1)+.35*r(2),
     ()=>.03*r(0)+.06*r(2),
     ()=>-.00004*r(0)-.025*r(2)+.25*r(3),
     ()=>-12*Math.max(0,r(1))-.1*Math.abs(r(2)),
     ()=>-.00007*Math.abs(r(0))-.06*Math.abs(r(1))-.6*Math.abs(r(2))
    ][i]();
   }
   if(state.faults[s.id]===x.tag)v=x.hi+span*.45;
   // 16-bit virtual transducer: mapping and inverse conversion share a scale.
   const min=x.lo-span,max=x.hi+span;
   const raw=Math.round(Math.max(0,Math.min(1,(v-min)/(max-min)))*65535);
   const val=Number((min+raw/65535*(max-min)).toFixed(x.dec)), outside=val<x.lo||val>x.hi;
   readings.push(val);
   if(outside)abnormal.push({stage:i,tag:x.tag,name:x.name,value:val,unit:x.unit});
   return {tag:x.tag,value:val,raw,outside};
  });
 }
 for(const e of equipments){const h=state.health[e.id];h.age+=.25*state.speed;h.wear+=e.rate*.25*state.speed;health[e.id]={age:h.age,indicator:h.wear+(random()-.5)*.16,cycle:h.cycle};}
 for(const l of state.lots){if(l.status!=='running')continue;
  l.progress+=state.speed*100/(24+l.stage*3);
  if(abnormal.some(a=>a.stage===l.stage)&&!l.defects.includes(l.stage)){l.good=Math.max(0,l.good-2);l.defects.push(l.stage);}
  if(l.progress>=100-1e-8){l.progress=0;l.stage++;if(l.stage===stages.length){l.status=l.good===l.total?'done':'defect';l.progress=100;}}
 }
 for(const a of abnormal){let existing=state.alarms.find(x=>x.stage===a.stage&&x.tag===a.tag&&x.active);if(!existing)state.alarms.unshift({...a,at:now,active:true});}
 for(const a of state.alarms)if(a.active&&!abnormal.some(b=>a.stage===b.stage&&a.tag===b.tag))a.active=false;
 state.alarms=state.alarms.slice(0,100);
 return {seq:state.seq,ts:now,simSeconds:state.simSeconds,values,health,abnormal};
}
export function replace(state,id){const h=state.health[id];state.events.unshift({id,at:Date.now(),cycle:h.cycle,age:h.age});state.health[id]={age:0,wear:0,cycle:h.cycle+1};}
export function forecast(points,limit=100){
 if(!points.length)return {state:'learning',n:0};const n=points.length,last=points[n-1];
 if(last.indicator>=limit)return {state:'due',remaining:0,age:last.age,n};
 if(n<8)return {state:'learning',age:last.age,n};
 const mx=points.reduce((s,p)=>s+p.age,0)/n,my=points.reduce((s,p)=>s+p.indicator,0)/n;
 let xx=0,xy=0,yy=0;for(const p of points){xx+=(p.age-mx)**2;xy+=(p.age-mx)*(p.indicator-my);yy+=(p.indicator-my)**2;}
 const slope=xx?xy/xx:0,intercept=my-slope*mx,r2=xx&&yy?Math.min(1,xy*xy/(xx*yy)):0;
 const t=r2>=.999999?999:Math.sign(slope)*Math.sqrt(r2*(n-2)/(1-r2));
 if(slope<=0||r2<.65||t<1.943)return {state:'uncertain',n,slope,r2,t,age:last.age};
 const due=(limit-intercept)/slope,remaining=Math.max(0,due-last.age);
 return {state:remaining===0?'due':remaining<=24?'soon':'normal',remaining,due,n,slope,intercept,r2,t,age:last.age};
}
