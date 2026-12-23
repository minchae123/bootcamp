#!/usr/bin/env python3
"""Render the native Win32 paint routine offscreen on macOS.
The C UI layout, SQLite simulation, and regression calculations are reused;
Pillow substitutes for GDI rasterization and the Mac Korean font substitutes
for Malgun Gothic. This is a layout preview, not a Windows runtime capture.
"""
from pathlib import Path
import subprocess, tempfile
from PIL import Image, ImageDraw, ImageFont
import sys

ROOT = Path(__file__).resolve().parent
SOURCE = (ROOT / 'src/main_win.c').read_text(encoding='utf-8')
# Preserve all actual native layout / visualization routines above refresh().
SOURCE = SOURCE[:SOURCE.index('static void refresh(')]
SOURCE = SOURCE.replace('#include "win.h"', '''
#include <stdio.h>
#include <time.h>
#include <locale.h>
#include <wchar.h>
typedef unsigned long COLORREF;
typedef unsigned int UINT;
#define RGB(r,g,b) ((COLORREF)((r)|((g)<<8)|((b)<<16)))
#define DT_CENTER 1
#define DT_RIGHT 2
#define _snwprintf swprintf
''')
SOURCE=SOURCE.replace('%I64d','%lld')
SOURCE=SOURCE.replace('static HFONT fonts[FONT_COUNT];\nstatic HDC dc;\nstatic HWND main_window;','')
start=SOURCE.index('static sqlite3_int64 unix_now(')
end=SOURCE.index('static void clock_label(',start)
SOURCE=SOURCE[:start]+'''
static void widen(const char*s,wchar_t*out,int sz){
    int i=0;for(;i<sz-1&&s[i];i++)out[i]=(unsigned char)s[i];out[i]=0;
}
'''+SOURCE[end:]
start=SOURCE.index('static void rectfill(')
end=SOURCE.index('static void button(',start)
# Emit the GDI calls as vector drawing commands instead of changing the layout.
SOURCE=SOURCE[:start]+r'''
static void rectfill(int x,int y,int w,int h,COLORREF c){printf("rect\t%d\t%d\t%d\t%d\t%lu\n",x,y,w,h,c);}
static void line(int x,int y,int xx,int yy,COLORREF c,int width,int dash){printf("line\t%d\t%d\t%d\t%d\t%lu\t%d\t%d\n",x,y,xx,yy,c,width,dash);}
static void rounded(int x,int y,int w,int h,int radius,COLORREF color,COLORREF border){printf("round\t%d\t%d\t%d\t%d\t%d\t%lu\t%lu\n",x,y,w,h,radius,color,border);}
static void dot(int x,int y,int r,COLORREF color){printf("dot\t%d\t%d\t%d\t%lu\n",x,y,r,color);}
static void txt(int x,int y,int w,int h,const wchar_t*s,int font,COLORREF color,UINT align){printf("text\t%d\t%d\t%d\t%d\t%d\t%lu\t%u\t%ls\n",x,y,w,h,font,color,align,s);}
'''+SOURCE[end:]
SOURCE+=r'''
int main(int argc,char**argv){
    if(argc!=2)return 1;
    setlocale(LC_ALL,"en_US.UTF-8");
    if(!wm_open(&model,argv[1],(sqlite3_int64)time(0))||!wm_snapshot(&model,&snap)){
        fprintf(stderr,"%s\n",model.error);return 1;
    }
    selected_part=2;
    paint_all();
    wm_close(&model);
    return 0;
}
'''
with tempfile.TemporaryDirectory() as tmp:
    p=Path(tmp);(p/'render.c').write_text(SOURCE,encoding='utf-8')
    subprocess.run(['clang','-O2','-I',str(ROOT/'src'),str(p/'render.c'),str(ROOT/'src/core.c'),'-lsqlite3','-o',str(p/'render')],check=True)
    commands=subprocess.check_output([str(p/'render'),str(p/'preview.sqlite3')],text=True).splitlines()

