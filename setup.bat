@echo off
rem Double-click to setup GPTHero.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows\setup.ps1" %*
pause
