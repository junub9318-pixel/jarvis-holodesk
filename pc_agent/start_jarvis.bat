@echo off
setlocal
cd /d "%~dp0"
title J.A.R.V.I.S. HOLODESK - Local Bridge

set "PY=python"
where py >nul 2>nul
if not errorlevel 1 set "PY=py -3"

%PY% --version >nul 2>nul
if errorlevel 1 (
  echo.
  echo  [J.A.R.V.I.S.] Python 3 was not found.
  echo  Install it from https://www.python.org/downloads/ ^(check "Add python.exe to PATH"^),
  echo  then double-click start_jarvis.bat again.
  echo.
  pause
  exit /b 1
)

%PY% -c "import psutil" >nul 2>nul
if errorlevel 1 (
  echo.
  echo  [J.A.R.V.I.S.] Installing required package: psutil ...
  %PY% -m pip install --user psutil
  if errorlevel 1 (
    echo.
    echo  Could not install psutil. Try running this command manually:
    echo      %PY% -m pip install psutil
    echo.
    pause
    exit /b 1
  )
)

echo [J.A.R.V.I.S.] Starting local bridge on http://127.0.0.1:8765 ...
%PY% "%~dp0jarvis_pc.py" %*
if errorlevel 1 pause
endlocal
