@echo off
REM Starts the API (port 8000) and the UI (port 3000) in two windows.
cd /d %~dp0
start "API" cmd /k "cd backend && call .venv\Scripts\activate && python main.py serve"
start "UI" cmd /k "cd frontend && npm run dev"
timeout /t 6 >nul
start http://localhost:3000
