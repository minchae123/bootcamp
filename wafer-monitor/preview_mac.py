"""macOS preview of the same C / SQLite engine shipped in WaferMonitor.exe."""
from ctypes import *
from pathlib import Path
from datetime import datetime, timezone
import os, sys, time, tempfile, tkinter as tk
from tkinter import ttk, messagebox

SENSOR_N, PART_N, HISTORY_N = 10, 5, 60
class Model(Structure):
    _fields_ = [('db', c_void_p), ('rng', c_uint), ('error', c_char * 256)]
class Forecast(Structure):
    _fields_ = [(name, c_double) for name in ('age','indicator','slope','intercept','r2','t_stat','remaining','due_age')] + [
        (name, c_int) for name in ('count','state','rejects_null','cycle')] + [
        ('ages', c_double * HISTORY_N), ('indicators', c_double * HISTORY_N), ('history_n', c_int)]
class Snapshot(Structure):
    _fields_ = [('batch_id', c_longlong),('timestamp',c_longlong),('total_batches',c_longlong),('operating_hour',c_double),
                ('raw',c_int*SENSOR_N),('fault',c_int*SENSOR_N),('history_n',c_int),('value',c_double*SENSOR_N),
                ('history',(c_double*HISTORY_N)*SENSOR_N),('stamps',c_longlong*HISTORY_N),('forecast',Forecast*PART_N)]

lib = CDLL(sys.argv[1])
for name, args in {
    'wm_open': [POINTER(Model),c_char_p,c_longlong], 'wm_close':[POINTER(Model)], 'wm_tick':[POINTER(Model),c_longlong,c_int],
    'wm_snapshot':[POINTER(Model),POINTER(Snapshot)], 'wm_replace':[POINTER(Model),c_int,c_longlong],
    'wm_export':[POINTER(Model),c_char_p], 'wm_outside':[c_int,c_double]
}.items():
    fn = getattr(lib,name); fn.argtypes=args; fn.restype = None if name=='wm_close' else c_int

SENSORS = [
    ('TT-101','베어링 온도','RTD','°C',25,68),('VT-102','가이드 롤러 진동','가속도계','mm/s',0,7),
    ('LC-103','와이어 장력','로드셀','N',8,14),('EN-104','와이어 속도','엔코더','m/s',10,17),
    ('TT-105','냉각수 온도','RTD','°C',16,32),('FT-106','냉각수 유량','유량계','L/min',12,25),
    ('DP-107','필터 차압','차압계','kPa',0,80),('DG-108','온도센서 기준오차','참조 진단','°C',0,1.5),
    ('DG-109','장력센서 영점오차','영점 진단','N',0,1.2),('EN-110','와이어 잔량','엔코더 추정','%',5,100)]
PARTS = [('RTD 온도 센서',1.5,'°C'),('장력 로드셀',1.2,'N'),('냉각수 필터',80,'kPa'),
         ('가이드 롤러 베어링',7,'mm/s'),('다이아몬드 와이어',95,'%')]
BG,PANEL,GRID,WHITE,MUTED,TEAL,BLUE,RED,AMBER,OK = '#0b1420','#132030','#2e4053','#e7f0f8','#92a7bc','#31d4bb','#5aa7ff','#ff6e76','#ffc15c','#58da9a'
FONT = 'Apple SD Gothic Neo'
def utc(t): return datetime.fromtimestamp(t,timezone.utc).strftime('%H:%M:%S')
def now(): return int(time.time())

