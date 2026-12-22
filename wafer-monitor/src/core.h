#ifndef WAFER_CORE_H
#define WAFER_CORE_H
#ifdef _WIN32
#define DLL __declspec(dllimport)
typedef struct sqlite3 sqlite3;
typedef struct sqlite3_stmt sqlite3_stmt;
typedef long long sqlite3_int64;
DLL int sqlite3_open(const char*,sqlite3**);
DLL int sqlite3_close(sqlite3*);
DLL int sqlite3_exec(sqlite3*,const char*,int(*)(void*,int,char**,char**),void*,char**);
DLL int sqlite3_prepare_v2(sqlite3*,const char*,int,sqlite3_stmt**,const char**);
DLL int sqlite3_step(sqlite3_stmt*);
DLL int sqlite3_finalize(sqlite3_stmt*);
DLL int sqlite3_reset(sqlite3_stmt*);
DLL int sqlite3_bind_int(sqlite3_stmt*,int,int);
DLL int sqlite3_bind_int64(sqlite3_stmt*,int,sqlite3_int64);
DLL int sqlite3_bind_double(sqlite3_stmt*,int,double);
DLL int sqlite3_column_int(sqlite3_stmt*,int);
DLL sqlite3_int64 sqlite3_column_int64(sqlite3_stmt*,int);
DLL double sqlite3_column_double(sqlite3_stmt*,int);
DLL sqlite3_int64 sqlite3_last_insert_rowid(sqlite3*);
DLL const char *sqlite3_errmsg(sqlite3*);
DLL int sqlite3_busy_timeout(sqlite3*,int);
DLL void *memset(void*,int,unsigned long long);
DLL void *memcpy(void*,const void*,unsigned long long);
DLL unsigned long long strlen(const char*);
DLL int strcmp(const char*,const char*);
DLL int _snprintf(char*,unsigned long long,const char*,...);
#define snprintf _snprintf
typedef struct WFile WFile;
DLL WFile *fopen(const char*,const char*);
DLL WFile *_wfopen(const unsigned short*,const unsigned short*);
DLL int MultiByteToWideChar(unsigned int,unsigned long,const char*,int,unsigned short*,int);
DLL int fprintf(WFile*,const char*,...);
DLL int fclose(WFile*);
#define SQLITE_OK 0
#define SQLITE_ROW 100
#define SQLITE_DONE 101
#else
#include <sqlite3.h>
#include <stdio.h>
#include <string.h>
typedef FILE WFile;
#endif

#define SENSOR_N 10
#define PART_N 5
#define HISTORY_N 60
#define STEP_HOURS 0.25
typedef struct {
    const char *tag, *name, *unit, *source;
    double full_scale, low, high;
    int precision;
} SensorDef;
typedef struct {
    const char *name,*unit;
    int sensor;
    double limit, base, slope, initial_age, noise;
} PartDef;
extern const SensorDef WM_SENSORS[SENSOR_N];
extern const PartDef WM_PARTS[PART_N];
typedef struct {
    double age,indicator,slope,intercept,r2,t_stat,remaining,due_age;
    int count, state, rejects_null; /* 0 insufficient, 1 predicting, 2 due, 3 unreliable */
    int cycle;
    double ages[HISTORY_N], indicators[HISTORY_N];
    int history_n;
} Forecast;
typedef struct {
    sqlite3_int64 batch_id,timestamp,total_batches;
    double operating_hour;
    int raw[SENSOR_N],fault[SENSOR_N],history_n;
    double value[SENSOR_N],history[SENSOR_N][HISTORY_N];
    sqlite3_int64 stamps[HISTORY_N];
    Forecast forecast[PART_N];
} Snapshot;
typedef struct { sqlite3 *db; unsigned int rng; char error[256]; } Model;
int wm_open(Model*,const char*,sqlite3_int64);
void wm_close(Model*);
int wm_tick(Model*,sqlite3_int64,int);
int wm_snapshot(Model*,Snapshot*);
int wm_replace(Model*,int,sqlite3_int64);
int wm_export(Model*,const char*);
int wm_outside(int,double);
void wm_regress(Forecast*,double);
#endif
