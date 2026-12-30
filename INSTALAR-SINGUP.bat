@echo off
cd /d "%~dp0"
python -m venv .venv
if errorlevel 1 goto :failed
.venv\Scripts\python.exe -m pip install -r requirements.txt
if errorlevel 1 goto :failed
cd apps\frontend
call npm ci
if errorlevel 1 goto :failed
call npm run build
if errorlevel 1 goto :failed
echo Listo. Abri INICIAR-SINGUP.bat
pause
exit /b 0
:failed
echo No se completo la instalacion. Revisa el error anterior.
pause
exit /b 1
