@echo off
REM One-time setup on Windows. Run from the exam-app folder.
cd /d %~dp0
if not exist .env copy .env.example .env
cd backend
python -m venv .venv
call .venv\Scripts\activate
python -m pip install --upgrade pip
pip install -r requirements.txt
cd ..\frontend
if not exist .env.local copy .env.local.example .env.local
call npm install
echo.
echo Setup done. Put your GEMINI_API_KEY in .env, then run start.bat
pause
