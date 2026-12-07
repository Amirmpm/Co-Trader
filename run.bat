@echo off
setlocal EnableDelayedExpansion
title CoTrader - Bar Replay Simulator
cd /d "%~dp0"

echo.
echo  ============================================
echo    CoTrader  -  Bar Replay Simulator
echo ============================================
echo.
echo   Starting local server on http://localhost:8619
echo   (Keep this window OPEN while using the app.
echo    Close it to stop the server.)
echo.

REM ---- If the server is already running, just open the browser ----
netstat -ano | findstr ":8619" | findstr "LISTENING" >nul 2>&1
if not errorlevel 1 (
    echo   Server is already running - opening browser...
    start "" "http://localhost:8619"
    timeout /t 2 /nobreak >nul
    exit /b 0
)

REM ---- Find a usable Python launcher: py -3 first, then python ----
set "PYCMD="
where py >nul 2>&1 && set "PYCMD=py -3"
if not defined PYCMD where python >nul 2>&1 && set "PYCMD=python"
if not defined PYCMD (
    echo   ERROR: Python was not found on this computer.
    echo.
    echo   Please install Python from https://www.python.org/downloads/
    echo   and make sure "Add python.exe to PATH" is checked.
    echo.
    pause
    exit /b 1
)

REM ---- Sanity check: the Microsoft Store "python" stub opens the Store and exits - detect it ----
%PYCMD% -c "pass" >nul 2>&1
if errorlevel 1 (
    echo   Python launcher "%PYCMD%" did not run correctly.
    if defined PYCMD if "!PYCMD!"=="python" (
        where py >nul 2>&1 && (
            set "PYCMD=py -3"
            %PYCMD% -c "pass" >nul 2>&1
        )
    )
    if errorlevel 1 (
        echo   ERROR: Python is installed but not usable from PATH.
        echo   Reinstall Python from https://www.python.org/downloads/
        echo   with "Add python.exe to PATH" checked.
        pause
        exit /b 1
    )
)

echo   Using: !PYCMD!
echo.

REM ---- Start the server (it opens the browser itself after ~1 second) ----
%PYCMD% serve.py

echo.
echo   Server stopped.
pause
