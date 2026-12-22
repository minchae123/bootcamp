#include "core.h"

const SensorDef WM_SENSORS[SENSOR_N] = {
    {"TT-101","Bearing temperature","C","RTD",120,25,68,2},
    {"VT-102","Guide vibration","mm/s","Accelerometer",15,0,7,2},
    {"LC-103","Wire tension","N","Load cell",25,8,14,2},
    {"EN-104","Wire velocity","m/s","Encoder",25,10,17,2},
    {"TT-105","Coolant temperature","C","RTD",80,16,32,2},
    {"FT-106","Coolant flow","L/min","Flow meter",40,12,25,2},
    {"DP-107","Filter differential","kPa","DP transmitter",150,0,80,2},
    {"DG-108","RTD reference error","C","Reference check",5,0,1.5,3},
    {"DG-109","Load cell zero error","N","Zero check",5,0,1.2,3},
    {"EN-110","Wire spool remaining","%","Encoder estimate",100,5,100,2},
};
const PartDef WM_PARTS[PART_N] = {
    {"RTD temperature sensor","C",7,1.5,0.08,0.009,110,0.025},
    {"Tension load cell","N",8,1.2,0.06,0.0055,100,0.023},
    {"Coolant filter","kPa",6,80,8,0.65,90,0.48},
    {"Guide roller bearing","mm/s",1,7,0.8,0.035,110,0.09},
    {"Diamond wire spool","%",9,95,0,0.85,82,0.08},
};
static const char *SCHEMA =
"PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;"
"CREATE TABLE IF NOT EXISTS batch(id INTEGER PRIMARY KEY,time_utc INTEGER NOT NULL,operating_hour REAL NOT NULL);"
"CREATE TABLE IF NOT EXISTS sensor_sample(batch_id INTEGER NOT NULL REFERENCES batch(id),sensor_id INTEGER NOT NULL,raw_count INTEGER NOT NULL,value REAL NOT NULL,injected INTEGER NOT NULL,PRIMARY KEY(batch_id,sensor_id));"
"CREATE TABLE IF NOT EXISTS component_state(part_id INTEGER PRIMARY KEY,cycle INTEGER NOT NULL,age REAL NOT NULL);"
"CREATE TABLE IF NOT EXISTS health_sample(batch_id INTEGER NOT NULL REFERENCES batch(id),part_id INTEGER NOT NULL,cycle INTEGER NOT NULL,age REAL NOT NULL,indicator REAL NOT NULL,PRIMARY KEY(batch_id,part_id));"
"CREATE INDEX IF NOT EXISTS health_cycle ON health_sample(part_id,cycle,batch_id);"
"CREATE TABLE IF NOT EXISTS maintenance_event(id INTEGER PRIMARY KEY,part_id INTEGER NOT NULL,cycle INTEGER NOT NULL,time_utc INTEGER NOT NULL,previous_age REAL NOT NULL);";

static int fail(Model *m,const char *context) {
    const char *e=m->db?sqlite3_errmsg(m->db):"no DB";
    snprintf(m->error,sizeof(m->error)-1,"%s: %s",context,e);
    m->error[sizeof(m->error)-1]=0; return 0;
}
static int exec_sql(Model*m,const char*sql) {
    if(sqlite3_exec(m->db,sql,0,0,0)!=SQLITE_OK)return fail(m,"SQL"); return 1;
}
static int prepare(Model*m,sqlite3_stmt**p,const char*sql){
    if(sqlite3_prepare_v2(m->db,sql,-1,p,0)!=SQLITE_OK)return fail(m,"prepare");return 1;
}
static int done(Model*m,sqlite3_stmt*p){
    if(sqlite3_step(p)!=SQLITE_DONE)return fail(m,"write"); return 1;
}
static double noise(Model*m){
    m->rng=m->rng*1664525u+1013904223u;
    return ((double)((m->rng>>8)&0xffffff)/8388607.5)-1.;
}
static double clamp(double x,double lo,double hi){return x<lo?lo:(x>hi?hi:x);}
static double sqrt_positive(double v){if(v<=0)return 0;double x=v>1?v:1;for(int i=0;i<48;i++)x=(x+v/x)*0.5;return x;}
int wm_outside(int i,double value){return value<WM_SENSORS[i].low||value>WM_SENSORS[i].high;}

