@echo off
chcp 65001 >nul
echo ====================================================
echo   APK Runner PC - Build Windows Installer (.exe)
echo ====================================================
echo.

where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [LOI] Chua cai dat Node.js. Hay tai Node.js LTS tai https://nodejs.org
  pause
  exit /b 1
)

echo [1/3] Dang cai dat thu vien (npm install)...
call npm install
if %errorlevel% neq 0 (
  echo [LOI] npm install that bai!
  pause
  exit /b 1
)

echo [2/3] Dang bien dich ma nguon (npm run build)...
call npm run build
if %errorlevel% neq 0 (
  echo [LOI] Build that bai!
  pause
  exit /b 1
)

echo [3/3] Dang dong goi file cai dat .exe (NSIS + Portable)...
call npm run package:win
if %errorlevel% neq 0 (
  echo [LOI] Dong goi electron-builder that bai!
  pause
  exit /b 1
)

echo.
echo ====================================================
echo   HOAN TAT! File .exe nam trong thu muc: release\
echo ====================================================
explorer release
pause
