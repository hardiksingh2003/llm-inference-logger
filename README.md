# LLM Inference Logger

A production-ready chatbot with multi-provider LLM support, a lightweight inference-logging SDK, and a real-time analytics dashboard.

---

## Quick Start (Docker — one command)

```bash
cp .env.example .env          # add at least one API key
docker-compose up --build
```

| Service    | URL                        |
|------------|----------------------------|
| Frontend   | http://localhost:5173       |
| Backend    | http://localhost:8000/docs  |
| Ingestion  | http://localhost:8001/docs  |

---

## Manual Setup

### Prerequisites
- Python 3.11+
- Node 20+

### Backend

```bash
cd backend
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
cp ../.env.example .env          # fill in API keys
uvicorn main:app --reload --port 8000
```

### Ingestion Service

```bash
cd ingestion
python -m venv .venv && source .venv/bin/activate
pip install -r requirements.txt
uvicorn main:app --reload --port 8001
```

### Frontend

```bash
npm install
npm run dev                      # http://localhost:5173
```

---

## Architecture Overview

```
┌─────────────────────────────────────────────────────────┐
│  Browser (React + Vite)                                  │
│  ┌────────────┐  ┌─────────────────┐                    │
│  │  Chat UI   │  │ Analytics Dash  │                    │
│  └──────┬─────┘  └────────┬────────┘                    │
└─────────┼────────────────┼─────────────────────────────┘
          │ SSE / REST      │ REST (:8001)
          ▼                 ▼
┌──────────────────┐   ┌──────────────────────────┐
│  Backend API     │   │  Ingestion Service        │
│  FastAPI :8000   │──▶│  FastAPI :8001            │
│                  │   │                           │
│  SDK Wrapper     │   │  • Validate payload       │
│  (captures all   │   │  • Deduplicate by         │
│   metadata)      │   │    request_id             │
│                  │   │  • Store to SQLite        │
│  Providers:      │   │  • Emit to event bus      │
│  OpenAI          │   │  • Serve /metrics         │
│  Anthropic       │   └──────────────────────────┘
│  Gemini          │            │
│  DeepSeek        │            ▼
└──────────────────┘   ┌──────────────────────────┐
          │            │  SQLite (ingestion.db)    │
          ▼            │  inference_logs           │
┌──────────────────┐   │  events                   │
│  SQLite          │   └──────────────────────────┘
│  (llm_chat.db)   │
│  conversations   │
│  messages        │
└──────────────────┘
```

### Ingestion Flow

1. Backend SDK wrapper times each LLM call (wall-clock via `time.perf_counter`).
2. On completion (or error), it fires `asyncio.create_task(_ship_log(...))` — fully non-blocking.
3. The ingestion service validates the payload (Pydantic), deduplicates on `request_id`, persists to `inference_logs`, and emits a `log.ingested` event onto the in-process async queue.
4. The event worker can trigger downstream side-effects (alerts, webhooks) without blocking ingestion.
5. Frontend polls `/metrics` every 10 s for dashboard updates.

### Logging Strategy

- **What is captured**: provider, model, latency (ms), prompt/completion tokens, status, error message, conversation ID, request ID, streaming flag, ISO timestamps, input/output previews (≤300 chars).
- **PII redaction**: before storing previews, `pii.py` runs regex passes for emails, phone numbers, SSNs, card numbers, passport numbers, and secret key patterns. Controlled by `PII_REDACTION_ENABLED`.
- **Raw content**: not persisted by default (`LOG_RAW_CONTENT=false`). Full messages live only in the chat DB.

---

## Schema Design

### `llm_chat.db` (backend)

| Table           | Key columns                                                                          | Notes                                     |
|-----------------|--------------------------------------------------------------------------------------|-------------------------------------------|
| `conversations` | `id`, `title`, `provider`, `model`, `status`, `created_at`, `updated_at`             | Status: active / cancelled / archived     |
| `messages`      | `id`, `conversation_id`, `role`, `content`, `sequence`, `created_at`                | Role: user / assistant / system. Ordered by `sequence` |

### `ingestion.db` (ingestion service)

