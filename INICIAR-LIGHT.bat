@echo off
cd /d "%~dp0"
if not exist ".venv\Scripts\pythonw.exe" (
  echo Ejecuta INSTALAR-LIGHT.bat primero.
  pause
  exit /b 1
)
start "" ".venv\Scripts\pythonw.exe" desktop.py
