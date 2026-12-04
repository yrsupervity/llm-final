#!/usr/bin/env bash
# mac/linux: starts API + UI
cd "$(dirname "$0")"
(cd backend && source .venv/bin/activate && python main.py serve) &
(cd frontend && npm run dev) &
wait
