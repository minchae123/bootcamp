#include "../src/core.h"
#include <assert.h>
#include <math.h>
#include <stdlib.h>
static long long scalar(Model*m,const char*sql){
    sqlite3_stmt*q=0;assert(sqlite3_prepare_v2(m->db,sql,-1,&q,0)==SQLITE_OK);
    assert(sqlite3_step(q)==SQLITE_ROW);long long v=sqlite3_column_int64(q,0);sqlite3_finalize(q);return v;
}
static void regression_tests(void){
    Forecast f={0};f.history_n=10;f.age=9;
    for(int i=0;i<10;i++){f.ages[i]=i;f.indicators[i]=2+0.5*i;}
    wm_regress(&f,12);assert(f.state==1&&fabs(f.slope-.5)<1e-8&&fabs(f.r2-1)<1e-8);assert(fabs(f.remaining-11)<1e-8&&f.rejects_null);
    memset(&f,0,sizeof(f));f.history_n=10;f.age=9;
    for(int i=0;i<10;i++){f.ages[i]=i;f.indicators[i]=5-i*.1;}
    wm_regress(&f,12);assert(f.state==3&&!f.rejects_null);
    memset(&f,0,sizeof(f));f.history_n=3;f.age=2;
    for(int i=0;i<3;i++){f.ages[i]=i;f.indicators[i]=i;}
    wm_regress(&f,12);assert(f.state==0);
    wm_regress(&f,1.5);assert(f.state==2&&f.remaining==0);
}
int main(int argc,char**argv){
    assert(argc==3);
    regression_tests();
    Model m;Snapshot s;sqlite3_int64 t=1800000000;
    assert(wm_open(&m,argv[1],t));assert(wm_snapshot(&m,&s));
    assert(s.total_batches==96&&s.history_n==60);
    assert(scalar(&m,"SELECT COUNT(*) FROM sensor_sample")==960);
    assert(scalar(&m,"SELECT COUNT(*) FROM health_sample")==480);
    for(int p=0;p<PART_N;p++){
        Forecast*f=&s.forecast[p];
        assert(f->state==1&&f->remaining>0&&f->r2>.65&&f->rejects_null);
        printf("%-23s age %.2f / due %.2f / remaining %.2f h / R2=%.3f, t=%.2f\n",WM_PARTS[p].name,f->age,f->due_age,f->remaining,f->r2,f->t_stat);
    }
    for(int i=0;i<SENSOR_N;i++){
        assert(fabs(s.value[i]-s.raw[i]*WM_SENSORS[i].full_scale/65535.)<1e-8);
    }
    assert(wm_tick(&m,t+1,7));assert(wm_snapshot(&m,&s));assert(s.total_batches==97&&s.fault[7]&&wm_outside(7,s.value[7]));
    assert(scalar(&m,"SELECT COUNT(*) FROM health_sample")==484);
    assert(scalar(&m,"SELECT COUNT(*) FROM sensor_sample WHERE injected=1")==1);
    assert(wm_replace(&m,0,t+2));assert(wm_snapshot(&m,&s));assert(s.forecast[0].cycle==2&&s.forecast[0].history_n==0&&s.forecast[0].state==0);
    assert(wm_tick(&m,t+2,-1));assert(wm_snapshot(&m,&s));assert(s.forecast[0].history_n==1&&s.forecast[0].state==0);
    for(int i=0;i<59;i++)assert(wm_tick(&m,t+3+i,-1));assert(wm_snapshot(&m,&s));
    assert(s.forecast[0].state==1&&s.forecast[0].age==15&&s.forecast[0].remaining>100);
    assert(scalar(&m,"SELECT COUNT(*) FROM maintenance_event")==1);
    assert(scalar(&m,"SELECT COUNT(*) FROM health_sample WHERE part_id=0 AND cycle=1")==96);
    assert(s.total_batches==157);assert(wm_export(&m,argv[2]));wm_close(&m);
    assert(wm_open(&m,argv[1],t+80));assert(wm_snapshot(&m,&s));assert(s.total_batches==157&&s.forecast[0].cycle==2);
    wm_close(&m);puts("PASS: OLS, threshold, DB, raw conversion, fault exclusion, replacement, CSV, persistence");
}
