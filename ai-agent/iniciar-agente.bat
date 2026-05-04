@echo off
title BitALCER AI
echo Iniciando BitALCER AI...
cd /d "c:\Users\hugoa\OneDrive\Escritorio\Proyecto bitalcer.com\Proyecto IA agente\ai-agent"

echo Cerrando instancia anterior si existe...
for /f "tokens=5" %%a in ('netstat -aon ^| findstr ":3000 "') do taskkill /PID %%a /F >nul 2>&1
timeout /t 1 /nobreak >nul

start "" /B node server.js

echo Esperando que el servidor este listo...
set intentos=0
:esperar
timeout /t 1 /nobreak >nul
curl -s http://127.0.0.1:3000/health >nul 2>&1
if %errorlevel%==0 goto abrir
set /a intentos+=1
if %intentos% lss 30 goto esperar
echo No se pudo conectar al servidor.
goto fin

:abrir
echo Servidor listo. Abriendo navegador...
start "" "http://127.0.0.1:3000"

:fin
echo.
echo BitALCER AI corriendo en http://127.0.0.1:3000
echo Cierra esta ventana para detener el servidor.
echo.
pause