class App:
    def __init__(self,root,folder):
        self.root=root; self.folder=folder; self.m=Model(); self.s=Snapshot()
        folder.mkdir(parents=True,exist_ok=True)
        if not lib.wm_open(byref(self.m),os.fsencode(folder/'wafer-monitor.sqlite3'),now()):
            raise RuntimeError(self.m.error.decode())
        self.running=True;self.sensor=0;self.part=0;self.fault_sensor=-1;self.fault_ticks=0
        root.title('Wafer Monitor · macOS preview');root.geometry('1330x820');root.minsize(1050,700);root.configure(bg=BG)
        style=ttk.Style();style.theme_use('clam')
        style.configure('Treeview',background=PANEL,fieldbackground=PANEL,foreground=WHITE,rowheight=26,font=(FONT,12),borderwidth=0)
        style.configure('Treeview.Heading',background=GRID,foreground=MUTED,font=(FONT,11,'bold'),relief='flat')
        style.map('Treeview',background=[('selected','#274958')],foreground=[('selected',WHITE)])
        style.configure('TButton',font=(FONT,12),padding=6)
        self.status=tk.StringVar(value='SQLite 연결 완료 · 1초 갱신')
        top=tk.Frame(root,bg=BG);top.pack(fill='x',padx=20,pady=(12,6))
        title=tk.Frame(top,bg=BG);title.pack(side='left')
        self.label(title,'Wafer Monitor',30,WHITE,True).pack(anchor='w')
        self.label(title,'웨이퍼 제조 / 다이아몬드 와이어 절단기 WS-01 / SIMULATION',11,MUTED).pack(anchor='w')
        bar=tk.Frame(top,bg=BG);bar.pack(side='right')
        self.pause=ttk.Button(bar,text='일시정지',command=self.toggle);self.pause.pack(side='left',padx=3)
        for txt,cmd in [('이상치 주입',self.inject),('CSV 저장',self.export),('DB 폴더',self.open_folder)]:
            ttk.Button(bar,text=txt,command=cmd).pack(side='left',padx=3)
        self.label(root,self.status,11,MUTED).pack(anchor='e',padx=26)
        kpi=tk.Frame(root,bg=BG);kpi.pack(fill='x',padx=20,pady=8)
        self.kpis=[]
        for i,(name,sub) in enumerate([('센서 범위 이탈','비정상 / 전체 10개'),('최근 DB 수집 시각','1초 갱신'),('SQLite 누적 원시값','배치당 10개'),('교체 임박 / 누적 운전','실제 1초 = 가상 0.25h')]):
            kpi.columnconfigure(i,weight=1)
            card=tk.Frame(kpi,bg=PANEL,padx=13,pady=8);card.grid(row=0,column=i,sticky='nsew',padx=3)
            self.label(card,name,11,MUTED).pack(anchor='w'); v=tk.StringVar(); self.kpis.append(v)
            self.label(card,v,22,TEAL,True).pack(anchor='w');self.label(card,sub,10,MUTED).pack(anchor='w')
        main=tk.Frame(root,bg=BG);main.pack(fill='both',expand=True,padx=23,pady=(2,5));main.columnconfigure(0,weight=63);main.columnconfigure(1,weight=37);main.rowconfigure(0,weight=1)
        left=tk.Frame(main,bg=BG);left.grid(row=0,column=0,sticky='nsew',padx=(0,8));right=tk.Frame(main,bg=PANEL,padx=12,pady=8);right.grid(row=0,column=1,sticky='nsew')
        raw=tk.Frame(left,bg=PANEL,padx=10,pady=7);raw.pack(fill='x')
        self.label(raw,'실시간 원시 센서 데이터',17,WHITE,True).pack(anchor='w',pady=(0,4))
        cols=('tag','name','source','raw','value','state');self.table=ttk.Treeview(raw,columns=cols,show='headings',height=10,selectmode='browse')
        for c,txt,width in zip(cols,['TAG','측정 항목','신호 종류','RAW COUNT','측정값','상태'],[75,152,92,89,115,74]):
            self.table.heading(c,text=txt);self.table.column(c,width=width,anchor='w' if c in ('tag','name','source') else 'center',stretch=True)
        for i in range(10):self.table.insert('','end',iid=str(i),values=('','','','','',''))
        self.table.tag_configure('alarm',foreground=RED);self.table.tag_configure('normal',foreground=WHITE)
        self.table.pack(fill='x');self.table.selection_set('0');self.table.bind('<<TreeviewSelect>>',self.select_sensor)
        self.label(raw,'RAW: 가상 16-bit ADC / 엔코더 환산 코드 (0~65535)',10,MUTED).pack(anchor='w',pady=(5,0))
        chart=tk.Frame(left,bg=PANEL,padx=10,pady=7);chart.pack(fill='both',expand=True,pady=(10,0))
        self.graph_title=tk.StringVar();self.label(chart,self.graph_title,16,WHITE,True).pack(anchor='w')
        self.graph=tk.Canvas(chart,bg=PANEL,highlightthickness=0,height=173);self.graph.pack(fill='both',expand=True);self.graph.bind('<Configure>',lambda _:self.draw_sensor())
        self.label(chart,'최근 60개 샘플 · UTC 시간 · Y축 자동 확대',10,MUTED).pack(anchor='w')
        self.label(right,'예지보전 · 교체 예측',17,WHITE,True).pack(anchor='w')
        self.label(right,'최근 60개 유효 열화 데이터 / 선형회귀',11,MUTED).pack(anchor='w',pady=(0,7))
        self.parts=ttk.Treeview(right,columns=('part','state','remaining'),show='headings',height=5,selectmode='browse')
        for c,n,w in [('part','센서 / 소모품',155),('state','판정',92),('remaining','잔여 운전 h',92)]:
            self.parts.heading(c,text=n);self.parts.column(c,width=w,anchor='w' if c=='part' else 'center',stretch=True)
        for p in range(5): self.parts.insert('','end',iid=str(p),values=('','',''))
        for tag,c in [('red',RED),('amber',AMBER),('ok',OK),('muted',MUTED)]:self.parts.tag_configure(tag,foreground=c)
        self.parts.pack(fill='x');self.parts.selection_set('0');self.parts.bind('<<TreeviewSelect>>',self.select_part)
        self.detail=tk.StringVar();self.label(right,self.detail,12,WHITE,justify='left').pack(anchor='w',fill='x',pady=(14,4))
        self.health=tk.Canvas(right,bg=PANEL,highlightthickness=0,height=120);self.health.pack(fill='both',expand=True);self.health.bind('<Configure>',lambda _:self.draw_health())
        ttk.Button(right,text='선택 부품 가상 교체',command=self.replace).pack(fill='x',pady=(5,8))
        self.label(right,'판정: n≥8, R²≥0.65, t≥1.943\nH0: 기울기 ≤ 0 / 임계 도달 시 교체 표시',11,MUTED,justify='left').pack(anchor='w')
        self.label(root,'교육용 가상 센서 · 실제 장비에 연결하거나 제어하지 않습니다. 모든 수치와 교체 기준은 모의 가정값입니다.',10,MUTED).pack(anchor='w',padx=24,pady=(1,8))
        self.refresh();root.after(1000,self.timer);root.protocol('WM_DELETE_WINDOW',self.close)
    def label(self,parent,text,size,color,bold=False,justify='left'):
        kw={'textvariable':text} if isinstance(text,tk.Variable) else {'text':text}
        return tk.Label(parent,**kw,font=(FONT,size,'bold' if bold else 'normal'),fg=color,bg=parent['bg'],justify=justify)
    def fail(self):self.running=False;self.pause.configure(text='수집 재개');self.status.set('DB 오류: '+self.m.error.decode(errors='replace'))
    def snapshot(self):
        if not lib.wm_snapshot(byref(self.m),byref(self.s)):self.fail();return False
        return True
    def refresh(self):
        if not self.snapshot():return
        s=self.s
        for i,data in enumerate(SENSORS):
            tag,name,source,unit,lo,hi=data;value=s.value[i];bad=lib.wm_outside(i,value)
            self.table.item(str(i),values=(tag,name,source,f'{s.raw[i]:05d}',f'{value:.3f} {unit}' if i in (7,8) else f'{value:.2f} {unit}','주입 이상' if s.fault[i] else '범위 이탈' if bad else '정상'),tags=('alarm' if bad else 'normal',))
        near=0
        for p,part in enumerate(PARTS):
            f=s.forecast[p]
            status,tag=('교체 기준 도달','red') if f.state==2 else ('교체 임박','amber') if f.state==1 and f.remaining<=24 else ('추세 정상','ok') if f.state==1 else ('추세 불확실','muted') if f.state==3 else ('학습 대기','muted')
            near+=tag in ('red','amber');self.parts.item(str(p),values=(part[0],status,f'{f.remaining:.1f}' if f.state in (1,2) else '—'),tags=(tag,))
        for var,val in zip(self.kpis,[f'{sum(lib.wm_outside(i,s.value[i]) for i in range(10))} / 10',utc(s.timestamp)+' UTC',f'{s.total_batches*10:,} 건',f'{near}개 · {s.operating_hour:.1f} h']):var.set(val)
        self.draw_sensor();self.draw_health()
    def select_sensor(self,_):
        if self.table.selection(): self.sensor=int(self.table.selection()[0]);self.draw_sensor()
    def select_part(self,_):
        if self.parts.selection(): self.part=int(self.parts.selection()[0]);self.draw_health()
    def draw_sensor(self):
        s=self.s;i=self.sensor;name=SENSORS[i][1];unit=SENSORS[i][3];n=s.history_n
        self.graph_title.set(f'{name}  |  {s.value[i]:.3f} {unit}'); vals=list(s.history[i])[:n]
        if vals:self.chart(self.graph,vals,lo=SENSORS[i][4],hi=SENSORS[i][5],start=utc(s.stamps[0]),end=utc(s.stamps[n-1]))
    def draw_health(self):
        f=self.s.forecast[self.part];name,limit,unit=PARTS[self.part]
        due=f'예상 교체 누적 {f.due_age:.1f} h / 잔여 {f.remaining:.1f} h' if f.state in (1,2) else '예상 교체 시기: 보류'
        indicator=f'{f.indicator:.3f}' if f.history_n else '—'
        self.detail.set(f'{name}\n열화 지표: {indicator} / {limit:g} {unit}\n현재 주기: {f.age:.1f} h  ·  {due}\ny = {f.slope:.4f}x {f.intercept:+.3f}\nR² = {f.r2:.3f}  ·  t = {f.t_stat:.2f}  ·  n = {f.count}')
        if f.history_n>1:
            n=f.history_n;ages=list(f.ages)[:n];vals=list(f.indicators)[:n]
            self.chart(self.health,vals,hi=limit,start=f'{ages[0]:.1f} h',end=f'{f.age:.1f} h',include_limit=True)
        else:self.health.delete('all');self.health.create_text(12,20,text='새 주기 데이터 수집 중',fill=MUTED,anchor='nw',font=(FONT,11))
    def chart(self,c,vals,lo=None,hi=None,start='',end='',include_limit=False):
        c.delete('all');w=max(c.winfo_width(),180);h=max(c.winfo_height(),100);l,r,t,b=53,w-12,14,h-25
        mn,mx=min(vals),max(vals)
        if include_limit and hi is not None:mx=max(mx,hi)
        pad=max((mx-mn)*.12,.01);mn=max(0,mn-pad);mx+=pad
        def py(v):return b-(v-mn)/(mx-mn)*(b-t)
        for i in range(5):
            yy=t+(b-t)*i/4;val=mx-(mx-mn)*i/4
            c.create_line(l,yy,r,yy,fill=GRID);c.create_text(l-5,yy,text=f'{val:.2f}',fill=MUTED,anchor='e',font=(FONT,10))
        for v in (lo,hi):
            if v is not None and mn<=v<=mx:c.create_line(l,py(v),r,py(v),fill=AMBER,dash=(4,4))
        points=[(l+(r-l)*i/max(1,len(vals)-1),py(v)) for i,v in enumerate(vals)]
        if len(points)>1:c.create_line(*[v for p in points for v in p],fill=TEAL,width=2)
        for i,(x,y) in enumerate(points):
            bad=(lo is not None and vals[i]<lo) or (hi is not None and vals[i]>hi)
            if bad or i==len(points)-1:c.create_oval(x-3,y-3,x+3,y+3,fill=RED if bad else TEAL,outline='')
        c.create_text(l,b+13,text=start,fill=MUTED,anchor='w',font=(FONT,10));c.create_text(r,b+13,text=end,fill=MUTED,anchor='e',font=(FONT,10))
    def tick(self):
        if not lib.wm_tick(byref(self.m),now(),self.fault_sensor if self.fault_ticks else -1):self.fail();return
        if self.fault_ticks:
            self.fault_ticks-=1
            if not self.fault_ticks:self.status.set('이상치 주입 완료 · 회귀 학습 제외')
        self.refresh()
    def timer(self):
        if self.running:self.tick()
        self.root.after(1000,self.timer)
    def toggle(self):
        self.running=not self.running;self.pause.configure(text='일시정지' if self.running else '수집 재개');self.status.set('실시간 수집 중' if self.running else '일시정지 · 데이터 보존')
    def inject(self):
        self.fault_sensor=self.sensor;self.fault_ticks=5;self.running=True;self.pause.configure(text='일시정지');self.status.set('선택 센서 이상치 5개 주입');self.tick()
    def replace(self):
        if messagebox.askyesno('가상 부품 교체',f'{PARTS[self.part][0]}의 교체 이력을 기록하고 새 주기를 시작하시겠습니까?'):
            if lib.wm_replace(byref(self.m),self.part,now()):self.status.set('교체 기록 완료 · 새 주기 학습');self.tick()
            else:self.fail()
    def export(self):
        path=self.folder/f'sensor-export-{now()}.csv'
        if lib.wm_export(byref(self.m),os.fsencode(path)):self.status.set(f'CSV 저장: {path.name}');messagebox.showinfo('CSV 저장',str(path))
        else:self.fail()
    def open_folder(self):
        import subprocess
        subprocess.Popen(['open',str(self.folder)])
    def close(self):lib.wm_close(byref(self.m));self.root.destroy()

if __name__=='__main__':
    if '--engine-test' in sys.argv:
        with tempfile.TemporaryDirectory() as tmp:
            m=Model(); s=Snapshot()
            assert lib.wm_open(byref(m),os.fsencode(Path(tmp)/'engine.sqlite3'),now())
            assert lib.wm_snapshot(byref(m),byref(s)) and s.total_batches==96 and s.history_n==60
            assert all(f.state==1 for f in s.forecast)
            assert lib.wm_tick(byref(m),now()+1,0)
            assert lib.wm_snapshot(byref(m),byref(s)) and s.total_batches==97 and s.fault[0]
            lib.wm_close(byref(m))
            print('PASS: macOS preview C ABI + SQLite live data')
    elif '--smoke-test' in sys.argv:
        with tempfile.TemporaryDirectory() as tmp:
            root=tk.Tk();app=App(root,Path(tmp));root.update();app.tick();root.update()
            assert app.s.total_batches==97 and app.s.forecast[0].state==1
            app.close();print('PASS: macOS GUI smoke test (DB + live refresh)')
    else:
        root=tk.Tk();app=App(root,Path.home()/'Library'/'Application Support'/'WaferMonitor');root.mainloop()
