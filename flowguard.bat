@echo off
title FlowGard — Universal Debugger
color 0B

echo.
echo  ███████╗██╗      ██████╗ ██╗    ██╗ ██████╗  █████╗ ██████╗ ██████╗
echo  ██╔════╝██║     ██╔═══██╗██║    ██║██╔════╝ ██╔══██╗██╔══██╗██╔══██╗
echo  █████╗  ██║     ██║   ██║██║ █╗ ██║██║  ███╗███████║██████╔╝██║  ██║
echo  ██╔══╝  ██║     ██║   ██║██║███╗██║██║   ██║██╔══██║██╔══██╗██║  ██║
echo  ██║     ███████╗╚██████╔╝╚███╔███╔╝╚██████╔╝██║  ██║██║  ██║██████╔╝
echo  ╚═╝     ╚══════╝ ╚═════╝  ╚══╝╚══╝  ╚═════╝ ╚═╝  ╚═╝╚═╝  ╚═╝╚═════╝
echo.
echo  Universal Debugger App  ^|  http://localhost:3800
echo  ────────────────────────────────────────────────
echo.

:: Check Node.js is installed
where node >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo  [ERROR] Node.js not found. Install from https://nodejs.org
    pause
    exit /b 1
)

:: Kill anything already on port 3800
echo  [1/3] Stopping any existing instance on port 3800...
for /f "tokens=5" %%a in ('netstat -ano 2^>nul ^| findstr ":3800 "') do (
    taskkill /PID %%a /F >nul 2>&1
)
timeout /t 1 /nobreak >nul

:: Install dependencies if node_modules missing
if not exist "node_modules" (
    echo  [2/3] Installing dependencies...
    call npm install
) else (
    echo  [2/3] Dependencies OK
)

:: Open browser after 3 second delay
echo  [3/3] Starting FlowGard hub...
timeout /t 3 /nobreak >nul
start "" "http://localhost:3800"

echo.
echo  ✓ Dashboard: http://localhost:3800
echo  ✓ Inject guide: http://localhost:3800/inject.html
echo  ✓ Press Ctrl+C to stop
echo.

:: Start the server (keeps window open)
node server/index.js

echo.
echo  FlowGard stopped.
pause
