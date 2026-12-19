@echo off
rem Double-click to stop GPTHero.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows\stop.ps1" %*
pause
