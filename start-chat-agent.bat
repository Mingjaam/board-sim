@echo off
rem 원격 실험실(5090)의 채팅창을 이 PC의 Claude Code가 처리하게 합니다. 창을 닫으면 채팅이 멈춥니다.
cd /d "%~dp0"
node tools\chat-agent.mjs
pause
