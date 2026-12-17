@echo off
setlocal
rem Start the job-matcher server (cd into app\server and run "npm start").

set "ROOT=%~dp0"
set "SERVER=%ROOT%app\server"

if not exist "%SERVER%\package.json" (
  echo [!] "%SERVER%\package.json" not found.
  pause
  exit /b 1
)

cd /d "%SERVER%"
echo Starting server in %SERVER% ...
call npm start
set "CODE=%errorlevel%"

if not "%CODE%"=="0" (
  echo.
  echo Server exited with error code %CODE%.
  pause
  exit /b %CODE%
)

endlocal
