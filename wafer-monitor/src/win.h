#ifndef WM_WIN_H
#define WM_WIN_H
#include <stddef.h>
#define WIN __declspec(dllimport)
typedef void *HANDLE,*HWND,*HDC,*HINSTANCE,*HGDIOBJ,*HBRUSH,*HPEN,*HFONT,*HBITMAP,*HCURSOR,*HICON,*HMENU;
typedef unsigned long DWORD,COLORREF;
typedef unsigned int UINT;
typedef long LONG,BOOL;
typedef unsigned long long WPARAM,UINT_PTR;
typedef long long LPARAM,LRESULT;
typedef struct { LONG x,y; } POINT;
typedef struct { LONG left,top,right,bottom; } RECT;
typedef struct { DWORD dwLowDateTime,dwHighDateTime; } FILETIME;
typedef struct { HWND hwnd;UINT message; WPARAM wParam; LPARAM lParam; DWORD time; POINT pt; DWORD lPrivate; } MSG;
typedef struct { HDC hdc; BOOL fErase; RECT rcPaint; BOOL fRestore,fIncUpdate; unsigned char rgbReserved[32]; } PAINTSTRUCT;
typedef LRESULT (*WNDPROC)(HWND,UINT,WPARAM,LPARAM);
typedef struct { UINT cbSize,style; WNDPROC lpfnWndProc; int cbClsExtra,cbWndExtra; HINSTANCE hInstance; HICON hIcon; HCURSOR hCursor; HBRUSH hbrBackground; const wchar_t *lpszMenuName,*lpszClassName; HICON hIconSm; } WNDCLASSEXW;
typedef struct { POINT ptReserved,ptMaxSize,ptMaxPosition,ptMinTrackSize,ptMaxTrackSize; } MINMAXINFO;
WIN HINSTANCE GetModuleHandleW(const wchar_t *);
WIN void ExitProcess(UINT);
WIN void GetSystemTimeAsFileTime(FILETIME*);
WIN DWORD GetEnvironmentVariableW(const wchar_t*,wchar_t*,DWORD);
WIN BOOL CreateDirectoryW(const wchar_t*,void*);
WIN int WideCharToMultiByte(UINT,DWORD,const wchar_t*,int,char*,int,const char*,BOOL*);
WIN int MultiByteToWideChar(UINT,DWORD,const char*,int,wchar_t*,int);
WIN unsigned short RegisterClassExW(const WNDCLASSEXW*);
WIN HWND CreateWindowExW(DWORD,const wchar_t*,const wchar_t*,DWORD,int,int,int,int,HWND,HMENU,HINSTANCE,void*);
WIN LRESULT DefWindowProcW(HWND,UINT,WPARAM,LPARAM);
WIN BOOL ShowWindow(HWND,int);
WIN BOOL UpdateWindow(HWND);
WIN BOOL GetMessageW(MSG*,HWND,UINT,UINT);
WIN BOOL TranslateMessage(const MSG*);
WIN LRESULT DispatchMessageW(const MSG*);
WIN void PostQuitMessage(int);
WIN HCURSOR LoadCursorW(HINSTANCE,const wchar_t*);
WIN UINT_PTR SetTimer(HWND,UINT_PTR,UINT,void*);
WIN BOOL KillTimer(HWND,UINT_PTR);
WIN BOOL InvalidateRect(HWND,const RECT*,BOOL);
WIN HDC BeginPaint(HWND,PAINTSTRUCT*);
WIN BOOL EndPaint(HWND,const PAINTSTRUCT*);
WIN BOOL GetClientRect(HWND,RECT*);
WIN int FillRect(HDC,const RECT*,HBRUSH);
WIN int DrawTextW(HDC,const wchar_t*,int,RECT*,UINT);
WIN int MessageBoxW(HWND,const wchar_t*,const wchar_t*,UINT);
WIN int GetSystemMetrics(int);
WIN HDC CreateCompatibleDC(HDC);
WIN HBITMAP CreateCompatibleBitmap(HDC,int,int);
WIN BOOL DeleteDC(HDC);
WIN HGDIOBJ SelectObject(HDC,HGDIOBJ);
WIN BOOL DeleteObject(HGDIOBJ);
WIN BOOL BitBlt(HDC,int,int,int,int,HDC,int,int,DWORD);
WIN int SetBkMode(HDC,int);
WIN COLORREF SetTextColor(HDC,COLORREF);
WIN HBRUSH CreateSolidBrush(COLORREF);
WIN HPEN CreatePen(int,int,COLORREF);
WIN BOOL MoveToEx(HDC,int,int,POINT*);
WIN BOOL LineTo(HDC,int,int);
WIN BOOL Ellipse(HDC,int,int,int,int);
WIN BOOL RoundRect(HDC,int,int,int,int,int,int);
WIN HFONT CreateFontW(int,int,int,int,int,DWORD,DWORD,DWORD,DWORD,DWORD,DWORD,DWORD,DWORD,const wchar_t*);
WIN int SetMapMode(HDC,int);
WIN BOOL SetWindowExtEx(HDC,int,int,void*);
WIN BOOL SetViewportExtEx(HDC,int,int,void*);
WIN HINSTANCE ShellExecuteW(HWND,const wchar_t*,const wchar_t*,const wchar_t*,const wchar_t*,int);
WIN int _snwprintf(wchar_t*,unsigned long long,const wchar_t*,...);
WIN wchar_t *wcscpy(wchar_t*,const wchar_t*);
WIN wchar_t *wcscat(wchar_t*,const wchar_t*);
WIN unsigned long long wcslen(const wchar_t*);
#define RGB(r,g,b) ((COLORREF)((r)|((g)<<8)|((b)<<16)))
#define WM_DESTROY 2
#define WM_SIZE 5
#define WM_PAINT 15
#define WM_CLOSE 16
#define WM_ERASEBKGND 20
#define WM_GETMINMAXINFO 36
#define WM_TIMER 0x113
#define WM_LBUTTONDOWN 0x201
#define WS_OVERLAPPEDWINDOW 0x00cf0000L
#define WS_VISIBLE 0x10000000L
#define CW_USEDEFAULT ((int)0x80000000)
#define MB_OK 0
#define MB_ICONERROR 0x10
#define MB_ICONINFORMATION 0x40
#define MB_YESNO 4
#define MB_ICONQUESTION 0x20
#define IDYES 6
#define DT_LEFT 0
#define DT_CENTER 1
#define DT_RIGHT 2
#define DT_VCENTER 4
#define DT_SINGLELINE 32
#define DT_NOPREFIX 0x800
#define DT_END_ELLIPSIS 0x8000
#define SRCCOPY 0x00cc0020
#endif
