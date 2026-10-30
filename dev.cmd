@echo off
REM ============================================================================
REM  dev.cmd - запуск Open WebUI Desktop без ввода команд вручную.
REM
REM  Двойной клик по этому файлу = то же самое, что "npm run dev".
REM
REM  Если графическое окно не открылось - интерфейс всё равно доступен:
REM      http://127.0.0.1:8080
REM  А если сервер не отвечает - выполните в терминале:  npm run backend
REM ============================================================================
setlocal
cd /d "%~dp0"

REM Снимаем переменную, из-за которой electron.exe работает как Node.js
set "ELECTRON_RUN_AS_NODE="

if not exist "node_modules" (
  echo [!] Папка node_modules отсутствует. Выполняю npm install...
  call npm install || goto :error
)

call npm run dev
set "EXITCODE=%ERRORLEVEL%"

echo.
if not "%EXITCODE%"=="0" (
  echo [!] Приложение завершилось с кодом %EXITCODE%.
  echo     Проверьте интерфейс в браузере: http://127.0.0.1:8080
  echo     Если не отвечает - запустите:  npm run backend
)
exit /b %EXITCODE%

:error
echo.
echo [X] npm install завершился с ошибкой.
exit /b 1
