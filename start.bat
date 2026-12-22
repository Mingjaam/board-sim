@echo off
rem Start the board lab server, then open http://127.0.0.1:8088 in a browser.
cd /d "%~dp0"
node server\index.js
