"""
Lightweight in-process event bus (asyncio.Queue).
Swap this for Redis Streams or Kafka for production.
"""
import asyncio
import logging
from typing import Callable, Any

logger = logging.getLogger(__name__)

_queue: asyncio.Queue = asyncio.Queue(maxsize=10_000)
_handlers: dict[str, list[Callable]] = {}


def subscribe(event_type: str, handler: Callable):
    _handlers.setdefault(event_type, []).append(handler)


async def publish(event_type: str, payload: Any):
    await _queue.put({"type": event_type, "payload": payload})


async def _worker():
    while True:
        try:
            event = await _queue.get()
            handlers = _handlers.get(event["type"], [])
            for handler in handlers:
                try:
                    await handler(event["payload"])
                except Exception as exc:
                    logger.error("Event handler error [%s]: %s", event["type"], exc)
            _queue.task_done()
        except Exception as exc:
            logger.error("Event bus worker error: %s", exc)


async def start():
    asyncio.create_task(_worker())