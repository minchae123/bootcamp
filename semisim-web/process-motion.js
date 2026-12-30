// Educational visual overlays on the original EXE stills; coordinates match 420:331 source images.
const W=420,H=331,TAU=Math.PI*2;
const lerp=(a,b,t)=>a+(b-a)*t;
const rand=n=>{const a=Math.sin(n*127.1+311.7)*43758.5453;return a-Math.floor(a)};
const frac=x=>x-Math.floor(x);
const clipEllipse=(c,x,y,rx,ry)=>{c.beginPath();c.ellipse(x,y,rx,ry,0,0,TAU);c.clip()};
const ellipse=(c,x,y,rx,ry,color,width=1)=>{c.beginPath();c.ellipse(x,y,rx,ry,0,0,TAU);c.strokeStyle=color;c.lineWidth=width;c.stroke()};
function glow(c,x,y,rx,ry,color,opacity){
 c.save();c.translate(x,y);c.scale(rx,ry);const g=c.createRadialGradient(0,0,0,0,0,1);g.addColorStop(0,'rgba('+color+','+opacity+')');g.addColorStop(.5,'rgba('+color+','+(opacity*.48)+')');g.addColorStop(1,'rgba('+color+',0)');c.fillStyle=g;c.fillRect(-1,-1,2,2);c.restore();
}
function point(c,x,y,r,color,alpha=1){c.globalAlpha=alpha;c.fillStyle=color;c.beginPath();c.arc(x,y,r,0,TAU);c.fill();c.globalAlpha=1;}
function streak(c,x,y,dx,dy,color,alpha=1){c.globalAlpha=alpha;c.strokeStyle=color;c.lineWidth=1.25;c.beginPath();c.moveTo(x,y);c.lineTo(x+dx,y+dy);c.stroke();c.globalAlpha=1;}
function particle(c,x,y,r,color,a){point(c,x,y,r,color,a);if(r>1)glow(c,x,y,r*4,r*4,'255,244,222',a*.25);}
const scenes=[
 // Crystal growth: molten silicon convection, radiant heat and rotating crystal glints.
 (c,t,a)=>{glow(c,208,255,69,57,'255,151,49',a*(.43+.18*Math.sin(t*2)));c.save();c.beginPath();c.rect(149,208,120,81);c.clip();for(let j=0;j<24;j++){const p=frac(rand(j+10)+t*.13),x=154+rand(j+43)*105+Math.sin(p*6+j)*6,y=283-p*70;particle(c,x,y,1+rand(j)*1.4,'#fff0bc',a*.65*Math.sin(p*Math.PI));}c.restore();for(let j=0;j<10;j++){let th=t*.9+j*TAU/10;point(c,208+23*Math.cos(th),145+9*Math.sin(th),1.25,'#fff2d1',a*.7);} },
 // Oxidation: gas molecules stream upward inside the hot quartz tube.
 (c,t,a)=>{glow(c,208,161,90,180,'255,149,56',a*(.22+.08*Math.sin(t*2.2)));c.save();c.beginPath();c.rect(124,0,156,331);c.clip();for(let j=0;j<54;j++){let p=frac(rand(j+3)+t*(.075+rand(j+70)*.2));let x=128+rand(j+9)*145+5*Math.sin(p*8+j);let y=331-p*340;streak(c,x,y,0,5,'#fff0d5',a*.31);particle(c,x,y,1+rand(j+4)*.8,'#fff4dd',a*.8);}c.restore();},
 // Photolithography: exposure beam pulses and a wafer scan traverses the focal spot.
 (c,t,a)=>{glow(c,210,217,43,62,'217,183,255',a*(.4+.23*Math.sin(t*2.7)));glow(c,210,241,33,15,'255,235,255',a*.7);c.save();clipEllipse(c,210,241,34,13);let y=229+frac(t*.38)*24;c.fillStyle='rgba(255,255,240,'+a*.75+')';c.fillRect(175,y,70,1.6);c.restore();for(let j=0;j<6;j++){let p=frac(t*.5+j/6);ellipse(c,210,241,9+p*24,3+p*8,'rgba(251,237,255,'+a*(1-p)*.65+')');}},
 // Etch: descending plasma ions and reactive flashes on the circular wafer.
 (c,t,a)=>{glow(c,210,151,110,84,'227,213,255',a*(.26+.12*Math.sin(t*3.2)));c.save();c.beginPath();c.rect(80,91,244,113);c.clip();for(let j=0;j<84;j++){let p=frac(rand(j+1)+t*(.34+rand(j+100)*.42)),spread=22+p*100,x=210+(rand(j+30)-.5)*2*spread,y=93+p*115;streak(c,x,y,0,5+rand(j+11)*5,'#fff',a*.55);particle(c,x,y,.7+rand(j+22)*.8,'#fffdf5',a*Math.sin(p*Math.PI));}c.restore();c.save();clipEllipse(c,207,204,77,18);for(let j=0;j<22;j++){let p=frac(t*1.35+rand(j+300)),x=207+(rand(j+118)-.5)*135,y=204+(rand(j+209)-.5)*24;glow(c,x,y,9,4,'255,235,248',a*Math.pow(1-p,3)*.75);}c.restore();},
 // Deposition and ion implantation: particles descend and condense on the wafer.
 (c,t,a)=>{glow(c,210,182,102,52,'232,186,255',a*.27);for(let j=0;j<74;j++){let p=frac(rand(j+8)+t*(.19+rand(j+51)*.35)),x=210+(rand(j+19)-.5)*196,y=139+p*66+Math.sin(j)*4;particle(c,x,y,1+rand(j+25),'#ffe2f8',a*Math.sin(p*Math.PI)*.91);}c.save();clipEllipse(c,211,194,85,21);let p=frac(t*.45);ellipse(c,211,194,12+p*76,3+p*18,'rgba(255,233,255,'+a*(1-p)*.8+')',1.6);c.restore();},
 // Metallization: conductive signal pulses along copper interconnects.
 (c,t,a)=>{const lines=[[95,231,267,292],[84,222,264,273],[93,209,282,259],[110,198,290,239],[130,181,302,211],[107,241,237,286]];lines.forEach((l,j)=>{let p=frac(t*(.4+j*.035)+j*.21),x=lerp(l[0],l[2],p),y=lerp(l[1],l[3],p);glow(c,x,y,10,6,'255,221,134',a*.75);streak(c,x,y,-8,-3,'#fff4c2',a*.8);point(c,x,y,1.6,'#fffbe4',a);});},
 // EDS: a moving test scan and die test indicators.
 (c,t,a)=>{c.save();clipEllipse(c,260,183,68,24);const y=159+frac(t*.32)*48;c.fillStyle='rgba(238,255,212,'+a*.45+')';c.fillRect(190,y-2,140,4);streak(c,191,y,138,0,'#f4ffd6',a);for(let j=0;j<9;j++){let p=frac(t*.5+rand(j+6));let x=206+rand(j+13)*105,yy=168+rand(j+44)*29;if(p<.3)glow(c,x,yy,8,5,'211,255,117',a*(1-p/.3)*.7);}c.restore();glow(c,206,142,18,8,'255,236,162',a*(.35+.3*Math.sin(t*5)));},
 // Packaging: bonding energy pulses along successive gold-wire arcs.
 (c,t,a)=>{const k=Math.floor(t*2)%10,p=frac(t*2),x=262+k*8.7,y=112+k*12.2;glow(c,248,109,19,13,'255,219,131',a*(.2+.55*Math.pow(Math.sin(p*Math.PI),8)));for(let j=0;j<10;j++){let q=frac(t*.6+j*.11);let xx=260+j*8.7+q*23,yy=112+j*12.2-22*Math.sin(q*Math.PI)+q*27;point(c,xx,yy,1.5,'#fff2a0',a*.74);}glow(c,x,y,9,6,'255,228,149',a*(1-p)*.68);}
];
export function visualMarkup(i,name){return '<div class="process-visual" data-process-visual="'+i+'"><img src="/assets/p'+(i+1)+'.webp" alt="'+name+' 설비 시뮬레이션 이미지"><canvas class="process-motion" aria-hidden="true"></canvas></div>';}
export function retainVisuals(root,html){
 // Keep scene nodes (and their decoded images/canvas) alive across the sensor refresh.
 const old=new Map([...root.querySelectorAll('[data-process-visual]')].map(el=>[el.dataset.processVisual,el]));
 const temp=document.createElement('template');temp.innerHTML=html;
 for(const el of temp.content.querySelectorAll('[data-process-visual]')){const prev=old.get(el.dataset.processVisual);if(prev)el.replaceWith(prev);}
 root.replaceChildren(temp.content);
}
let simClock=0,last=0,lastDraw=0;
const reduced=typeof matchMedia==='function'?matchMedia('(prefers-reduced-motion: reduce)'):null;
export function startProcessMotion(getState){
 function frame(now){
  requestAnimationFrame(frame);
  const state=getState();if(!state){last=now;return;}
  if(last&&state.running&&!reduced?.matches)simClock+=Math.min(.08,(now-last)/1000)*Math.sqrt(state.speed||1);
  last=now;if(now-lastDraw<32)return;lastDraw=now;
  if(document.hidden)return;
  for(const el of document.querySelectorAll('[data-process-visual]')){
   const i=Number(el.dataset.processVisual),canvas=el.querySelector('canvas'),r=canvas.getBoundingClientRect();if(!r.width||!r.height)continue;
   const active=state.lots.some(l=>l.stage===i&&l.status==='running'),alarm=state.alarms.some(x=>x.stage===i&&x.active);
   const ratio=Math.min(devicePixelRatio||1,2),cw=Math.round(r.width*ratio),ch=Math.round(r.height*ratio);
   if(canvas.width!==cw||canvas.height!==ch){canvas.width=cw;canvas.height=ch;}
   const c=canvas.getContext('2d');c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,cw,ch);
   const scale=Math.max(cw/W,ch/H);c.setTransform(scale,0,0,scale,(cw-W*scale)/2,(ch-H*scale)/2);
   scenes[i]?.(c,simClock,active?1:.55);
   if(alarm){glow(c,210,166,200,160,'255,93,62',.09+.05*Math.sin(simClock*4));}
  }
 }
 requestAnimationFrame(frame);
}
