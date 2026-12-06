@echo off
setlocal
title PinForge
where python >nul 2>nul
if %ERRORLEVEL%==0 (
    python "%~dp0server.py" %*
) else (
    where py >nul 2>nul
    if errorlevel 1 (
        echo Python 3 was not found. Install it from https://www.python.org/ and try again.
        pause
        exit /b 1
    )
    py -3 "%~dp0server.py" %*
)
if errorlevel 1 (
    echo.
    echo The server exited with an error.
    pause
)
