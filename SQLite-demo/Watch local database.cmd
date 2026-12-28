@echo off
setlocal
cd /d "%~dp0"
title Ember - Read-only SQLite observer
node --disable-warning=ExperimentalWarning monitor.cjs --watch
if errorlevel 1 pause
