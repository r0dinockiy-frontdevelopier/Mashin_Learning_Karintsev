@echo off
setlocal
cd /d "%~dp0"
docker info >nul 2>&1
if errorlevel 1 (
  echo Open Docker Desktop and wait for the engine to start, then try again.
  pause
  exit /b 1
)
docker image load -i "romaai-products.tar"
if errorlevel 1 goto failed
docker compose up -d --wait --wait-timeout 120
if errorlevel 1 goto failed
if not defined ROMAAI_PORT set "ROMAAI_PORT=8095"
start "" "http://localhost:%ROMAAI_PORT%"
exit /b 0
:failed
echo Could not start RomaAI. See the Docker output above.
pause
exit /b 1
