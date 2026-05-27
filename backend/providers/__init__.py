from providers.openai_provider import OpenAIProvider
from providers.anthropic_provider import AnthropicProvider
from providers.gemini_provider import GeminiProvider
from providers.deepseek_provider import DeepSeekProvider
from config import settings

PROVIDER_MAP = {
    "openai": OpenAIProvider,
    "anthropic": AnthropicProvider,
    "gemini": GeminiProvider,
    "deepseek": DeepSeekProvider,
}

AVAILABLE_MODELS = {
    "openai": [
        {"id": "gpt-4.1", "name": "GPT-4.1"},
        {"id": "gpt-4o", "name": "GPT-4o"},
        {"id": "gpt-4o-mini", "name": "GPT-4o Mini"},
    ],
    "anthropic": [
        {"id": "claude-sonnet-4-5", "name": "Claude Sonnet 4.5"},
        {"id": "claude-3-5-sonnet-20241022", "name": "Claude 3.5 Sonnet"},
        {"id": "claude-3-haiku-20240307", "name": "Claude 3 Haiku"},
    ],
   git branch -M main
    "deepseek": [
        {"id": "deepseek-chat", "name": "DeepSeek Chat"},
        {"id": "deepseek-reasoner", "name": "DeepSeek Reasoner"},
    ],
}


_KEY_MAP = {
    "openai": lambda: settings.openai_api_key,
    "anthropic": lambda: settings.anthropic_api_key,
    "gemini": lambda: settings.gemini_api_key,
    "deepseek": lambda: settings.deepseek_api_key,
}


def get_available_providers() -> dict:
    """Return only providers that have an API key configured."""
    return {
        k: v
        for k, v in AVAILABLE_MODELS.items()
        if _KEY_MAP.get(k, lambda: None)() not in (None, "")
    } or AVAILABLE_MODELS  # fallback: show all if none configured (dev mode)


def get_provider(name: str):
    cls = PROVIDER_MAP.get(name)
    if not cls:
        raise ValueError(f"Unknown provider: {name}")
    return cls()