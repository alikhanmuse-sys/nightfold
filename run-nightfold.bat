@echo off
setlocal
cd /d "%~dp0"

where py >nul 2>nul
if %errorlevel%==0 goto use_py

where python >nul 2>nul
if %errorlevel%==0 goto use_python

echo Python was not found.
echo Install Python 3, then run this file again.
echo You can also use: python -m http.server 8000
pause
exit /b 1

:use_py
start "NIGHTFOLD" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:8000"
py -m http.server 8000
exit /b

:use_python
start "NIGHTFOLD" cmd /c "timeout /t 2 /nobreak >nul & start http://localhost:8000"
python -m http.server 8000
exit /b
