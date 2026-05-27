from typing import AsyncGenerator
import anthropic
from providers.base import BaseProvider, ChatMessage, LLMResponse, StreamChunk
from config import settings


class AnthropicProvider(BaseProvider):
    provider_name = "anthropic"

    def __init__(self):
        self.client = anthropic.AsyncAnthropic(api_key=settings.anthropic_api_key)

    def _fmt(self, messages: list[ChatMessage]):
        system = ""
        chat = []
        for m in messages:
            if m.role == "system":
                system = m.content
            else:
                chat.append({"role": m.role, "content": m.content})
        return system, chat

    async def complete(self, messages, model, max_tokens=2048, temperature=0.7) -> LLMResponse:
        system, chat = self._fmt(messages)
        kwargs = dict(model=model, messages=chat, max_tokens=max_tokens)
        if system:
            kwargs["system"] = system
        resp = await self.client.messages.create(**kwargs)
        return LLMResponse(
            content=resp.content[0].text,
            model=resp.model,
            provider=self.provider_name,
            prompt_tokens=resp.usage.input_tokens,
            completion_tokens=resp.usage.output_tokens,
            total_tokens=resp.usage.input_tokens + resp.usage.output_tokens,
            finish_reason=resp.stop_reason,
        )

    async def stream(self, messages, model, max_tokens=2048, temperature=0.7) -> AsyncGenerator[StreamChunk, None]:
        system, chat = self._fmt(messages)
        kwargs = dict(model=model, messages=chat, max_tokens=max_tokens)
        if system:
            kwargs["system"] = system
        async with self.client.messages.stream(**kwargs) as stream:
            async for text in stream.text_stream:
                yield StreamChunk(delta=text)
            final = await stream.get_final_message()
            yield StreamChunk(
                delta="",
                done=True,
                finish_reason=final.stop_reason,
                prompt_tokens=final.usage.input_tokens,
                completion_tokens=final.usage.output_tokens,
            )