@echo off
setlocal
cd /d "%~dp0.."

echo Starting Vite dev server...
echo Press Ctrl+C to stop.
echo.

where npm >nul 2>&1
if %errorlevel%==0 (
    npm run dev -- --open
    goto :eof
)

echo Node.js/npm was not found. Install Node.js, then run: npm install
pause
