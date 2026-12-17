@echo off
setlocal
cd /d "%~dp0"

title FramePro Studio
echo ========================================
echo          FramePro Studio
echo ========================================
echo.

if not exist "node_modules\tsx\dist\cli.mjs" (
  echo Required development tools are missing.
  echo Installing project dependencies...
  call npm ci
  if errorlevel 1 (
    echo.
    echo Dependency installation failed. Check your internet connection and npm output.
    pause
    exit /b 1
  )
)

if not exist "node_modules\tsx\dist\cli.mjs" (
  echo.
  echo tsx is still missing after installation.
  echo Please send the npm installation error shown above.
  pause
  exit /b 1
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
