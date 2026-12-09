@echo off
cd /d "%~dp0"
title Gasyava Visuals
echo === Gasyava Visuals ===
where node >nul 2>nul
if errorlevel 1 goto nonode
where java >nul 2>nul
if errorlevel 1 echo [!] Java ne naidena. Ustanovi Java 21 (adoptium.net), inache igra ne zapustitsya.
if exist node_modules\electron goto run
echo Pervyi zapusk: ustanavlivayu zavisimosti, podozhdi 2-3 minuty...
call npm install
if errorlevel 1 goto fail
:run
echo Zapuskayu launcher...
call npm start
if errorlevel 1 goto fail
exit /b
:nonode
echo [X] Node.js ne naiden. Ustanovi ego s nodejs.org (versiya LTS), perezagruzi PK i zapusti etot fail snova.
pause
exit /b
:fail
echo.
echo [X] Oshibka. Sdelai skrinshot etogo okna i prishli mne.
pause
