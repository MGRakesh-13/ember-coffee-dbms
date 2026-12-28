@echo off
setlocal
cd /d "%~dp0"
node -e "process.exit(Number(process.versions.node.split('.')[0])>=24?0:1)" 2>nul
if errorlevel 1 (
 echo Install Node.js 24 or later and try again.
 pause
 exit /b 1
)
if not exist "node_modules\express\package.json" (
 call npm ci --ignore-scripts --no-fund --no-audit
 if errorlevel 1 (
  echo First setup needs an internet connection. Check npm and retry.
  pause
  exit /b 1
 )
)
set PORT=3080
echo Open http://127.0.0.1:3080 in your browser. Keep this window open.
echo If the port is already in use, check whether Ember is already running.
node server.js
pause
