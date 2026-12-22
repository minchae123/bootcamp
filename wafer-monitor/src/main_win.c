#include "win.h"
#include "core.h"

#define W 1440
#define H 900
#define BG RGB(11,20,32)
#define PANEL RGB(19,32,48)
#define PANEL2 RGB(24,40,59)
#define GRID RGB(46,64,83)
#define WHITE RGB(231,240,248)
#define MUTED RGB(146,167,188)
#define TEAL RGB(49,212,187)
#define BLUE RGB(90,167,255)
#define RED RGB(255,110,118)
#define AMBER RGB(255,193,92)
#define OK RGB(88,218,154)
#define INK RGB(12,31,44)
#define FONT_COUNT 6
#define B(X) (sizeof(X)/sizeof((X)[0]))
#define FMT(BUF,...) do{_snwprintf(BUF,B(BUF)-1,__VA_ARGS__);BUF[B(BUF)-1]=0;}while(0)

static Model model;
static Snapshot snap, staging;
static int running=1, db_error=0, selected_sensor=0, selected_part=0, fault_sensor=-1, fault_ticks=0;
static wchar_t folder[768],dbpath[1024],status_text[230]=L"SQLite DB 연결 및 초기 가상 데이터 준비 완료";
static HFONT fonts[FONT_COUNT];
static HDC dc;
static HWND main_window;
static const wchar_t *sensor_names[SENSOR_N]={
    L"베어링 온도",L"가이드 롤러 진동",L"와이어 장력",L"와이어 속도",L"냉각수 온도",L"냉각수 유량",L"필터 차압",L"온도센서 기준오차",L"장력센서 영점오차",L"와이어 잔량"
};
static const wchar_t *units[SENSOR_N]={L"°C",L"mm/s",L"N",L"m/s",L"°C",L"L/min",L"kPa",L"°C",L"N",L"%"};
static const wchar_t *sources[SENSOR_N]={L"RTD",L"가속도계",L"로드셀",L"엔코더",L"RTD",L"유량계",L"차압계",L"참조 진단",L"영점 진단",L"엔코더 추정"};
static const wchar_t *part_names[PART_N]={L"RTD 온도 센서",L"장력 로드셀",L"냉각수 필터",L"가이드 롤러 베어링",L"다이아몬드 와이어"};
static const wchar_t *indicators[PART_N]={L"기준온도 오차",L"영점 오차",L"필터 차압",L"베어링 진동",L"스풀 사용률"};
static const wchar_t *part_units[PART_N]={L"°C",L"N",L"kPa",L"mm/s",L"%"};

