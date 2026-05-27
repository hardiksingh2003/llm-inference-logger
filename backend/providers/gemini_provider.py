from typing import AsyncGenerator
import google.generativeai as genai
from providers.base import BaseProvider, ChatMessage, LLMResponse, StreamChunk
from config import settings


class GeminiProvider(BaseProvider):
    provider_name = "gemini"

    def __init__(self):
        genai.configure(api_key=settings.gemini_api_key)

    def _build(self, model: str):
        return genai.GenerativeModel(model)

    def _fmt(self, messages: list[ChatMessage]):
        history = []
        last_user = None
        for m in messages:
            if m.role == "system":
                continue
            role = "user" if m.role == "user" else "model"
            if history and history[-1]["role"] == role:
                history[-1]["parts"][-1] += "\n" + m.content
            else:
                history.append({"role": role, "parts": [m.content]})
        if history and history[-1]["role"] == "user":
            last_user = history.pop()["parts"][0]
        return history, last_user or ""

    async def complete(self, messages, model, max_tokens=2048, temperature=0.7) -> LLMResponse:
        m = self._build(model)
        history, prompt = self._fmt(messages)
        chat = m.start_chat(history=history)
        resp = await chat.send_message_async(
            prompt,
            generation_config=genai.GenerationConfig(max_output_tokens=max_tokens, temperature=temperature),
        )
        usage = resp.usage_metadata
        return LLMResponse(
            content=resp.text,
            model=model,
            provider=self.provider_name,
            prompt_tokens=usage.prompt_token_count if usage else 0,
            completion_tokens=usage.candidates_token_count if usage else 0,
            total_tokens=usage.total_token_count if usage else 0,
        )

    async def stream(self, messages, model, max_tokens=2048, temperature=0.7) -> AsyncGenerator[StreamChunk, None]:
        m = self._build(model)
        history, prompt = self._fmt(messages)
        chat = m.start_chat(history=history)
        resp = await chat.send_message_async(
            prompt,
            generation_config=genai.GenerationConfig(max_output_tokens=max_tokens, temperature=temperature),
            stream=True,
        )
        async for chunk in resp:
            if chunk.text:
                yield StreamChunk(delta=chunk.text)
        usage = resp.usage_metadata
        yield StreamChunk(
            delta="",
            done=True,
            prompt_tokens=usage.prompt_token_count if usage else 0,
            completion_tokens=usage.candidates_token_count if usage else 0,
        )