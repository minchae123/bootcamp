#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
# Can also set LLVM_BIN to another LLVM distribution with lld-link and llvm-dlltool.
if [ -z "${LLVM_BIN:-}" ]; then
  if command -v lld-link >/dev/null && command -v llvm-dlltool >/dev/null; then
    LLVM_BIN="$(dirname "$(command -v lld-link)")"
  else
    LLVM_BIN="$(find /Applications/Unity/Hub/Editor -path '*/NDK/toolchains/llvm/prebuilt/*/bin/lld-link' -print -quit | xargs -I{} dirname '{}')"
  fi
fi
test -x "$LLVM_BIN/lld-link"
test -x "$LLVM_BIN/llvm-dlltool"
BUILD="$(mktemp -d)"
trap 'rm -rf "$BUILD"' EXIT
mkdir -p dist
imp() {
  local dll="$1";shift
  { printf 'LIBRARY %s.dll\nEXPORTS\n' "$dll"; printf '  %s\n' "$@"; } > "$BUILD/$dll.def"
  "$LLVM_BIN/llvm-dlltool" -m i386:x86-64 -d "$BUILD/$dll.def" -l "$BUILD/$dll.lib"
}
imp kernel32 GetModuleHandleW ExitProcess GetSystemTimeAsFileTime GetEnvironmentVariableW CreateDirectoryW WideCharToMultiByte MultiByteToWideChar
imp user32 RegisterClassExW CreateWindowExW DefWindowProcW ShowWindow UpdateWindow GetMessageW TranslateMessage DispatchMessageW PostQuitMessage LoadCursorW SetTimer KillTimer InvalidateRect BeginPaint EndPaint GetClientRect FillRect DrawTextW MessageBoxW GetSystemMetrics
imp gdi32 CreateCompatibleDC CreateCompatibleBitmap DeleteDC SelectObject DeleteObject BitBlt SetBkMode SetTextColor CreateSolidBrush CreatePen MoveToEx LineTo Ellipse RoundRect CreateFontW SetMapMode SetWindowExtEx SetViewportExtEx
imp shell32 ShellExecuteW
imp msvcrt _snwprintf _snprintf wcscpy wcscat memcpy memset _wfopen fclose fprintf
imp winsqlite3 sqlite3_open sqlite3_close sqlite3_exec sqlite3_prepare_v2 sqlite3_step sqlite3_finalize sqlite3_reset sqlite3_bind_int sqlite3_bind_int64 sqlite3_bind_double sqlite3_column_int sqlite3_column_int64 sqlite3_column_double sqlite3_last_insert_rowid sqlite3_errmsg sqlite3_busy_timeout
CC="${CC:-clang}"
"$CC" --target=x86_64-pc-windows-msvc -O2 -ffreestanding -fno-stack-protector -Wall -Wextra -c src/core.c -o "$BUILD/core.obj"
"$CC" --target=x86_64-pc-windows-msvc -O2 -ffreestanding -fno-stack-protector -Wall -Wextra -c src/main_win.c -o "$BUILD/main.obj"
"$CC" --target=x86_64-pc-windows-msvc -c src/runtime_win.s -o "$BUILD/runtime.obj"
"$LLVM_BIN/lld-link" /entry:entry /subsystem:windows /machine:x64 /nodefaultlib /dynamicbase /nxcompat /opt:ref /out:dist/WaferMonitor.exe "$BUILD"/*.obj "$BUILD"/*.lib
file dist/WaferMonitor.exe
