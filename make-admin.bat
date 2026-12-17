@echo off
title Eagles Bot - Create Admin
color 0B
where node >nul 2>nul
if %errorlevel% neq 0 (
    color 0C
    echo [ERROR] Node.js is not installed on this computer.
    pause
    exit /b
)
node --no-warnings make-admin.js
echo.
pause
