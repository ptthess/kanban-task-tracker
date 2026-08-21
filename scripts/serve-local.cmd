@echo off
setlocal
cd /d "%~dp0.."

echo Serving %CD%
echo Open http://localhost:8080
echo Press Ctrl+C to stop.
echo.

start "" "http://localhost:8080"

where py >nul 2>&1
if %errorlevel%==0 (
    py -3 -m http.server 8080
) else (
    python -m http.server 8080
)
