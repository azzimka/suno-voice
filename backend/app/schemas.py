from __future__ import annotations

from pydantic import BaseModel, Field, field_validator
from .voices import VALID_MODEL_IDS, VALID_VOICE_IDS, ROLE_ICON_KEYS
from .config import settings


class ChatCreate(BaseModel):
    role_name: str = Field(..., min_length=1, max_length=80)
    role_qualities: str = Field(..., min_length=1, max_length=2500)
    role_tone: str = Field(default="Natural, articulate, and attentive", max_length=800)
    extra_rules: str = Field(default="", max_length=1500)
    voice: str = Field(default="troy")
    model: str = Field(default_factory=lambda: settings.DEFAULT_LLM_MODEL)
    icon_key: str = Field(default="spark")

    @field_validator("voice")
    @classmethod
    def check_voice(cls, v: str) -> str:
        return v if v in VALID_VOICE_IDS else "troy"

    @field_validator("model")
    @classmethod
    def check_model(cls, v: str) -> str:
        return v if v in VALID_MODEL_IDS else settings.DEFAULT_LLM_MODEL

    @field_validator("icon_key")
    @classmethod
    def check_icon(cls, v: str) -> str:
        return v if v in ROLE_ICON_KEYS else "spark"


class ChatUpdate(BaseModel):
    role_name: str | None = Field(default=None, min_length=1, max_length=80)
    role_qualities: str | None = Field(default=None, min_length=1, max_length=2500)
    role_tone: str | None = Field(default=None, max_length=800)
    extra_rules: str | None = Field(default=None, max_length=1500)
    voice: str | None = None
    model: str | None = None
    icon_key: str | None = None
    notion_page_id: str | None = Field(default=None, max_length=120)
    notion_page_title: str | None = Field(default=None, max_length=240)
    notion_page_url: str | None = Field(default=None, max_length=500)

    @field_validator("voice")
    @classmethod
    def check_voice(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return v if v in VALID_VOICE_IDS else "troy"

    @field_validator("model")
    @classmethod
    def check_model(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return v if v in VALID_MODEL_IDS else settings.DEFAULT_LLM_MODEL

    @field_validator("icon_key")
    @classmethod
    def check_icon(cls, v: str | None) -> str | None:
        if v is None:
            return None
        return v if v in ROLE_ICON_KEYS else "spark"


class MemoryCreate(BaseModel):
    category: str = Field(default="context", min_length=1, max_length=40)
    fact: str = Field(..., min_length=1, max_length=320)


class MemoryUpdate(BaseModel):
    category: str | None = Field(default=None, min_length=1, max_length=40)
    fact: str | None = Field(default=None, min_length=1, max_length=320)


class VoicePreviewRequest(BaseModel):
    voice: str = Field(default="troy")
    text: str | None = Field(default=None, max_length=180)
