import uuid
import json
import asyncio
from datetime import datetime, timezone
from typing import Optional, AsyncGenerator

from fastapi import FastAPI, HTTPException, Depends
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy import select, update, desc

from database import init_db, get_db, AsyncSessionLocal
from models import Conversation, Message, ConversationStatus, MessageRole
from providers import get_available_providers
from providers.base import ChatMessage
import sdk.wrapper as sdk

app = FastAPI(title="LLM Chat API", version="1.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.on_event("startup")
async def startup():
    await init_db()


# ── Schemas ───────────────────────────────────────────────────────────────────

class ConversationCreate(BaseModel):
    provider: str
    model: str
    title: Optional[str] = None


class SendMessage(BaseModel):
    content: str
    stream: bool = True


class ConversationOut(BaseModel):
    id: str
    title: Optional[str]
    provider: Optional[str]
    model: Optional[str]
    status: str
    created_at: datetime
    updated_at: datetime

    class Config:
        from_attributes = True


class MessageOut(BaseModel):
    id: str
    conversation_id: str
    role: str
    content: str
    sequence: int
    created_at: datetime

    class Config:
        from_attributes = True


# ── Helpers ───────────────────────────────────────────────────────────────────

def _build_context(messages: list[Message]) -> list:
    """Build ChatMessage list from DB messages (last 20 for context window)."""
    recent = messages[-20:]
    return [ChatMessage(role=m.role, content=m.content) for m in recent]


async def _save_message(db: AsyncSession, conversation_id: str, role: str, content: str, seq: int):
    msg = Message(
        id=str(uuid.uuid4()),
        conversation_id=conversation_id,
        role=role,
        content=content,
        sequence=seq,
    )
    db.add(msg)
    await db.commit()
    return msg


async def _bump_conversation(db: AsyncSession, conv_id: str, **kwargs):
    stmt = (
        update(Conversation)
        .where(Conversation.id == conv_id)
        .values(updated_at=datetime.now(timezone.utc), **kwargs)
    )
    await db.execute(stmt)
    await db.commit()


# ── Providers ─────────────────────────────────────────────────────────────────

@app.get("/api/providers")
async def list_providers():
    return get_available_providers()


# ── Conversations ─────────────────────────────────────────────────────────────

@app.post("/api/conversations", response_model=ConversationOut)
async def create_conversation(body: ConversationCreate, db: AsyncSession = Depends(get_db)):
    conv = Conversation(
        id=str(uuid.uuid4()),
        provider=body.provider,
        model=body.model,
        title=body.title or "New conversation",
        status=ConversationStatus.active,
    )
    db.add(conv)
    await db.commit()
    await db.refresh(conv)
    return conv


@app.get("/api/conversations", response_model=list[ConversationOut])
async def list_conversations(db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(Conversation).order_by(desc(Conversation.updated_at))
    )
    return result.scalars().all()


@app.get("/api/conversations/{conv_id}", response_model=ConversationOut)
async def get_conversation(conv_id: str, db: AsyncSession = Depends(get_db)):
    conv = await db.get(Conversation, conv_id)
    if not conv:
        raise HTTPException(404, "Conversation not found")
    return conv


@app.delete("/api/conversations/{conv_id}")
async def cancel_conversation(conv_id: str, db: AsyncSession = Depends(get_db)):
    conv = await db.get(Conversation, conv_id)
    if not conv:
        raise HTTPException(404, "Conversation not found")
    await _bump_conversation(db, conv_id, status=ConversationStatus.cancelled)
    return {"status": "cancelled"}


@app.get("/api/conversations/{conv_id}/messages", response_model=list[MessageOut])
async def get_messages(conv_id: str, db: AsyncSession = Depends(get_db)):
    result = await db.execute(
        select(Message)
        .where(Message.conversation_id == conv_id)
        .order_by(Message.sequence)
    )
    return result.scalars().all()


# ── Chat ──────────────────────────────────────────────────────────────────────

@app.post("/api/conversations/{conv_id}/chat")
async def send_message(conv_id: str, body: SendMessage, db: AsyncSession = Depends(get_db)):
    conv = await db.get(Conversation, conv_id)
    if not conv:
        raise HTTPException(404, "Conversation not found")
    if conv.status == ConversationStatus.cancelled:
        raise HTTPException(400, "Conversation is cancelled")

    result = await db.execute(
        select(Message).where(Message.conversation_id == conv_id).order_by(Message.sequence)
    )
    history = list(result.scalars().all())
    seq = len(history)

    user_msg = await _save_message(db, conv_id, MessageRole.user, body.content, seq)
    if conv.title == "New conversation" and seq == 0:
        title = body.content[:60] + ("…" if len(body.content) > 60 else "")
        await _bump_conversation(db, conv_id, title=title)

    context = _build_context(history + [user_msg])

    if body.stream:
        _provider = conv.provider
        _model = conv.model

        async def event_stream() -> AsyncGenerator[bytes, None]:
            full = []
            try:
                async for chunk in sdk.stream_chat(conv_id, context, _provider, _model):
                    if chunk.delta:
                        full.append(chunk.delta)
                        data = json.dumps({"type": "delta", "content": chunk.delta})
                        yield f"data: {data}\n\n".encode()
                    if chunk.done:
                        assistant_content = "".join(full)
                        async with AsyncSessionLocal() as stream_db:
                            await _save_message(stream_db, conv_id, MessageRole.assistant, assistant_content, seq + 1)
                            await _bump_conversation(stream_db, conv_id)
                        done_data = json.dumps({
                            "type": "done",
                            "prompt_tokens": chunk.prompt_tokens,
                            "completion_tokens": chunk.completion_tokens,
                        })
                        yield f"data: {done_data}\n\n".encode()
            except Exception as exc:
                err = json.dumps({"type": "error", "message": str(exc)})
                yield f"data: {err}\n\n".encode()

        return StreamingResponse(event_stream(), media_type="text/event-stream")

    else:
        response = await sdk.chat(conv_id, context, conv.provider, conv.model)
        assistant_msg = await _save_message(db, conv_id, MessageRole.assistant, response.content, seq + 1)
        await _bump_conversation(db, conv_id)
        return {
            "message": {
                "id": assistant_msg.id,
                "role": "assistant",
                "content": response.content,
                "sequence": seq + 1,
                "created_at": assistant_msg.created_at,
            },
            "usage": {
                "prompt_tokens": response.prompt_tokens,
                "completion_tokens": response.completion_tokens,
                "total_tokens": response.total_tokens,
            },
        }


# ── Health ────────────────────────────────────────────────────────────────────

@app.get("/health")
async def health():
    return {"status": "ok", "service": "backend"}
