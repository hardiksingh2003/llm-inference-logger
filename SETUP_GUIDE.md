# Setup Guide — Run on Any System

## Step 1 — Prerequisites

Install these on the target machine:

| Tool | Version | Download |
|------|---------|----------|
| Python | 3.11 or newer | https://python.org/downloads |
| Node.js | 20 or newer | https://nodejs.org |
| Git (optional) | any | https://git-scm.com |

> **Windows users**: Use **Git Bash** or **WSL2** to run the shell script.
> macOS/Linux: the default terminal works fine.

---

## Step 2 — Copy the project

**Option A — From zip file:**
```bash
unzip LLM-Inference-Logger.zip -d LLM-Inference-Logger
cd LLM-Inference-Logger
```

**Option B — From Git:**
```bash
git clone <your-repo-url>
cd Hardik
```

---

## Step 3 — Add your API keys

```bash
cp .env.example .env
```

Open `.env` in any text editor and fill in **at least one** provider key:

```
OPENAI_API_KEY=sk-...          # from platform.openai.com
ANTHROPIC_API_KEY=sk-ant-...   # from console.anthropic.com
GEMINI_API_KEY=AIza...         # from aistudio.google.com
DEEPSEEK_API_KEY=sk-...        # from platform.deepseek.com
```

You only need **one** key — the app will only show providers you've configured.

---

## Step 4A — Run with Docker (easiest, one command)

```bash
# Make sure Docker Desktop is installed and running
docker-compose up --build
```

Then open: **http://localhost:5173**

---

## Step 4B — Run manually (no Docker)

### Option 1 — Automated script (macOS / Linux)
```bash
chmod +x start.sh
bash start.sh
```

### Option 2 — Three terminals manually

**Terminal 1 — Ingestion Service (port 8001)**
```bash
cd ingestion
python3 -m venv .venv

# macOS/Linux:
source .venv/bin/activate
# Windows (Git Bash):
source .venv/Scripts/activate

pip install -r requirements.txt
uvicorn main:app --host 0.0.0.0 --port 8001
```

**Terminal 2 — Backend API (port 8000)**
```bash
cd backend
python3 -m venv .venv

# macOS/Linux:
source .venv/bin/activate
# Windows (Git Bash):
source .venv/Scripts/activate

pip install -r requirements.txt
cp ../.env .env           # copy API keys into backend folder
uvicorn main:app --host 0.0.0.0 --port 8000
```

**Terminal 3 — Frontend (port 5173)**
```bash
# From the project root
npm install
npm run dev
```

Then open: **http://localhost:5173**

---

## Step 5 — Use the app

| URL | What you can do |
|-----|----------------|
| http://localhost:5173 | Chat with LLMs, manage conversations |
| http://localhost:5173/analytics | View latency, errors, token usage |
| http://localhost:8000/docs | Backend API (Swagger UI) |
| http://localhost:8001/docs | Ingestion API (Swagger UI) |

---

## Troubleshooting

**"Module not found" / import errors**
- Make sure you activated the correct `.venv` for each service
- Run `pip install -r requirements.txt` again

**"Port already in use"**
- Kill the old process: `lsof -ti:8000 | xargs kill` (macOS/Linux)
- Or change the port in `start.sh` and `vite.config.js`

**"No providers available" / blank model list**
- Check that `.env` has at least one valid API key
- Make sure you copied `.env` into the `backend/` folder

**Analytics page shows "Ingestion service unavailable"**
- Confirm the ingestion service is running on port 8001
- The frontend calls `http://localhost:8001/metrics` directly

**Windows-specific: `python3` not found**
```bash
# Use `python` instead of `python3`:
python -m venv .venv
python -m pip install -r requirements.txt
```

---

## Directory Structure

```
/
├── backend/            FastAPI chat API + LLM SDK wrapper
│   ├── main.py         API routes (conversations, chat, streaming)
│   ├── sdk/wrapper.py  Inference metadata capture + log shipping
│   ├── providers/      OpenAI / Anthropic / Gemini / DeepSeek
│   ├── pii.py          PII redaction (email, phone, SSN, card)
│   └── .env            API keys (copy from ../.env)
│
├── ingestion/          Separate log ingestion service
│   ├── main.py         /logs, /metrics endpoints
│   ├── event_bus.py    Async in-process event queue
│   └── models.py       inference_logs + events tables
│
├── src/                React frontend
│   ├── pages/Chat.jsx      Multi-turn streaming chatbot
│   ├── pages/Analytics.jsx Latency/errors/throughput dashboard
│   └── components/Sidebar  Conversation list, cancel, resume
│
├── docker-compose.yml  One-command Docker setup
├── start.sh            One-command local setup (no Docker)
├── .env.example        Template — copy to .env and add keys
└── README.md           Full architecture + tradeoffs
```
------------------
Service	Location	Port	Purpose
Backend	backend/	:8000	Chat API + LLM wrapper
Ingestion	ingestion/	:8001	Log ingestion + metrics
Frontend	src/	:5173	Chatbot UI + dashboard
