@echo off
REM Stage 1 AI tuner for Indian Rummy. Runs at below-normal priority so the PC stays responsive.
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js is not installed. Install the LTS version from https://nodejs.org and run this again.
  pause
  exit /b 1
)
node --version
start "" /b /belownormal /wait node training\tune.mjs %*
pause