| Table            | Key columns                                                                                     | Notes                                |
|------------------|-------------------------------------------------------------------------------------------------|--------------------------------------|
| `inference_logs` | `request_id` (unique), `conversation_id`, `provider`, `model`, `status`, `latency_ms`, `prompt_tokens`, `completion_tokens`, `total_tokens`, `input_preview`, `output_preview`, `streaming`, `started_at`, `finished_at`, `ingested_at` | Deduped on `request_id`              |
| `events`         | `id`, `event_type`, `reference_id`, `payload` (JSON), `processed`, `created_at`                | Event-sourcing foundation            |

**Key design decisions:**
- **Separate databases** — chat messages and inference logs have different retention/access patterns. Keeping them apart avoids joins and allows independent scaling.
- **`request_id` deduplication** — the SDK retries on network failure; the ingestion service silently ignores duplicates rather than erroring, ensuring at-least-once delivery without double-counting.
- **Preview truncation** — storing only the first 300 chars of input/output keeps the logs table lean while still giving enough context for debugging.
- **SQLite for bootstrapping** — zero-config, file-based, sufficient for thousands of requests/day. Swap `DATABASE_URL` / `INGESTION_DATABASE_URL` to PostgreSQL for production.

---

## Tradeoffs Made

| Decision | Tradeoff |
|---|---|
| SQLite | Zero setup vs. no concurrent writes at scale |
| In-process event bus (asyncio.Queue) | Simple vs. lost on restart; swap for Redis Streams in prod |
| Fire-and-forget log shipping | Never blocks LLM response vs. rare log loss on crash |
| SSE streaming | Simple, native browser support vs. no backpressure control |
| PII redaction by regex | Fast, no external dependency vs. misses context-aware PII (e.g., names) |
| Separate ingestion service | Independent deployability vs. extra network hop |

---

## What I Would Improve With More Time

1. **PostgreSQL + TimescaleDB** — time-series latency queries, concurrent writes, proper indexing on `ingested_at`.
2. **Redis Streams event bus** — durable, replayable, survives restarts; consumers can catch up after downtime.
3. **LLM name-entity PII redaction** — use a small NER model (spaCy `en_core_web_sm`) for name/address detection.
4. **Structured output / tool-call logging** — capture function call metadata for agentic traces.
5. **Alerting** — Prometheus metrics endpoint + Grafana dashboard; PagerDuty webhook on error-rate spike.
6. **Rate limiting + API keys** — per-user quota enforcement in the backend.
7. **Message encryption at rest** — encrypt `messages.content` column for GDPR compliance.
8. **k8s manifests** — Helm chart with HPA on the ingestion service (CPU/queue-depth based).
9. **Retry queue** — if ingestion is down, buffer logs locally (SQLite WAL) and drain on reconnect.
10. **Conversation search** — full-text search over message history via SQLite FTS5.

---

## Scaling Considerations

- **Backend** is stateless — run N replicas behind a load balancer; sessions are conversation-ID-based, no sticky routing needed.
- **Ingestion** is the write-hot path — partition `inference_logs` by `provider` + time bucket; use a message queue (Kafka/Redis Streams) to absorb bursts.
- **Streaming** uses SSE, which holds one connection per active chat turn — use a reverse proxy (nginx) with `proxy_buffering off` and long read timeouts.
- **SQLite** supports ~1 k concurrent reads but only 1 writer — migrate to PostgreSQL before multi-instance deployment.

---

## Failure Handling Assumptions

- **LLM provider down**: error propagated to UI as a toast; logged to ingestion with `status=error`.
- **Ingestion service down**: SDK swallows the HTTP error (warning log only); LLM response still reaches the user. Logs are lost for that window — acceptable for a logging sidecar.
- **Mid-stream disconnect**: the `abortRef` in the frontend stops processing; the backend finishes the generator naturally (provider closes the stream). The final `_ship_log` task still fires.
- **Duplicate log delivery**: handled by `request_id` unique constraint in the ingestion DB.

---

## Supported Providers

| Provider | Models |
|---|---|
| OpenAI | gpt-4.1, gpt-4o, gpt-4o-mini |
| Anthropic | claude-sonnet-4-5, claude-3-5-sonnet, claude-3-haiku |
| Google Gemini | gemini-1.5-pro, gemini-1.5-flash, gemini-2.0-flash |
| DeepSeek | deepseek-chat, deepseek-reasoner |