@echo off
setlocal
cd /d "%~dp0"
set "CLUB_NODE=node"
where node >nul 2>nul
if errorlevel 1 set "CLUB_NODE=%USERPROFILE%\.cache\codex-runtimes\codex-primary-runtime\dependencies\node\bin\node.exe"
"%CLUB_NODE%" demo\open.mjs
if errorlevel 1 pause
