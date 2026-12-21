@echo off
setlocal EnableExtensions
rem ------------------------------------------------------------------
rem Presensi display launcher (Windows 11 mini PC).
rem 1. Waits until the server answers (network may be slow after boot).
rem 2. Opens Chrome full screen (kiosk) on the display page, using the
rem    display key in display-key.txt (next to this file) so no login is needed.
rem 3. If Chrome closes or crashes, opens it again after 10 seconds.
rem Started at logon by the "Presensi Display" scheduled task.
rem ------------------------------------------------------------------
title Presensi display
set "URL=https://presensi.alfalahassalam.my.id/display"
set "CHECK_URL=https://presensi.alfalahassalam.my.id/login"
set "PROFILE=%LOCALAPPDATA%\PresensiKiosk"

set "DISPLAY_KEY="
if exist "%~dp0display-key.txt" set /p DISPLAY_KEY=<"%~dp0display-key.txt"
if defined DISPLAY_KEY set "OPEN_URL=%URL%?key=%DISPLAY_KEY%"
if not defined DISPLAY_KEY set "OPEN_URL=%URL%"
if not defined DISPLAY_KEY echo No display-key.txt found: the display will ask for an admin login.

:find_chrome
set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%ProgramFiles(x86)%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" set "CHROME=%LOCALAPPDATA%\Google\Chrome\Application\chrome.exe"
if not exist "%CHROME%" (
  echo Google Chrome not found. Retrying in 60 seconds...
  ping -n 61 127.0.0.1 >nul
  goto find_chrome
)

:wait_server
echo Waiting for %CHECK_URL% ...
"%SystemRoot%\System32\curl.exe" -s -f -o NUL --max-time 10 "%CHECK_URL%"
if errorlevel 1 (
  ping -n 6 127.0.0.1 >nul
  goto wait_server
)

echo Starting Chrome kiosk: %URL%
start "" /wait "%CHROME%" --kiosk "%OPEN_URL%" --user-data-dir="%PROFILE%" --no-first-run --no-default-browser-check --disable-session-crashed-bubble --hide-crash-restore-bubble --noerrdialogs --disable-extensions --disable-component-extensions-with-background-pages --disable-features=Translate,MediaRouter --disable-pinch --overscroll-history-navigation=0

echo Chrome closed. Reopening in 10 seconds...
ping -n 11 127.0.0.1 >nul
goto wait_server
