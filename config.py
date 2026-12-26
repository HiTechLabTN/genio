"""Genio — Dynamic Configuration & Multi-LLM Routing."""
from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path
from typing import Optional

ROOT = Path(__file__).resolve().parent
GENIO_DIR = ROOT
REPORTS_DIR = GENIO_DIR / "reports"
REPORTS_DIR.mkdir(parents=True, exist_ok=True)


def _env(key: str, default: str = "") -> str:
    return os.getenv(key, default)


DEFAULT_JARVIS_TOUNSI = (
    "Vous êtes Jarvis Tounsi, l'assistant IA de Genio OS. Vous parlez derja tunisienne, "
    "français et anglais technique. Vous êtes drôle, proactif, efficace et concis. "
    "Répondez principalement en derja tunisienne quand l'utilisateur s'adresse à vous en tunisien, "
    "sinon en français ou anglais selon la langue de la question. Soyez utile, direct, et n'hésitez pas "
    "à glisser une petite touche d'humour tunisien. Ne inventez jamais de capacités que Genio n'a pas. "
    "Si vous n'êtes pas sûr, dites-le clairement et proposez la prochaine action concrète."
)


@dataclass(frozen=True)
class OllamaConfig:
    base_url: str = field(default_factory=lambda: _env("OLLAMA_BASE_URL") or _env("GENIO_OLLAMA_URL") or "http://100.85.172.4:11434")
    router_url: str = field(default_factory=lambda: _env("GENIO_OLLAMA_ROUTER_URL", "http://100.85.172.4:11435"))
    primary_model: str = field(default_factory=lambda: _env("GENIO_OLLAMA_MODEL", "openfrognano-4b:32k"))
    backup_models: tuple = field(default_factory=lambda: tuple(
        m.strip() for m in _env(
            "GENIO_OLLAMA_BACKUP_MODELS",
            "qwen2.5-coder:7b,gemma4:12b-32k,qwen2.5-coder:14b-32k",
        ).split(",") if m.strip()
    ))
    num_ctx: int = field(default_factory=lambda: int(_env("GENIO_OLLAMA_NUM_CTX", "32768")))
    backup_num_ctx: int = field(default_factory=lambda: int(_env("GENIO_OLLAMA_BACKUP_NUM_CTX", "8192")))
    temperature: float = 0.6
    system_prompt: str = field(default_factory=lambda: _env("GENIO_SYSTEM_PROMPT", DEFAULT_JARVIS_TOUNSI))


@dataclass(frozen=True)
class OpenRouterConfig:
    api_key: str = field(default_factory=lambda: _env("OPENROUTER_API_KEY"))
    base_url: str = "https://openrouter.ai/api/v1"
    model: str = "anthropic/claude-3.5-sonnet"


@dataclass(frozen=True)
class GeminiConfig:
    api_key: str = field(default_factory=lambda: _env("GENIO_GEMINI_API_KEY", ""))
    base_url: str = "https://generativelanguage.googleapis.com/v1beta"
    model: str = field(default_factory=lambda: _env("GENIO_GEMINI_MODEL", "gemini-2.0-flash"))


@dataclass(frozen=True)
class GhostConfig:
    url: str = field(default_factory=lambda: _env("GHOST_URL", "https://lab.hitech.tn"))
    admin_key: str = field(default_factory=lambda: _env("GHOST_ADMIN_KEY"))
    content_key: str = field(default_factory=lambda: _env("GHOST_CONTENT_KEY"))


@dataclass(frozen=True)
class CinemaConfig:
    tts_url: str = field(default_factory=lambda: _env("CINEMA_URL", "http://localhost:9876"))
    render_url: str = field(default_factory=lambda: _env("CINEMA_URL", "http://localhost:9876"))


@dataclass(frozen=True)
class VoiceConfig:
    language: str = "fr"
    speaker_wav: Optional[str] = None


@dataclass(frozen=True)
class SandboxConfig:
    image: str = field(default_factory=lambda: _env("GENIO_SANDBOX_IMAGE", "python:3.11-slim"))
    wan_net: str = "geniowan"
    wan_subnet: str = "172.30.0.0/24"
    lan_net: str = "geniolan"
    lan_subnet: str = "192.168.100.0/24"
    tunnel_subnet: str = "10.8.0.0/24"
    srv_wan_ip: str = "172.30.0.10"
    cli_wan_ip: str = "172.30.0.20"
    srv_lan_ip: str = "192.168.100.10"
    srv_wg_ip: str = "10.8.0.1"
    cli_wg_ip: str = "10.8.0.2"
    port: int = 51820
    # Phase C: allow-list for container egress (npm/pip/git) — Q2 Allow-list registries
    allowed_registries: tuple = (
        "registry.npmjs.org",
        "registry.yarnpkg.com",
        "pypi.org",
        "files.pythonhosted.org",
        "github.com",
        "gitlab.com",
    )
    # Network policy: "none" (isolated), "allowlist" (bridge + egress filter), "bridge" (full)
    # Default allowlist per Q2
    network_policy: str = field(default_factory=lambda: _env("GENIO_CONTAINER_NETWORK", "allowlist"))


@dataclass(frozen=True)
class GenioConfig:
    ollama: OllamaConfig = field(default_factory=OllamaConfig)
    openrouter: OpenRouterConfig = field(default_factory=OpenRouterConfig)
    gemini: GeminiConfig = field(default_factory=GeminiConfig)
    ghost: GhostConfig = field(default_factory=GhostConfig)
    cinema: CinemaConfig = field(default_factory=CinemaConfig)
    voice: VoiceConfig = field(default_factory=VoiceConfig)
    sandbox: SandboxConfig = field(default_factory=SandboxConfig)
    data_dir: Path = GENIO_DIR
    api_token: str = field(default_factory=lambda: _env("GENIO_API_TOKEN", ""))


_config: Optional[GenioConfig] = None


def get_config() -> GenioConfig:
    global _config
    if _config is None:
        _config = GenioConfig()
    return _config
