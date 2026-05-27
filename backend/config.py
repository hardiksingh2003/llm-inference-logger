from pydantic_settings import BaseSettings
from typing import Optional


class Settings(BaseSettings):
    openai_api_key: Optional[str] = None
    anthropic_api_key: Optional[str] = None
    gemini_api_key: Optional[str] = None
    deepseek_api_key: Optional[str] = None
    grok_api_key: Optional[str] = None

    database_url: str = "sqlite+aiosqlite:///./llm_chat.db"
    ingestion_url: str = "http://localhost:8001"
    secret_key: str = "change-me-in-production"

    pii_redaction_enabled: bool = True
    log_raw_content: bool = False

    class Config:
        env_file = ".env"
        extra = "ignore"


settings = Settings()
