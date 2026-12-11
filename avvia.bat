@echo off
cd /d "%~dp0"
echo ==========================================
echo  Cosimik Lab - server locale di prova
echo  Indirizzo: http://localhost:8000
echo  Lascia aperta questa finestra mentre usi l'app.
echo  Per fermare il server premi CTRL+C.
echo ==========================================
where py >nul 2>nul
if %errorlevel%==0 (
  start "" http://localhost:8000
  py -m http.server 8000
  goto fine
)
where python >nul 2>nul
if %errorlevel%==0 (
  start "" http://localhost:8000
  python -m http.server 8000
  goto fine
)
echo.
echo Python non trovato.
echo Installalo da https://www.python.org/downloads/
echo e durante l'installazione spunta "Add python.exe to PATH".
:fine
pause
