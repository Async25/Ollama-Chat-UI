@echo off
cd /d "%~dp0"
title Ollama Chat
if exist "runtime\node.exe" (
  "runtime\node.exe" server.mjs --open
) else (
  node server.mjs --open
)
if errorlevel 1 pause