int wm_tick(Model*m,sqlite3_int64 time,int inject){
    sqlite3_stmt *q=0,*b=0,*s=0,*h=0,*u=0;
    double ages[PART_N],wear[PART_N],values[SENSOR_N],op=0;
    int cycles[PART_N],counts[SENSOR_N]; sqlite3_int64 id;
    if(!exec_sql(m,"BEGIN IMMEDIATE;"))return 0;
    if(!prepare(m,&q,"SELECT COALESCE(MAX(operating_hour),0) FROM batch")||sqlite3_step(q)!=SQLITE_ROW)goto bad;
    op=sqlite3_column_double(q,0)+STEP_HOURS;sqlite3_finalize(q);q=0;
    if(!prepare(m,&q,"SELECT part_id,cycle,age FROM component_state ORDER BY part_id"))goto bad;
    for(int p=0;p<PART_N;p++){
        if(sqlite3_step(q)!=SQLITE_ROW||sqlite3_column_int(q,0)!=p)goto bad;
        cycles[p]=sqlite3_column_int(q,1);ages[p]=sqlite3_column_double(q,2)+STEP_HOURS;
        wear[p]=WM_PARTS[p].base+WM_PARTS[p].slope*ages[p]+noise(m)*WM_PARTS[p].noise;
        if(wear[p]<0)wear[p]=0;
    }
    sqlite3_finalize(q);q=0;
    /* Virtual device adapter: ADC/encoder values, independent reference checks,
       and conditional process correlations. No hardware access or control. */
    values[0]=43.0+0.13*wear[2]+0.70*wear[3]+wear[0]+noise(m)*1.9;
    values[1]=wear[3];
    values[2]=11.1+wear[1]+noise(m)*0.38;
    values[3]=13.4+noise(m)*0.48;
    values[4]=23+0.021*wear[2]+noise(m)*0.6;
    values[5]=21.6-0.072*wear[2]+noise(m)*0.65;
    values[6]=wear[2]; values[7]=wear[0]; values[8]=wear[1]; values[9]=100-wear[4];
    for(int i=0;i<SENSOR_N;i++){
        /* fault injection produces a visible out-of-range raw sample */
        if(i==inject){
            double top=WM_SENSORS[i].high+0.12*WM_SENSORS[i].full_scale;
            values[i]=top>WM_SENSORS[i].full_scale?WM_SENSORS[i].low*0.45:top;
        }
        values[i]=clamp(values[i],0,WM_SENSORS[i].full_scale);
        counts[i]=(int)(values[i]/WM_SENSORS[i].full_scale*65535+0.5);
        values[i]=counts[i]*WM_SENSORS[i].full_scale/65535.;
    }
    if(!prepare(m,&b,"INSERT INTO batch(time_utc,operating_hour) VALUES(?,?)")||
       sqlite3_bind_int64(b,1,time)!=SQLITE_OK||sqlite3_bind_double(b,2,op)!=SQLITE_OK||!done(m,b))goto bad;
    id=sqlite3_last_insert_rowid(m->db);sqlite3_finalize(b);b=0;
    if(!prepare(m,&s,"INSERT INTO sensor_sample VALUES(?,?,?,?,?)")||
       !prepare(m,&h,"INSERT INTO health_sample VALUES(?,?,?,?,?)")||
       !prepare(m,&u,"UPDATE component_state SET age=? WHERE part_id=?"))goto bad;
    for(int i=0;i<SENSOR_N;i++){
        sqlite3_bind_int64(s,1,id);sqlite3_bind_int(s,2,i);sqlite3_bind_int(s,3,counts[i]);
        sqlite3_bind_double(s,4,values[i]);sqlite3_bind_int(s,5,i==inject);
        if(!done(m,s)||sqlite3_reset(s)!=SQLITE_OK)goto bad;
    }
    for(int p=0;p<PART_N;p++){
        int si=WM_PARTS[p].sensor;
        /* Do not train on deliberately injected samples. Age still advances. */
        if(si!=inject){
            double indicator=p==4?100-values[si]:values[si];
            sqlite3_bind_int64(h,1,id);sqlite3_bind_int(h,2,p);sqlite3_bind_int(h,3,cycles[p]);
            sqlite3_bind_double(h,4,ages[p]);sqlite3_bind_double(h,5,indicator);
            if(!done(m,h)||sqlite3_reset(h)!=SQLITE_OK)goto bad;
        }
        sqlite3_bind_double(u,1,ages[p]);sqlite3_bind_int(u,2,p);
        if(!done(m,u)||sqlite3_reset(u)!=SQLITE_OK)goto bad;
    }
    sqlite3_finalize(s);s=0;sqlite3_finalize(h);h=0;sqlite3_finalize(u);u=0;
    if(!exec_sql(m,"COMMIT;"))goto bad;
    m->error[0]=0;return 1;
bad:
    fail(m,"sample transaction");
    if(q)sqlite3_finalize(q);if(b)sqlite3_finalize(b);if(s)sqlite3_finalize(s);if(h)sqlite3_finalize(h);if(u)sqlite3_finalize(u);
    sqlite3_exec(m->db,"ROLLBACK;",0,0,0);return 0;
}
int wm_open(Model*m,const char*path,sqlite3_int64 timestamp){
    sqlite3_stmt *q=0; int rc,count;
    memset(m,0,sizeof(*m));m->rng=(unsigned int)timestamp^0x7fc2235du;
    rc=sqlite3_open(path,&m->db);if(rc!=SQLITE_OK)return fail(m,"open");
    sqlite3_busy_timeout(m->db,1500);
    if(!exec_sql(m,SCHEMA))return 0;
    if(!prepare(m,&q,"SELECT COUNT(*) FROM component_state")||sqlite3_step(q)!=SQLITE_ROW){if(q)sqlite3_finalize(q);return fail(m,"state");}
    count=sqlite3_column_int(q,0);sqlite3_finalize(q);
    if(count==0){
        if(!exec_sql(m,"BEGIN IMMEDIATE;"))return 0;
        if(!prepare(m,&q,"INSERT INTO component_state VALUES(?,1,?)")){sqlite3_exec(m->db,"ROLLBACK;",0,0,0);return 0;}
        for(int i=0;i<PART_N;i++){
            sqlite3_bind_int(q,1,i);sqlite3_bind_double(q,2,WM_PARTS[i].initial_age-24.0);
            if(!done(m,q)||sqlite3_reset(q)!=SQLITE_OK){sqlite3_finalize(q);sqlite3_exec(m->db,"ROLLBACK;",0,0,0);return fail(m,"seed");}
        }
        sqlite3_finalize(q);if(!exec_sql(m,"COMMIT;"))return 0;
        /* 96 one-second synthetic samples = 24 accelerated operational hours. */
        for(int i=0;i<96;i++)if(!wm_tick(m,timestamp-95+i,-1))return 0;
    }else if(count!=PART_N)return fail(m,"invalid component state");
    return 1;
}
void wm_close(Model*m){if(m->db)sqlite3_close(m->db);m->db=0;}
void wm_regress(Forecast*f,double limit){
    double sx=0,sy=0,sxx=0,sxy=0,st=0,sr=0;
    int n=f->history_n; f->count=n; f->remaining=-1; f->due_age=-1;f->state=0;
    if(n<1)return;
    f->indicator=f->indicators[n-1];
    if(n>=2){
        for(int i=0;i<n;i++){sx+=f->ages[i];sy+=f->indicators[i];}
        sx/=n;sy/=n;
        for(int i=0;i<n;i++){double x=f->ages[i]-sx,y=f->indicators[i]-sy;sxx+=x*x;sxy+=x*y;st+=y*y;}
        if(sxx>1e-9){
            f->slope=sxy/sxx;f->intercept=sy-f->slope*sx;
            for(int i=0;i<n;i++){double e=f->indicators[i]-(f->intercept+f->slope*f->ages[i]);sr+=e*e;}
            f->r2=st>1e-9?clamp(1-sr/st,0,1):0;
            if(n>=3&&f->slope!=0){
                double t=f->r2>=0.99999999?999.:sqrt_positive(f->r2*(n-2)/(1-f->r2));
                f->t_stat=f->slope>0?t:-t;
                /* Conservative one-sided 5% critical t for df >= 6. */
                f->rejects_null=n>=8&&f->t_stat>=1.943;
            }
        }
    }
    if(f->indicator>=limit){f->state=2;f->remaining=0;f->due_age=f->age;return;}
    if(n<8)return;
    if(f->slope<=0.00001||f->r2<0.65||!f->rejects_null){f->state=3;return;}
    f->due_age=(limit-f->intercept)/f->slope;
    if(f->due_age<f->age){f->due_age=f->age;}
    f->remaining=f->due_age-f->age;
    f->state=f->remaining<=0?2:1;
}
int wm_snapshot(Model*m,Snapshot*out){
    sqlite3_stmt *q=0;int rc,n=0;
    memset(out,0,sizeof(*out));
    if(!prepare(m,&q,"SELECT id,time_utc,operating_hour,(SELECT COUNT(*) FROM batch) FROM batch ORDER BY id DESC LIMIT 1"))goto bad;
    if(sqlite3_step(q)==SQLITE_ROW){
        out->batch_id=sqlite3_column_int64(q,0);out->timestamp=sqlite3_column_int64(q,1);out->operating_hour=sqlite3_column_double(q,2);out->total_batches=sqlite3_column_int64(q,3);
    }
    sqlite3_finalize(q);q=0;
    if(!prepare(m,&q,"SELECT sensor_id,raw_count,value,injected FROM sensor_sample WHERE batch_id=(SELECT MAX(id) FROM batch) ORDER BY sensor_id"))goto bad;
    while((rc=sqlite3_step(q))==SQLITE_ROW){
        int i=sqlite3_column_int(q,0);if(i<0||i>=SENSOR_N)goto bad;
        out->raw[i]=sqlite3_column_int(q,1);out->value[i]=sqlite3_column_double(q,2);out->fault[i]=sqlite3_column_int(q,3);
    }
    if(rc!=SQLITE_DONE)goto bad;sqlite3_finalize(q);q=0;
    if(!prepare(m,&q,"SELECT time_utc,sensor_id,value FROM (SELECT id,time_utc FROM batch ORDER BY id DESC LIMIT 60) b JOIN sensor_sample s ON s.batch_id=b.id ORDER BY b.id,s.sensor_id"))goto bad;
    while((rc=sqlite3_step(q))==SQLITE_ROW){
        int i=sqlite3_column_int(q,1);if(i<0||i>=SENSOR_N||n>=HISTORY_N)goto bad;
        out->stamps[n]=sqlite3_column_int64(q,0);out->history[i][n]=sqlite3_column_double(q,2);if(i==SENSOR_N-1)n++;
    }
    if(rc!=SQLITE_DONE)goto bad;out->history_n=n;sqlite3_finalize(q);q=0;
    if(!prepare(m,&q,"SELECT part_id,cycle,age FROM component_state ORDER BY part_id"))goto bad;
    while((rc=sqlite3_step(q))==SQLITE_ROW){
        int p=sqlite3_column_int(q,0);if(p<0||p>=PART_N)goto bad;out->forecast[p].cycle=sqlite3_column_int(q,1);out->forecast[p].age=sqlite3_column_double(q,2);
    }
    if(rc!=SQLITE_DONE)goto bad;sqlite3_finalize(q);q=0;
    if(!prepare(m,&q,"SELECT age,indicator FROM (SELECT batch_id,age,indicator FROM health_sample WHERE part_id=? AND cycle=? ORDER BY batch_id DESC LIMIT 60) ORDER BY batch_id"))goto bad;
    for(int p=0;p<PART_N;p++){
        Forecast*f=&out->forecast[p];sqlite3_bind_int(q,1,p);sqlite3_bind_int(q,2,f->cycle);
        while((rc=sqlite3_step(q))==SQLITE_ROW){
            int j=f->history_n++;if(j>=HISTORY_N)goto bad;f->ages[j]=sqlite3_column_double(q,0);f->indicators[j]=sqlite3_column_double(q,1);
        }
        if(rc!=SQLITE_DONE||sqlite3_reset(q)!=SQLITE_OK)goto bad;
        wm_regress(f,WM_PARTS[p].limit);
    }
    sqlite3_finalize(q);m->error[0]=0;return 1;
bad:
    if(q)sqlite3_finalize(q);return fail(m,"read snapshot");
}
int wm_replace(Model*m,int p,sqlite3_int64 now){
    sqlite3_stmt *q=0;if(p<0||p>=PART_N)return 0;
    if(!exec_sql(m,"BEGIN IMMEDIATE;"))return 0;
    if(!prepare(m,&q,"INSERT INTO maintenance_event(part_id,cycle,time_utc,previous_age) SELECT part_id,cycle+1,?,age FROM component_state WHERE part_id=?"))goto bad;
    sqlite3_bind_int64(q,1,now);sqlite3_bind_int(q,2,p);if(!done(m,q))goto bad;sqlite3_finalize(q);q=0;
    if(!prepare(m,&q,"UPDATE component_state SET age=0,cycle=cycle+1 WHERE part_id=?"))goto bad;
    sqlite3_bind_int(q,1,p);if(!done(m,q))goto bad;sqlite3_finalize(q);q=0;
    if(!exec_sql(m,"COMMIT;"))goto bad;return 1;
bad:
    fail(m,"maintenance transaction");if(q)sqlite3_finalize(q);sqlite3_exec(m->db,"ROLLBACK;",0,0,0);return 0;
}
int wm_export(Model*m,const char*path){
    sqlite3_stmt*q=0;int rc;int good=1;
#ifdef _WIN32
    unsigned short wide[1024];
    if(!MultiByteToWideChar(65001,0,path,-1,wide,1024)){snprintf(m->error,sizeof(m->error)-1,"Invalid CSV path");return 0;}
    const unsigned short mode[]={119,98,0};
    WFile*f=_wfopen(wide,mode);
#else
    WFile*f=fopen(path,"wb");
#endif
    if(!f){snprintf(m->error,sizeof(m->error)-1,"Cannot create CSV");return 0;}
    if(fprintf(f,"batch_id,time_utc_epoch,operating_hour,sensor_tag,raw_count,value,unit,injected\n")<0)good=0;
    if(!prepare(m,&q,"SELECT b.id,b.time_utc,b.operating_hour,s.sensor_id,s.raw_count,s.value,s.injected FROM batch b JOIN sensor_sample s ON b.id=s.batch_id ORDER BY b.id,s.sensor_id")){fclose(f);return 0;}
    while((rc=sqlite3_step(q))==SQLITE_ROW){
        int i=sqlite3_column_int(q,3);if(i<0||i>=SENSOR_N){good=0;break;}
        #ifdef _WIN32
        const char *format="%I64d,%I64d,%.2f,%s,%d,%.6f,%s,%d\n";
#else
        const char *format="%lld,%lld,%.2f,%s,%d,%.6f,%s,%d\n";
#endif
        if(fprintf(f,format,(long long)sqlite3_column_int64(q,0),(long long)sqlite3_column_int64(q,1),sqlite3_column_double(q,2),WM_SENSORS[i].tag,sqlite3_column_int(q,4),sqlite3_column_double(q,5),WM_SENSORS[i].unit,sqlite3_column_int(q,6))<0){good=0;break;}
    }
    sqlite3_finalize(q);if(fclose(f)!=0)good=0;
    if(!good||rc!=SQLITE_DONE){snprintf(m->error,sizeof(m->error)-1,"CSV write failed");return 0;}
    return 1;
}
