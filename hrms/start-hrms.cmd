@echo off
rem Starts the HRMS app: the backend and the website each open in their own window, then the browser opens.
rem Double-click this file, or type  .\start-hrms.cmd  in PowerShell inside the hrms folder.
rem To stop the app, close the two windows it opens ("HRMS backend" and "HRMS website").

if not exist "%~dp0backend\node_modules" (
  echo Installing backend packages, first time only...
  pushd "%~dp0backend" && call npm install && popd
)
if not exist "%~dp0frontend\node_modules" (
  echo Installing website packages, first time only...
  pushd "%~dp0frontend" && call npm install && popd
)
if not exist "%~dp0backend\.env" (
  echo.
  echo Missing hrms\backend\.env - copy hrms\backend\.env.example to hrms\backend\.env and fill it in first.
  pause
  exit /b 1
)

start "HRMS backend" cmd /k "cd /d "%~dp0backend" && npm run dev"
start "HRMS website" cmd /k "cd /d "%~dp0frontend" && npm run dev"

echo Starting... the browser opens in a few seconds.
timeout /t 8 /nobreak >nul
start "" http://localhost:5173/