static sqlite3_int64 unix_now(void){
    FILETIME ft;GetSystemTimeAsFileTime(&ft);
    unsigned long long t=((unsigned long long)ft.dwHighDateTime<<32)|ft.dwLowDateTime;
    return (sqlite3_int64)((t-116444736000000000ULL)/10000000ULL);
}
static int utf8(const wchar_t*s,char*out,int sz){return WideCharToMultiByte(65001,0,s,-1,out,sz,0,0)>0;}
static void widen(const char*s,wchar_t*out,int sz){if(!MultiByteToWideChar(65001,0,s,-1,out,sz))out[0]=0;}
static void error_message(HWND hwnd,const wchar_t*prefix){
    wchar_t detail[256],msg[560];widen(model.error,detail,B(detail));FMT(msg,L"%ls\n%ls",prefix,detail);
    MessageBoxW(hwnd,msg,L"Wafer Monitor",MB_OK|MB_ICONERROR);
}
static void clock_label(sqlite3_int64 t,wchar_t*out,int len){
    int s=(int)(t%86400);if(s<0)s+=86400;
    _snwprintf(out,len-1,L"%02d:%02d:%02d",s/3600,(s/60)%60,s%60);out[len-1]=0;
}
static void rectfill(int x,int y,int w,int h,COLORREF c){
    RECT r={x,y,x+w,y+h};HBRUSH b=CreateSolidBrush(c);FillRect(dc,&r,b);DeleteObject(b);
}
static void line(int x,int y,int xx,int yy,COLORREF c,int width,int dash){
    HPEN p=CreatePen(dash?1:0,width,c);HGDIOBJ old=SelectObject(dc,p);MoveToEx(dc,x,y,0);LineTo(dc,xx,yy);SelectObject(dc,old);DeleteObject(p);
}
static void rounded(int x,int y,int w,int h,int radius,COLORREF color,COLORREF border){
    HBRUSH b=CreateSolidBrush(color);HPEN p=CreatePen(0,1,border);HGDIOBJ ob=SelectObject(dc,b),op=SelectObject(dc,p);
    RoundRect(dc,x,y,x+w,y+h,radius,radius);SelectObject(dc,op);SelectObject(dc,ob);DeleteObject(p);DeleteObject(b);
}
static void dot(int x,int y,int r,COLORREF color){
    HPEN p=CreatePen(0,1,color);HBRUSH b=CreateSolidBrush(color);HGDIOBJ op=SelectObject(dc,p),ob=SelectObject(dc,b);
    Ellipse(dc,x-r,y-r,x+r+1,y+r+1);SelectObject(dc,ob);SelectObject(dc,op);DeleteObject(b);DeleteObject(p);
}
static void txt(int x,int y,int w,int h,const wchar_t*s,int font,COLORREF color,UINT align){
    RECT r={x,y,x+w,y+h};SelectObject(dc,fonts[font]);SetBkMode(dc,1);SetTextColor(dc,color);
    DrawTextW(dc,s,-1,&r,align|DT_SINGLELINE|DT_VCENTER|DT_NOPREFIX|DT_END_ELLIPSIS);
}
static void button(int x,int y,int w,int h,const wchar_t*s,int active){
    rounded(x,y,w,h,12,active?TEAL:PANEL2,active?TEAL:GRID);txt(x+4,y,w-8,h,s,1,active?INK:WHITE,DT_CENTER);
}
static void panel(int x,int y,int w,int h){rounded(x,y,w,h,16,PANEL,GRID);}
static void badge(int x,int y,int w,int h,const wchar_t*s,COLORREF color){
    rounded(x,y,w,h,10,PANEL2,color);txt(x,y,w,h,s,0,color,DT_CENTER);
}
static void kpi(int x,const wchar_t*label,const wchar_t*value,const wchar_t*description,COLORREF color){
    panel(x,97,338,93);
    txt(x+16,108,306,20,label,0,MUTED,0);
    txt(x+16,128,306,34,value,3,color,0);
    txt(x+16,165,306,16,description,0,MUTED,0);
}
static void raw_table(void){
    panel(24,204,852,374);
    txt(44,214,520,31,L"실시간 원시 센서 데이터",2,WHITE,0);
    txt(565,215,291,29,L"DB 조회 · 1초 갱신 · 행 선택 → 그래프",0,MUTED,DT_RIGHT);
    rectfill(40,252,820,26,PANEL2);
    txt(48,252,88,26,L"TAG",0,MUTED,0);
    txt(142,252,202,26,L"측정 항목",0,MUTED,0);
    txt(345,252,95,26,L"신호 종류",0,MUTED,0);
    txt(445,252,95,26,L"RAW COUNT",0,MUTED,DT_RIGHT);
    txt(549,252,150,26,L"측정값",0,MUTED,DT_RIGHT);
    txt(729,252,117,26,L"상태",0,MUTED,DT_CENTER);
    for(int i=0;i<SENSOR_N;i++){
        int y=278+i*28;wchar_t tag[20],v[64],r[24];
        int alarm=wm_outside(i,snap.value[i]);widen(WM_SENSORS[i].tag,tag,B(tag));
        if(i==selected_sensor){rectfill(40,y,820,28,PANEL2);rectfill(40,y,3,28,TEAL);}
        else if(i%2==0)rectfill(40,y,820,28,RGB(21,35,51));
        line(43,y+28,857,y+28,GRID,1,0);
        txt(48,y,94,28,tag,1,i==selected_sensor?TEAL:BLUE,0);
        txt(142,y,198,28,sensor_names[i],1,WHITE,0);
        txt(345,y,98,28,sources[i],0,MUTED,0);
        FMT(r,L"%05d",snap.raw[i]);txt(445,y,95,28,r,4,WHITE,DT_RIGHT);
        FMT(v,L"%.*f %ls",WM_SENSORS[i].precision,snap.value[i],units[i]);
        txt(549,y,150,28,v,4,alarm?RED:WHITE,DT_RIGHT);
        badge(749,y+4,91,20,snap.fault[i]?L"주입 이상":alarm?L"범위 이탈":L"정상",alarm||snap.fault[i]?RED:OK);
    }
    txt(43,559,808,15,L"RAW: 가상 16-bit ADC / 엔코더 환산 코드 (0~65535) · 측정값은 각 신호의 공학 단위 환산값",0,MUTED,0);
}
static double maxd(double a,double b){return a>b?a:b;}
static double mind(double a,double b){return a<b?a:b;}
static int graph_y(double v,double lo,double hi,int top,int bottom){
    return bottom-(int)((v-lo)/(hi-lo)*(bottom-top)+0.5);
}
static void sensor_graph(void){
    int si=selected_sensor,n=snap.history_n;
    double lo,hi,pad,diff;wchar_t title[100],v[110],t0[32],t1[32],axis[30];
    panel(24,591,852,285);
    FMT(title,L"%ls  |  최근 %d개 샘플",sensor_names[si],n);txt(44,600,520,27,title,2,WHITE,0);
    FMT(v,L"정상범위 %.2f ~ %.2f %ls",WM_SENSORS[si].low,WM_SENSORS[si].high,units[si]);txt(555,600,300,27,v,0,MUTED,DT_RIGHT);
    txt(44,628,800,19,L"가로축: 수집 순서 · UTC 기록 시각 · 비연속 구간은 압축 표시",0,MUTED,0);
    if(n==0){txt(44,660,812,180,L"수집 데이터 대기 중",2,MUTED,DT_CENTER);return;}
    lo=hi=snap.history[si][0];
    for(int i=1;i<n;i++){lo=mind(lo,snap.history[si][i]);hi=maxd(hi,snap.history[si][i]);}
    diff=hi-lo;pad=maxd(diff*.15,WM_SENSORS[si].full_scale*.003);
    lo=maxd(0,lo-pad);hi+=pad;if(hi-lo<0.00001)hi=lo+1;
    int left=109,right=850,top=653,bottom=823;
    for(int k=0;k<5;k++){
        double val=hi-(hi-lo)*k/4.;int gy=top+(bottom-top)*k/4;
        FMT(axis,L"%.2f",val);txt(47,gy-8,51,16,axis,0,MUTED,DT_RIGHT);line(left,gy,right,gy,GRID,1,0);
    }
    double limits[2]={WM_SENSORS[si].low,WM_SENSORS[si].high};
    for(int j=0;j<2;j++)if(limits[j]>=lo&&limits[j]<=hi){int gy=graph_y(limits[j],lo,hi,top,bottom);line(left,gy,right,gy,AMBER,1,1);}
    for(int i=1;i<n;i++){
        int x0=left+(right-left)*(i-1)/(n>1?n-1:1),x1=left+(right-left)*i/(n>1?n-1:1);
        int y0=graph_y(snap.history[si][i-1],lo,hi,top,bottom),y1=graph_y(snap.history[si][i],lo,hi,top,bottom);
        line(x0,y0,x1,y1,TEAL,2,0);
    }
    for(int i=0;i<n;i++){int x=left+(right-left)*i/(n>1?n-1:1);if(wm_outside(si,snap.history[si][i])||i==n-1)dot(x,graph_y(snap.history[si][i],lo,hi,top,bottom),3,wm_outside(si,snap.history[si][i])?RED:TEAL);}
    clock_label(snap.stamps[0],t0,B(t0));clock_label(snap.stamps[n-1],t1,B(t1));
    txt(left,827,150,20,t0,0,MUTED,0);txt(right-150,827,150,20,t1,0,MUTED,DT_RIGHT);
    dot(112,855,4,TEAL);txt(123,845,155,20,L"DB 측정값",0,MUTED,0);dot(280,855,4,RED);txt(291,845,170,20,L"정상범위 이탈",0,MUTED,0);
    txt(530,845,320,20,L"Y축: 최근 데이터 자동 확대",0,MUTED,DT_RIGHT);
}
static COLORREF forecast_color(const Forecast*f){
    if(f->state==2)return RED;if(f->state==1)return f->remaining<=24?AMBER:OK;return MUTED;
}
static const wchar_t*forecast_state(const Forecast*f){
    if(f->state==2)return L"교체 기준 도달";if(f->state==1)return f->remaining<=24?L"교체 임박":L"추세 정상";
    return f->state==3?L"추세 불확실":L"학습 대기";
}
static void mini_graph(const Forecast*f,double limit){
    int left=954,right=1393,top=690,bottom=790,n=f->history_n;
    if(n<2){txt(left,top,right-left,bottom-top,L"교체 이후 데이터 수집 중",1,MUTED,DT_CENTER);return;}
    double xmin=f->ages[0],xmax=f->age,lo=limit,hi=limit;
    if(f->state==1)xmax=maxd(xmax,f->due_age);
    if(xmax-xmin<1e-6)xmax=xmin+1;
    for(int i=0;i<n;i++){lo=mind(lo,f->indicators[i]);hi=maxd(hi,f->indicators[i]);}
    double pad=maxd((hi-lo)*.10,limit*.02);hi+=pad;lo=maxd(0,lo-pad);
    for(int j=0;j<3;j++)line(left,top+(bottom-top)*j/2,right,top+(bottom-top)*j/2,GRID,1,0);
    int ly=graph_y(limit,lo,hi,top,bottom);line(left,ly,right,ly,AMBER,1,1);
    txt(left,ly-18,148,17,L"교체 임계값",0,AMBER,0);
    for(int i=1;i<n;i++){
        int x0=left+(int)((f->ages[i-1]-xmin)/(xmax-xmin)*(right-left));
        int x1=left+(int)((f->ages[i]-xmin)/(xmax-xmin)*(right-left));
        line(x0,graph_y(f->indicators[i-1],lo,hi,top,bottom),x1,graph_y(f->indicators[i],lo,hi,top,bottom),TEAL,2,0);
    }
    if(f->state==1){
        int xp=left+(int)((f->age-xmin)/(xmax-xmin)*(right-left));
        double pred=f->intercept+f->slope*f->age;
        int yp=graph_y(maxd(lo,mind(hi,pred)),lo,hi,top,bottom);
        line(xp,yp,right,ly,BLUE,1,1);dot(right,ly,4,AMBER);
    }
    wchar_t a[40],b[40];FMT(a,L"%.1f h",xmin);FMT(b,L"%.1f h",xmax);
    txt(left,792,120,17,a,0,MUTED,0);txt(right-130,792,130,17,b,0,MUTED,DT_RIGHT);
}
static void maintenance(void){
    panel(892,204,524,672);
    txt(912,214,480,30,L"예지보전 · 교체 예측",2,WHITE,0);
    txt(912,243,480,19,L"선형회귀  |  부품별 최근 60개 유효 데이터",0,MUTED,0);
    for(int p=0;p<PART_N;p++){
        Forecast*f=&snap.forecast[p];COLORREF c=forecast_color(f);int y=269+p*53;wchar_t v[64],a[88];
        rounded(908,y,492,48,10,p==selected_part?PANEL2:PANEL,p==selected_part?TEAL:GRID);
        txt(922,y+2,274,23,part_names[p],1,WHITE,0);
        FMT(a,L"%ls · %ls",p<2?L"센서":L"소모품/부품",forecast_state(f));txt(922,y+25,266,17,a,0,c,0);
        if(f->state==1||f->state==2)FMT(v,L"%.1f h",f->remaining);else FMT(v,L"—");
        txt(1192,y+2,193,29,v,3,c,DT_RIGHT);txt(1192,y+29,193,15,L"예상 잔여 운전시간",0,MUTED,DT_RIGHT);
    }
    Forecast*f=&snap.forecast[selected_part];wchar_t a[160],b[160],c[160],d[160];
    line(911,541,1398,541,GRID,1,0);
    txt(912,548,480,26,part_names[selected_part],2,WHITE,0);
    if(f->history_n)FMT(a,L"열화 지표  %.3f / %.3f %ls",f->indicator,WM_PARTS[selected_part].limit,part_units[selected_part]);
    else FMT(a,L"열화 지표  — / %.3f %ls",WM_PARTS[selected_part].limit,part_units[selected_part]);
    txt(912,580,487,22,a,1,WHITE,0);
    if(f->state==1||f->state==2)FMT(b,L"현재 %.1f h · 교체 예상 %.1f h (누적)",f->age,f->due_age);
    else FMT(b,L"현재 %.1f h · 예측 보류",f->age);
    txt(912,603,487,20,b,0,forecast_color(f),0);
    FMT(c,L"y = %.4f x %ls %.3f   |   R² %.3f   |   n = %d",f->slope,f->intercept<0?L"-":L"+",f->intercept<0?-f->intercept:f->intercept,f->r2,f->count);
    txt(912,628,487,19,c,0,MUTED,0);
    FMT(d,L"t = %.2f · H0: 기울기 ≤ 0 · x: 운전 h / y: %ls",f->t_stat,indicators[selected_part]);
    txt(912,649,487,19,d,0,MUTED,0);
    mini_graph(f,WM_PARTS[selected_part].limit);
    button(912,818,231,32,L"선택 부품 가상 교체",1);
    txt(1151,818,246,32,L"교체 이력 DB 기록 · 학습 초기화",0,MUTED,DT_RIGHT);
    txt(912,853,488,15,L"판정: n ≥ 8 · t ≥ 1.943 · R² ≥ 0.65 / 임계값 도달 즉시",0,MUTED,0);
}
static void paint_all(void){
    wchar_t a[96],b[96],c[96],d[96],time[32];int alarms=0,near=0;
    rectfill(0,0,W,H,BG);
    for(int i=0;i<SENSOR_N;i++)if(wm_outside(i,snap.value[i]))alarms++;
    for(int p=0;p<PART_N;p++)if(snap.forecast[p].state==2||(snap.forecast[p].state==1&&snap.forecast[p].remaining<=24))near++;
    txt(24,9,695,42,L"Wafer Monitor",5,WHITE,0);
    txt(26,49,685,27,L"웨이퍼 제조  /  다이아몬드 와이어 절단기 WS-01  /  가상 설비",1,MUTED,0);
    badge(738,16,127,34,db_error?L"DB 오류":running?L"● LIVE":L"일시정지",db_error?RED:running?OK:AMBER);
    button(876,16,122,34,running?L"일시정지":L"수집 재개",1);
    button(1007,16,147,34,fault_ticks>0?L"이상치 주입 중":L"이상치 주입",0);
    button(1163,16,120,34,L"CSV 저장",0);
    button(1292,16,123,34,L"DB 폴더",0);
    txt(738,57,677,21,status_text,0,db_error?RED:MUTED,DT_RIGHT);
    line(24,84,1416,84,GRID,1,0);
    FMT(a,L"%d / %d",alarms,SENSOR_N);kpi(24,L"센서 범위 이탈",a,L"비정상 센서 / 전체 채널",alarms?RED:OK);
    clock_label(snap.timestamp,time,B(time));FMT(b,L"%ls UTC",time);kpi(374,L"최근 DB 수집 시각",b,L"1초마다 저장 및 재조회",WHITE);
    FMT(c,L"%I64d 건",(long long)snap.total_batches*SENSOR_N);kpi(724,L"SQLite 누적 원시값",c,L"배치당 센서 값 10건",BLUE);
    FMT(d,L"%d개 · %.1f h",near,snap.operating_hour);kpi(1074,L"교체 임박 / 모의 누적 운전",d,L"실제 1초 = 모의 0.25 운전시간",near?AMBER:TEAL);
    raw_table();sensor_graph();maintenance();
    txt(24,879,1392,16,L"SIMULATION ONLY  ·  장비/임계값/열화율은 교육용 가정값이며 실제 장비 정비 기준이 아닙니다. 하드웨어 제어 없음.",0,MUTED,0);
}
static void refresh(HWND hwnd,int tick){
    if(tick&&!wm_tick(&model,unix_now(),fault_ticks>0?fault_sensor:-1)){
        db_error=1;running=0;widen(model.error,status_text,B(status_text));InvalidateRect(hwnd,0,0);return;
    }
    if(tick&&fault_ticks>0){fault_ticks--;if(!fault_ticks)wcscpy(status_text,L"이상치 주입 완료 · 학습 데이터에서 제외");}
    if(!wm_snapshot(&model,&staging)){db_error=1;running=0;widen(model.error,status_text,B(status_text));}
    else{snap=staging;db_error=0;}
    InvalidateRect(hwnd,0,0);
}
static int hit(int x,int y,int l,int t,int w,int h){return x>=l&&x<l+w&&y>=t&&y<t+h;}
static void on_click(HWND hwnd,int x,int y){
    if(hit(x,y,876,16,122,34)){
        running=!running;wcscpy(status_text,running?L"수집 재개 · 가상 센서 → SQLite → 조회":L"수집 정지 · 저장 데이터는 유지됩니다");
        if(running)refresh(hwnd,1);
    }else if(hit(x,y,1007,16,147,34)){
        fault_sensor=selected_sensor;fault_ticks=5;running=1;wcscpy(status_text,L"선택 센서에 5개 샘플 동안 이상 신호 주입");refresh(hwnd,1);
    }else if(hit(x,y,1163,16,120,34)){
        wchar_t fn[1024],part[80],msg[1150];char path[4096];wcscpy(fn,folder);FMT(part,L"\\sensor-export-%I64d.csv",(long long)unix_now());wcscat(fn,part);
        if(!utf8(fn,path,B(path))||!wm_export(&model,path)){error_message(hwnd,L"CSV 저장 실패");}
        else{wcscpy(status_text,L"CSV 저장 완료 · DB 폴더에서 확인");FMT(msg,L"원시값 CSV를 저장했습니다.\n%ls",fn);MessageBoxW(hwnd,msg,L"CSV 저장 완료",MB_OK|MB_ICONINFORMATION);}
    }else if(hit(x,y,1292,16,123,34)){
        HINSTANCE result=ShellExecuteW(hwnd,L"open",folder,0,0,1);
        if((long long)result<=32)MessageBoxW(hwnd,folder,L"DB 폴더를 열 수 없습니다.",MB_OK|MB_ICONERROR);
    }else if(hit(x,y,40,278,820,280)){
        selected_sensor=(y-278)/28;
    }else if(hit(x,y,908,269,492,265)){
        selected_part=(y-269)/53;
    }else if(hit(x,y,912,818,231,32)){
        wchar_t q[180];FMT(q,L"%ls 가상 교체를 기록하시겠습니까?\n이전 이력은 보존되고 새 교체 주기에서 다시 학습합니다.",part_names[selected_part]);
        if(MessageBoxW(hwnd,q,L"가상 부품 교체",MB_YESNO|MB_ICONQUESTION)==IDYES){
            if(!wm_replace(&model,selected_part,unix_now()))error_message(hwnd,L"교체 기록 실패");
            else{wcscpy(status_text,L"가상 교체 완료 · 새 주기의 센서 데이터를 수집합니다");refresh(hwnd,1);}
        }
    }
    InvalidateRect(hwnd,0,0);
}
static LRESULT wndproc(HWND hwnd,UINT msg,WPARAM wp,LPARAM lp){
    if(msg==WM_PAINT){
        PAINTSTRUCT ps;RECT r;HDC target=BeginPaint(hwnd,&ps);GetClientRect(hwnd,&r);
        int w=r.right,h=r.bottom;
        if(w>0&&h>0){
            HDC buf=CreateCompatibleDC(target);HBITMAP bitmap=buf?CreateCompatibleBitmap(target,w,h):0;
            HGDIOBJ old=bitmap?SelectObject(buf,bitmap):0;dc=bitmap?buf:target;
            SetMapMode(dc,8);SetWindowExtEx(dc,W,H,0);SetViewportExtEx(dc,w,h,0);
            paint_all();SetMapMode(dc,1);
            if(bitmap){BitBlt(target,0,0,w,h,buf,0,0,SRCCOPY);SelectObject(buf,old);DeleteObject(bitmap);}
            if(buf)DeleteDC(buf);
        }
        EndPaint(hwnd,&ps);return 0;
    }
    if(msg==WM_ERASEBKGND)return 1;
    if(msg==WM_TIMER&&wp==1){if(running)refresh(hwnd,1);return 0;}
    if(msg==WM_SIZE){InvalidateRect(hwnd,0,0);return 0;}
    if(msg==WM_GETMINMAXINFO){MINMAXINFO*m=(MINMAXINFO*)lp;m->ptMinTrackSize.x=1024;m->ptMinTrackSize.y=680;return 0;}
    if(msg==WM_LBUTTONDOWN){
        RECT r;GetClientRect(hwnd,&r);if(r.right>0&&r.bottom>0){
            int x=(short)(lp&0xffff),y=(short)((lp>>16)&0xffff);on_click(hwnd,x*W/r.right,y*H/r.bottom);
        }return 0;
    }
    if(msg==WM_DESTROY){KillTimer(hwnd,1);for(int i=0;i<FONT_COUNT;i++)if(fonts[i])DeleteObject(fonts[i]);wm_close(&model);PostQuitMessage(0);return 0;}
    return DefWindowProcW(hwnd,msg,wp,lp);
}
void entry(void){
    HINSTANCE instance=GetModuleHandleW(0);WNDCLASSEXW wc={0};MSG msg;char path[4096];
    DWORD n=GetEnvironmentVariableW(L"LOCALAPPDATA",folder,680);
    if(!n||n>=680){MessageBoxW(0,L"LOCALAPPDATA 경로를 읽을 수 없습니다.",L"Wafer Monitor",MB_OK|MB_ICONERROR);ExitProcess(1);}
    wcscat(folder,L"\\WaferMonitor");CreateDirectoryW(folder,0);
    wcscpy(dbpath,folder);wcscat(dbpath,L"\\wafer-monitor.sqlite3");
    if(!utf8(dbpath,path,B(path))||!wm_open(&model,path,unix_now())||!wm_snapshot(&model,&snap)){
        error_message(0,L"SQLite 데이터베이스 초기화 오류");wm_close(&model);ExitProcess(1);
    }
    int sizes[FONT_COUNT]={14,16,20,27,16,35};int weights[FONT_COUNT]={400,600,700,700,600,700};
    for(int i=0;i<FONT_COUNT;i++)fonts[i]=CreateFontW(-sizes[i],0,0,0,weights[i],0,0,0,1,0,0,5,0,L"Malgun Gothic");
    wc.cbSize=sizeof(wc);wc.lpfnWndProc=wndproc;wc.hInstance=instance;wc.hCursor=LoadCursorW(0,(const wchar_t*)32512);wc.lpszClassName=L"WaferMonitorNative";
    if(!RegisterClassExW(&wc)){MessageBoxW(0,L"창 등록 실패",L"Wafer Monitor",MB_OK|MB_ICONERROR);ExitProcess(1);}
    int sw=GetSystemMetrics(0),sh=GetSystemMetrics(1),ww=sw>1480?1440:sw-32,hh=sh>980?930:sh-80;
    if(ww<1024)ww=1024;if(hh<680)hh=680;
    main_window=CreateWindowExW(0,wc.lpszClassName,L"Wafer Monitor  |  WS-01 Simulation",WS_OVERLAPPEDWINDOW|WS_VISIBLE,CW_USEDEFAULT,CW_USEDEFAULT,ww,hh,0,0,instance,0);
    if(!main_window){MessageBoxW(0,L"창 생성 실패",L"Wafer Monitor",MB_OK|MB_ICONERROR);ExitProcess(1);}
    ShowWindow(main_window,1);UpdateWindow(main_window);
    if(!SetTimer(main_window,1,1000,0)){MessageBoxW(main_window,L"1초 타이머를 시작할 수 없습니다.",L"Wafer Monitor",MB_OK|MB_ICONERROR);ExitProcess(1);}
    while(GetMessageW(&msg,0,0,0)>0){TranslateMessage(&msg);DispatchMessageW(&msg);}
    ExitProcess(0);
}
