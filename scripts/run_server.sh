#!/usr/bin/env bash
# Supervised API server: restarts uvicorn if it dies so in-flight builds are
# recovered from the database on each start (see build_service.recover_after_restart).
cd "$(dirname "$0")/.."
while true; do
  .venv/Scripts/python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000 >> uvicorn.log 2>&1
  echo "$(date -u +%FT%TZ) uvicorn exited (code $?), restarting in 3s" >> uvicorn.log
  sleep 3
done
