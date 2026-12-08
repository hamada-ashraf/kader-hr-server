@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo   Kader - company system (server + HR console)
echo   -------------------------------------------
where node >nul 2>nul
if errorlevel 1 (
  echo   Node.js is not installed.
  echo   Install Node.js 20 or newer from https://nodejs.org then run this file again.
  pause
  exit /b 1
)
if not exist node_modules (
  echo   Installing dependencies, one time only...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo   npm install failed.
    pause
    exit /b 1
  )
)
node scripts\launch.js
echo.
echo   The server stopped. Close this window.
pause
