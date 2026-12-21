@echo off
chcp 65001 >nul
title My Teacher
cd /d "%~dp0"

where py >nul 2>nul
if errorlevel 1 (
    echo Python was not found. Please install Python first.
    pause
    exit /b
)

py -c "import fastapi, uvicorn" >nul 2>nul
if errorlevel 1 (
    echo Installing required packages, please wait...
    py -m pip install -r requirements.txt
)

echo.
echo  My Teacher is running...
echo  Do NOT close this window while you use the system.
echo  To stop it, close this window.
echo.

start "" cmd /c "timeout /t 3 >nul & start http://127.0.0.1:8000"
py -m uvicorn main:app
pause
