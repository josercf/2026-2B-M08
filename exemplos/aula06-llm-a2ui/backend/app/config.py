"""Configuração lida do ambiente (.env). Nada de chave escrita no código."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

RAIZ_BACKEND = Path(__file__).resolve().parent.parent


class Config(BaseSettings):
    model_config = SettingsConfigDict(env_file=RAIZ_BACKEND / ".env", extra="ignore")

    openrouter_api_key: str = ""
    openrouter_url: str = "https://openrouter.ai/api/v1"

    modelo_padrao: str = "anthropic/claude-haiku-5.5"
    modelos_reserva: str = "openai/gpt-6-luna,deepseek/deepseek-v4.1-flash"
    modelo_ui_livre: str = "anthropic/claude-sonnet-5.5"

    teto_gasto_usd: float = 0.50
    peso_maximo: float = 0.40

    @property
    def modo_offline(self) -> bool:
        return not self.openrouter_api_key.strip()

    @property
    def lista_reserva(self) -> list[str]:
        return [m.strip() for m in self.modelos_reserva.split(",") if m.strip()]


@lru_cache
def obter_config() -> Config:
    return Config()
