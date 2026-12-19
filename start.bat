@echo off
rem Double-click to start GPTHero.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\windows\start.ps1" %*
if errorlevel 1 pause
