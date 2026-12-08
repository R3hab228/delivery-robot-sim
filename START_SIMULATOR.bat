@echo off
title DELIVERY ROBOT v1.2 - Standalone 3D Physics Engine
cd /d "%~dp0"

set PORT=8765
set URL=http://127.0.0.1:%PORT%/index.html

echo ============================================================
echo   DELIVERY ROBOT v1.2 - Fullscreen 3D Robotics Simulator
echo   6x6 Rocker-Bogie | 480 Hz Physics | RPLIDAR C1 | MAN 2026
echo ============================================================
echo.

where python >nul 2>nul
if %ERRORLEVEL% EQU 0 (
    echo [OK] Starting local engine server on %URL% ...
    start "" /B python -m http.server %PORT% --bind 127.0.0.1 >nul 2>nul
    timeout /t 1 /nobreak >nul
    call :launch_window "%URL%"
    echo.
    echo Engine is running! Press Ctrl+C or close this window to stop the server.
    pause >nul
) else (
    echo [INFO] Python not found - launching offline directly via index.html ...
    call :launch_window "%~dp0index.html"
)
exit /b

:launch_window
set TARGET=%~1
if exist "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" (
    start "" "%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe" --app=%TARGET% --start-maximized
    exit /b
)
if exist "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" (
    start "" "%ProgramFiles%\Microsoft\Edge\Application\msedge.exe" --app=%TARGET% --start-maximized
    exit /b
)
if exist "%ProgramFiles%\Google\Chrome\Application\chrome.exe" (
    start "" "%ProgramFiles%\Google\Chrome\Application\chrome.exe" --app=%TARGET% --start-maximized
    exit /b
)
start "" "%TARGET%"
exit /b
