@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo   LunaGram launcher
echo ============================================
echo.

where node >nul 2>&1
if errorlevel 1 (
  echo ERROR: Node.js is not installed.
  echo Download it from https://nodejs.org and install.
  echo ERROR: Node.js is not installed > startup-error.txt
  echo.
  pause
  exit /b 1
)

echo Starting server, browser will open in 3 seconds...
start "" /min cmd /c "ping -n 4 127.0.0.1 >nul && start "" http://localhost:3000"

node start.js > server-log.txt 2>&1

echo.
echo Server stopped. Log saved to server-log.txt
echo.
pause
