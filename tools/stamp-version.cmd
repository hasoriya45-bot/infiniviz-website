@echo off
rem Runs tools\stamp-version.ps1 without changing the system's PowerShell execution policy.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0stamp-version.ps1" %*
exit /b %ERRORLEVEL%