SCALE=2
W,H=1440,900
im=Image.new('RGB',(W*SCALE,H*SCALE))
draw=ImageDraw.Draw(im)
fontpath='/System/Library/Fonts/AppleSDGothicNeo.ttc'
fonts=[ImageFont.truetype(fontpath,size*SCALE,index=weight) for size,weight in [(14,0),(16,4),(20,6),(27,6),(16,4),(35,6)]]
def color(c):return (c&255,(c>>8)&255,(c>>16)&255)
def scale(*coords):return tuple(round(c*SCALE) for c in coords)
def box(x,y,w,h):return scale(x,y,x+w-1/SCALE,y+h-1/SCALE)
def ellipsize(s,font,width):
    if draw.textlength(s,font=font)<=width:return s
    while s and draw.textlength(s+'…',font=font)>width:s=s[:-1]
    return s+'…'
for cmd in commands:
    parts=cmd.split('\t');kind=parts[0]
    if kind=='text':
        x,y,w,h,f,c,align=map(int,parts[1:8]);s=parts[8] if len(parts)>8 else ''
        font=fonts[f];s=ellipsize(s,font,w*SCALE)
        tw=draw.textlength(s,font=font)
        xx=x*SCALE+(w*SCALE-tw)/2 if align==1 else (x+w)*SCALE-tw if align==2 else x*SCALE
        bbox=draw.textbbox((0,0),s,font=font);yy=(y+h/2)*SCALE-(bbox[1]+bbox[3])/2
        draw.text((xx,yy),s,font=font,fill=color(c))
        continue
    values=list(map(int,parts[1:]))
    if kind=='rect':
        x,y,w,h,c=values;draw.rectangle(box(x,y,w,h),fill=color(c))
    elif kind=='round':
        x,y,w,h,r,c,b=values;draw.rounded_rectangle(box(x,y,w,h),radius=r*SCALE/2,fill=color(c),outline=color(b),width=SCALE)
    elif kind=='dot':
        x,y,r,c=values;draw.ellipse(scale(x-r,y-r,x+r,y+r),fill=color(c))
    elif kind=='line':
        x,y,xx,yy,c,w,dash=values
        if not dash:draw.line(scale(x,y,xx,yy),fill=color(c),width=w*SCALE)
        else:
            from math import hypot
            dist=hypot(xx-x,yy-y)
            if dist:
                for off in range(0,int(dist),9):
                    end=min(off+5,dist)
                    draw.line(scale(x+(xx-x)*off/dist,y+(yy-y)*off/dist,x+(xx-x)*end/dist,y+(yy-y)*end/dist),fill=color(c),width=w*SCALE)
# Small, native-style title bar outside the app client area, to identify the window.
bar=30*SCALE
final=Image.new('RGB',(W*SCALE,H*SCALE+bar),'#172333')
final.paste(im,(0,bar));d=ImageDraw.Draw(final)
f=ImageFont.truetype(fontpath,13*SCALE,index=0)
d.text(scale(12,7),'Wafer Monitor  |  WS-01 Simulation',font=f,fill='#e7f0f8')
d.line(scale(0,29,W,29),fill='#2e4053',width=SCALE)
d.line(scale(W-112,16,W-102,16),fill='#e7f0f8',width=SCALE)
d.rectangle(scale(W-72,10,W-62,19),outline='#e7f0f8',width=SCALE)
d.line(scale(W-31,10,W-21,20),fill='#e7f0f8',width=SCALE)
d.line(scale(W-21,10,W-31,20),fill='#e7f0f8',width=SCALE)
output=Path(sys.argv[1]) if len(sys.argv)>1 else ROOT/'dist/WaferMonitor-preview.png'
final=final.resize((W,H+30),Image.Resampling.LANCZOS)
final.save(output,optimize=True)
print(output)
