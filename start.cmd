@echo off
title RessNote - local server
cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel%==0 (
  echo Starting RessNote at http://localhost:8080 ...
  start "" /min cmd /c "node server.js"
  timeout /t 2 /nobreak >nul
  start "" http://localhost:8080
  echo Server is running. Keep this window open, or press a key to stop it.
  pause >nul
  taskkill /f /im node.exe >nul 2>nul
  goto :eof
)
echo Could not find Node.js on this computer.
echo Install it from https://nodejs.org then run this file again.
pause
