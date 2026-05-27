import uuid
import json
from datetime import datetime, timezone
from typing import Optional

from fastapi import FastAPI, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, field_validator
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, func, desc, Integer, case

from database import init_db, get_db
from models import InferenceLog, Event
import event_bus

app = FastAPI(title="LLM Ingestion Service", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def startup():
    await init_db()
    await event_bus.start()


# ── Schemas ───────────────────────────────────────────────────────────────────

class LogPayload(BaseModel):
    request_id: str
    conversation_id: Optional[str] = None
    provider: str
    model: str
    status: str = "success"
    error_message: Optional[str] = None
    latency_ms: Optional[float] = None
    prompt_tokens: int = 0
    completion_tokens: int = 0
    total_tokens: int = 0
    input_preview: Optional[str] = None
    output_preview: Optional[str] = None
    streaming: bool = False
    started_at: Optional[str] = None
    finished_at: Optional[str] = None

    @field_validator("provider")
    @classmethod
    def validate_provider(cls, v):
        allowed = {"openai", "anthropic", "gemini", "deepseek", "grok"}
        if v not in allowed:
            raise ValueError(f"Unknown provider: {v}")
        return v

    @field_validator("status")
    @classmethod
    def validate_status(cls, v):
        if v not in {"success", "error"}:
            raise ValueError("status must be 'success' or 'error'")
        return v

    @field_validator("latency_ms")
    @classmethod
    def validate_latency(cls, v):
        if v is not None and v < 0:
            raise ValueError("latency_ms must be non-negative")
        return v


# ── Ingestion ─────────────────────────────────────────────────────────────────

@app.post("/logs", status_code=201)
async def ingest_log(payload: LogPayload, db: AsyncSession = Depends(get_db)):
    existing = await db.execute(
        select(InferenceLog).where(InferenceLog.request_id == payload.request_id)
    )
    if existing.scalar_one_or_none():
        return {"status": "duplicate", "request_id": payload.request_id}

    log = InferenceLog(
        id=str(uuid.uuid4()),
        request_id=payload.request_id,
        conversation_id=payload.conversation_id,
        provider=payload.provider,
        model=payload.model,
        status=payload.status,
        error_message=payload.error_message,
        latency_ms=payload.latency_ms,
        prompt_tokens=payload.prompt_tokens,
        completion_tokens=payload.completion_tokens,
        total_tokens=payload.total_tokens,
        input_preview=payload.input_preview,
        output_preview=payload.output_preview,
        streaming=payload.streaming,
        started_at=payload.started_at,
        finished_at=payload.finished_at,
    )
    db.add(log)

    event = Event(
        id=str(uuid.uuid4()),
        event_type="log.ingested",
        reference_id=payload.request_id,
        payload=json.dumps(payload.model_dump()),
    )
    db.add(event)
    await db.commit()

    await event_bus.publish("log.ingested", payload.model_dump())
    return {"status": "ok", "id": log.id}


@app.post("/logs/batch", status_code=201)
async def ingest_batch(payloads: list[LogPayload], db: AsyncSession = Depends(get_db)):
    results = []
    for payload in payloads:
        existing = await db.execute(
            select(InferenceLog).where(InferenceLog.request_id == payload.request_id)
        )
        if existing.scalar_one_or_none():
            results.append({"status": "duplicate", "request_id": payload.request_id})
            continue
        log = InferenceLog(id=str(uuid.uuid4()), **payload.model_dump(exclude_none=False))
        db.add(log)
        results.append({"status": "ok", "request_id": payload.request_id})
    await db.commit()
    return results


# ── Query Logs ────────────────────────────────────────────────────────────────

@app.get("/logs")
async def list_logs(
    provider: Optional[str] = None,
    status: Optional[str] = None,
    conversation_id: Optional[str] = None,
    limit: int = 100,
    offset: int = 0,
    db: AsyncSession = Depends(get_db),
):
    q = select(InferenceLog)
    if provider:
        q = q.where(InferenceLog.provider == provider)
    if status:
        q = q.where(InferenceLog.status == status)
    if conversation_id:
        q = q.where(InferenceLog.conversation_id == conversation_id)
    q = q.order_by(desc(InferenceLog.ingested_at)).limit(limit).offset(offset)
    result = await db.execute(q)
    rows = result.scalars().all()
    return [
        {
            "id": r.id,
            "request_id": r.request_id,
            "conversation_id": r.conversation_id,
            "provider": r.provider,
            "model": r.model,
            "status": r.status,
            "error_message": r.error_message,
            "latency_ms": r.latency_ms,
            "prompt_tokens": r.prompt_tokens,
            "completion_tokens": r.completion_tokens,
            "total_tokens": r.total_tokens,
            "input_preview": r.input_preview,
            "output_preview": r.output_preview,
            "streaming": r.streaming,
            "started_at": r.started_at,
            "finished_at": r.finished_at,
            "ingested_at": r.ingested_at.isoformat() if r.ingested_at else None,
        }
        for r in rows
    ]


# ── Metrics ───────────────────────────────────────────────────────────────────

@app.get("/metrics")
async def get_metrics(db: AsyncSession = Depends(get_db)):
    total_q = await db.execute(select(func.count(InferenceLog.id)))
    total = total_q.scalar_one()

    error_q = await db.execute(
        select(func.count(InferenceLog.id)).where(InferenceLog.status == "error")
    )
    errors = error_q.scalar_one()

    avg_lat_q = await db.execute(
        select(func.avg(InferenceLog.latency_ms)).where(InferenceLog.status == "success")
    )
    avg_latency = avg_lat_q.scalar_one() or 0

    tokens_q = await db.execute(select(func.sum(InferenceLog.total_tokens)))
    total_tokens = tokens_q.scalar_one() or 0

    p99_q = await db.execute(
        select(InferenceLog.latency_ms)
        .where(InferenceLog.latency_ms.isnot(None))
        .order_by(desc(InferenceLog.latency_ms))
        .limit(1)
        .offset(max(0, int(total * 0.01)))
    )
    p99_latency = p99_q.scalar_one() or 0

    per_provider_q = await db.execute(
        select(
            InferenceLog.provider,
            func.count(InferenceLog.id).label("calls"),
            func.avg(InferenceLog.latency_ms).label("avg_latency"),
            func.sum(InferenceLog.total_tokens).label("tokens"),
            func.sum(
                case((InferenceLog.status == "error", 1), else_=0)
            ).label("errors"),
        ).group_by(InferenceLog.provider)
    )
    per_provider = [
        {
            "provider": r.provider,
            "calls": r.calls,
            "avg_latency_ms": round(r.avg_latency or 0, 2),
            "total_tokens": r.tokens or 0,
            "errors": r.errors or 0,
            "error_rate": round((r.errors or 0) / max(r.calls, 1) * 100, 2),
        }
        for r in per_provider_q.all()
    ]

    recent_q = await db.execute(
        select(InferenceLog)
        .order_by(desc(InferenceLog.ingested_at))
        .limit(50)
    )
    recent = recent_q.scalars().all()
    latency_series = [
        {
            "t": r.ingested_at.isoformat() if r.ingested_at else None,
            "latency": r.latency_ms,
            "status": r.status,
            "provider": r.provider,
        }
        for r in recent
    ]

    return {
        "total_requests": total,
        "total_errors": errors,
        "error_rate_pct": round(errors / max(total, 1) * 100, 2),
        "avg_latency_ms": round(avg_latency, 2),
        "p99_latency_ms": round(p99_latency, 2),
        "total_tokens": total_tokens,
        "per_provider": per_provider,
        "latency_series": latency_series[::-1],
    }


# ── Health ────────────────────────────────────────────────────────────────────

@app.get("/health")
async def health():
    return {"status": "ok", "service": "ingestion"}
#--------------------------
