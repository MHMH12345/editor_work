@echo off
setlocal
cd /d "%~dp0"

title FramePro Studio
echo ========================================
echo          FramePro Studio
echo ========================================
echo.

if not exist "node_modules" (
  echo Dependencies are missing. Installing once...
  call npm ci
  if errorlevel 1 (
    echo.
    echo Dependency installation failed.
    pause
    exit /b 1
  )
)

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
