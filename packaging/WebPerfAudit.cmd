@echo off
setlocal
cd /d "%~dp0"
set /p TARGET=Enter URL to audit (press Enter for a local demo): 
if "%TARGET%"=="" set TARGET=http://127.0.0.1:4173
"%~dp0node.exe" "%~dp0app\bin\cli.js" audit "%TARGET%" --budget perf-budget.json --throttle slow4g --cpu 4 --html "%~dp0report.html" --no-fail
if exist "%~dp0report.html" start "" "%~dp0report.html"
pause
