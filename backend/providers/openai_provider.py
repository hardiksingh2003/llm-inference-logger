from typing import AsyncGenerator
from openai import AsyncOpenAI
from providers.base import BaseProvider, ChatMessage, LLMResponse, StreamChunk
from config import settings


class OpenAIProvider(BaseProvider):
    provider_name = "openai"

    def __init__(self):
        self.client = AsyncOpenAI(api_key=settings.openai_api_key)

    def _fmt(self, messages: list[ChatMessage]) -> list[dict]:
        return [{"role": m.role, "content": m.content} for m in messages]

    async def complete(self, messages, model, max_tokens=2048, temperature=0.7) -> LLMResponse:
        resp = await self.client.chat.completions.create(
            model=model,
            messages=self._fmt(messages),
            max_tokens=max_tokens,
            temperature=temperature,
        )
        usage = resp.usage
        return LLMResponse(
            content=resp.choices[0].message.content,
            model=resp.model,
            provider=self.provider_name,
            prompt_tokens=usage.prompt_tokens if usage else 0,
            completion_tokens=usage.completion_tokens if usage else 0,
            total_tokens=usage.total_tokens if usage else 0,
            finish_reason=resp.choices[0].finish_reason,
        )

    async def stream(self, messages, model, max_tokens=2048, temperature=0.7) -> AsyncGenerator[StreamChunk, None]:
        stream = await self.client.chat.completions.create(
            model=model,
            messages=self._fmt(messages),
            max_tokens=max_tokens,
            temperature=temperature,
            stream=True,
            stream_options={"include_usage": True},
        )
        async for chunk in stream:
            choice = chunk.choices[0] if chunk.choices else None
            usage = chunk.usage
            if choice and choice.delta.content:
                yield StreamChunk(delta=choice.delta.content)
            if choice and choice.finish_reason:
                yield StreamChunk(
                    delta="",
                    done=True,
                    finish_reason=choice.finish_reason,
                    prompt_tokens=usage.prompt_tokens if usage else 0,
                    completion_tokens=usage.completion_tokens if usage else 0,
                )