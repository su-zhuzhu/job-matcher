@echo off
setlocal
rem Launch Edge with a dedicated debug profile + remote debugging port.
rem Extension is loaded unpacked from app\extension\dist (run "npm run build" there first).

set "ROOT=%~dp0"
set "PROFILE=%ROOT%.edge-debug-profile"
set "EXT=%ROOT%app\extension\dist"
set "PORT=9222"

set "BROWSER=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"
if not exist "%BROWSER%" set "BROWSER=%ProgramFiles%\Microsoft\Edge\Application\msedge.exe"
if not exist "%BROWSER%" (
  echo Edge not found. Edit BROWSER path in this script.
  pause
  exit /b 1
)

if not exist "%EXT%\manifest.json" (
  echo [!] %EXT%\manifest.json not found - run "npm run build" in app\extension first.
  pause
  exit /b 1
)

echo Starting Edge debug browser on port %PORT% ...
echo Profile: %PROFILE%
start "" "%BROWSER%" ^
  --remote-debugging-port=%PORT% ^
  --remote-allow-origins=* ^
  --user-data-dir="%PROFILE%" ^
  --load-extension="%EXT%" ^
  --no-first-run ^
  --no-default-browser-check

echo.
echo Debug endpoint: http://127.0.0.1:%PORT%/json/version
endlocal
