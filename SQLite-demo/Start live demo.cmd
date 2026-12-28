@echo off
setlocal
cd /d "%~dp0"
title Ember - Live SQLite demonstration
node --disable-warning=ExperimentalWarning monitor.cjs
if errorlevel 1 pause
