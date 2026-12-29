@echo off
cd /d "%~dp0"
set "PATH=%ProgramFiles%\nodejs;%LocalAppData%\Programs\nodejs;%PATH%"
if not exist "dist\index.html" (
  echo Preparando SUMIKOTO por primera vez...
  call npm.cmd run build
)
start "" "node_modules\electron\dist\electron.exe" .
