@echo off
setlocal
cd /d "%~dp0"

title FramePro Studio - Update
echo ========================================
echo       FramePro Studio - Update
echo ========================================
echo.

where git >nul 2>nul
if errorlevel 1 (
  echo Git was not found. Install Git for Windows first.
  pause
  exit /b 1
)

git rev-parse --is-inside-work-tree >nul 2>nul
if errorlevel 1 (
  echo This folder is not a Git repository.
  pause
  exit /b 1
)

:UPDATE_AGAIN
 echo [1/3] Checking GitHub updates...
git fetch origin
if errorlevel 1 (
  echo Could not contact GitHub.
  pause
  exit /b 1
)

for /f "delims=" %%B in ('git branch --show-current') do set BRANCH=%%B
if not defined BRANCH set BRANCH=main

for /f "delims=" %%H in ('git rev-parse HEAD') do set PREV_HEAD=%%H

git pull --ff-only origin "%BRANCH%"
if errorlevel 1 (
  echo.
  echo Update stopped. Local changes may need to be committed or stashed.
  pause
  exit /b 1
)

set NEED_INSTALL=0
if not exist "node_modules" set NEED_INSTALL=1

git diff "%PREV_HEAD%" HEAD --quiet -- package.json package-lock.json
if errorlevel 1 set NEED_INSTALL=1

if "%NEED_INSTALL%"=="1" (
  echo.
  echo [2/3] Dependency files changed or node_modules is missing.
  echo Installing dependencies once...
  call npm ci
  if errorlevel 1 (
    echo Dependency installation failed.
    pause
    exit /b 1
  )
) else (
  echo.
  echo [2/3] Dependencies unchanged. Skipping installation.
)

echo.
echo [3/3] Update complete.
echo.
echo Press ENTER to check for updates again.
echo Close this window to exit.
pause >nul
cls
goto :UPDATE_AGAIN
