@echo off
setlocal
cd /d "%~dp0"
set "NODE_OPTIONS="
set "NODE_PATH="
if not exist "%ProgramFiles%\nodejs\node.exe" (
  echo Install Node.js 22 or later before opening Preview.
  pause
  exit /b 1
)
"%ProgramFiles%\nodejs\node.exe" "%~dp0launch.mjs"
if errorlevel 1 pause
