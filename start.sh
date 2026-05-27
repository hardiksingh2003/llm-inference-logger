#!/bin/bash
# ─────────────────────────────────────────────────────────────────────────────
# LLM Inference Logger — Local startup script (no Docker needed)
# Usage: bash start.sh
# ─────────────────────────────────────────────────────────────────────────────
set -e

RED='\033[0;31m'; GREEN='\033[0;32m'; YELLOW='\033[1;33m'; CYAN='\033[0;36m'; NC='\033[0m'

log()  { echo -e "${CYAN}[INFO]${NC}  $1"; }
ok()   { echo -e "${GREEN}[OK]${NC}    $1"; }
warn() { echo -e "${YELLOW}[WARN]${NC}  $1"; }
err()  { echo -e "${RED}[ERR]${NC}   $1"; }

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# ── Check prerequisites ───────────────────────────────────────────────────────
log "Checking prerequisites…"

if ! command -v python3 &>/dev/null; then
  err "python3 not found. Install Python 3.11+ from https://python.org"
  exit 1
fi

PY_VER=$(python3 -c "import sys; print(f'{sys.version_info.major}.{sys.version_info.minor}')")
log "Python version: $PY_VER"

if ! command -v node &>/dev/null; then
  err "node not found. Install Node.js 20+ from https://nodejs.org"
  exit 1
fi
ok "Node $(node --version) found"

# ── .env check ────────────────────────────────────────────────────────────────
if [ ! -f "$ROOT_DIR/.env" ]; then
  warn ".env not found — copying from .env.example"
  cp "$ROOT_DIR/.env.example" "$ROOT_DIR/.env"
  warn ">>> Open .env and add at least one LLM API key, then re-run this script <<<"
  exit 1
fi
ok ".env found"

# ── Install ingestion deps ────────────────────────────────────────────────────
log "Setting up ingestion service…"
cd "$ROOT_DIR/ingestion"
if [ ! -d ".venv" ]; then
  python3 -m venv .venv
fi
source .venv/bin/activate
pip install -q -r requirements.txt
deactivate
ok "Ingestion deps ready"

# ── Install backend deps ──────────────────────────────────────────────────────
log "Setting up backend…"
cd "$ROOT_DIR/backend"
if [ ! -d ".venv" ]; then
  python3 -m venv .venv
fi
source .venv/bin/activate
pip install -q -r requirements.txt
deactivate
ok "Backend deps ready"

# ── Install frontend deps ─────────────────────────────────────────────────────
log "Setting up frontend…"
cd "$ROOT_DIR"
npm install --silent
ok "Frontend deps ready"

# ── Copy .env into backend ────────────────────────────────────────────────────
cp "$ROOT_DIR/.env" "$ROOT_DIR/backend/.env"

# ── Start services ────────────────────────────────────────────────────────────
echo ""
log "Starting all services…"
echo ""

# Ingestion on port 8001
cd "$ROOT_DIR/ingestion"
source .venv/bin/activate
uvicorn main:app --host 0.0.0.0 --port 8001 &
INGESTION_PID=$!
deactivate

sleep 1

# Backend on port 8000
cd "$ROOT_DIR/backend"
source .venv/bin/activate
uvicorn main:app --host 0.0.0.0 --port 8000 &
BACKEND_PID=$!
deactivate

sleep 1

# Frontend on port 5173
cd "$ROOT_DIR"
npm run dev &
FRONTEND_PID=$!

echo ""
ok "═══════════════════════════════════════════════════"
ok "  All services running!"
ok "  Frontend  →  http://localhost:5173"
ok "  Backend   →  http://localhost:8000/docs"
ok "  Ingestion →  http://localhost:8001/docs"
ok "═══════════════════════════════════════════════════"
echo ""
warn "Press Ctrl+C to stop all services"

# ── Cleanup on exit ───────────────────────────────────────────────────────────
cleanup() {
  echo ""
  log "Shutting down…"
  kill $INGESTION_PID $BACKEND_PID $FRONTEND_PID 2>/dev/null || true
  ok "All services stopped"
}
trap cleanup SIGINT SIGTERM

wait