"""
LLM SDK Wrapper — captures inference metadata and ships logs to the ingestion service.
"""
import uuid
import time
import asyncio
import logging
from datetime import datetime, timezone
from typing import AsyncGenerator, Optional
import httpx

from providers.base import ChatMessage, LLMResponse, StreamChunk
from providers import get_provider
from pii import preview
from config import settings

logger = logging.getLogger(__name__)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


async def _ship_log(payload: dict) -> None:
    """Fire-and-forget: send log to ingestion service."""
    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            await client.post(f"{settings.ingestion_url}/logs", json=payload)
    except Exception as exc:
        logger.warning("Failed to ship log to ingestion: %s", exc)


async def chat(
    conversation_id: str,
    messages: list[ChatMessage],
    provider_name: str,
    model: str,
    max_tokens: int = 2048,
    temperature: float = 0.7,
) -> LLMResponse:
    """Non-streaming LLM call with full metadata capture."""
    request_id = str(uuid.uuid4())
    started_at = _now_iso()
    t0 = time.perf_counter()
    status = "success"
    error_msg: Optional[str] = None
    response: Optional[LLMResponse] = None

    try:
        provider = get_provider(provider_name)
        response = await provider.complete(messages, model, max_tokens, temperature)
    except Exception as exc:
        status = "error"
        error_msg = str(exc)
        raise
    finally:
        latency_ms = round((time.perf_counter() - t0) * 1000, 2)
        log = {
            "request_id": request_id,
            "conversation_id": conversation_id,
            "provider": provider_name,
            "model": model,
            "status": status,
            "error_message": error_msg,
            "latency_ms": latency_ms,
            "prompt_tokens": response.prompt_tokens if response else 0,
            "completion_tokens": response.completion_tokens if response else 0,
            "total_tokens": response.total_tokens if response else 0,
            "input_preview": preview(messages[-1].content) if messages else "",
            "output_preview": preview(response.content) if response else "",
            "started_at": started_at,
            "finished_at": _now_iso(),
            "streaming": False,
        }
        asyncio.create_task(_ship_log(log))

    return response


async def stream_chat(
    conversation_id: str,
    messages: list[ChatMessage],
    provider_name: str,
    model: str,
    max_tokens: int = 2048,
    temperature: float = 0.7,
) -> AsyncGenerator[StreamChunk, None]:
    """Streaming LLM call — yields chunks, ships log on completion."""
    request_id = str(uuid.uuid4())
    started_at = _now_iso()
    t0 = time.perf_counter()
    status = "success"
    error_msg: Optional[str] = None
    full_output = []
    prompt_tokens = 0
    completion_tokens = 0

    try:
        provider = get_provider(provider_name)
        async for chunk in provider.stream(messages, model, max_tokens, temperature):
            if chunk.delta:
                full_output.append(chunk.delta)
            if chunk.done:
                prompt_tokens = chunk.prompt_tokens
                completion_tokens = chunk.completion_tokens
            yield chunk
    except Exception as exc:
        status = "error"
        error_msg = str(exc)
        raise
    finally:
        latency_ms = round((time.perf_counter() - t0) * 1000, 2)
        output_text = "".join(full_output)
        log = {
            "request_id": request_id,
            "conversation_id": conversation_id,
            "provider": provider_name,
            "model": model,
            "status": status,
            "error_message": error_msg,
            "latency_ms": latency_ms,
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "total_tokens": prompt_tokens + completion_tokens,
            "input_preview": preview(messages[-1].content) if messages else "",
            "output_preview": preview(output_text),
            "started_at": started_at,
            "finished_at": _now_iso(),
            "streaming": True,
        }
        asyncio.create_task(_ship_log(log))