@echo off
setlocal
cd /d "%~dp0"

title FramePro Studio
echo ========================================
echo          FramePro Studio
echo ========================================
echo.

rem Verify the Windows command shim used by npm scripts actually exists.
if not exist "node_modules\.bin\tsx.cmd" (
  echo The tsx command is missing. Restoring project dependencies...
  call npm install --include=dev
  if errorlevel 1 (
    echo.
    echo Dependency installation failed. Please send the complete npm error.
    pause
    exit /b 1
  )
)

if not exist "node_modules\.bin\tsx.cmd" (
  echo.
  echo tsx.cmd is still missing.
  echo Check whether npm installed development dependencies.
  echo Run: npm config get omit
  pause
  exit /b 1
)

if exist "scripts\github-sync.mjs" (
  where git >nul 2>nul
  if not errorlevel 1 (
    echo Starting GitHub live sync...
    start "" /b cmd /c "node scripts\github-sync.mjs >> .github-sync.log 2>&1"
  ) else (
    echo Git is not installed. GitHub live sync is disabled.
  )
) else (
  echo GitHub sync script is missing. Live sync is disabled.
)

echo.
echo Starting FramePro Studio...
echo Keep this window open while using the app.
echo.
call npm run dev

if errorlevel 1 (
  echo.
  echo The server stopped because of an error.
  pause
)
endlocal
