"""Genio — Dynamic LLM Router with automatic failover.

Routes complex coding/reasoning tasks to the most suitable LLM with
automatic fallback on rate limits or API downtime.
"""
from __future__ import annotations

import asyncio
import time
from dataclasses import dataclass, field
from typing import Optional

import httpx
from loguru import logger

from config import get_config


@dataclass
class ModelEndpoint:
    name: str
    base_url: str
    model: str
    api_key: str = ""
    timeout: float = 180.0
    priority: int = 0
    backend: str = "OLLAMA_LOCAL"
    num_ctx: int = 8192
    think: bool = False
    keep_alive: str = "10m"


class Backend:
    """Taxonomie backends Phase 13 (souveraineté explicite)."""
    OLLAMA_LOCAL = "OLLAMA_LOCAL"
    GGUF_DIRECT = "GGUF_DIRECT"
    HITECH_OS_DAEMON = "HITECH_OS_DAEMON"
    CLOUD_FALLBACK = "CLOUD_FALLBACK"


def cloud_authorized() -> bool:
    """Autorisation EXPLICITE opérateur pour le fallback cloud.

    Aucune donnée privée ne transite vers un cloud sans ce flag
    (GENIO_ALLOW_CLOUD=1). Défaut : refus (fail-closed vie privée).
    """
    import os as _os
    return _os.getenv("GENIO_ALLOW_CLOUD", "").strip().lower() in (
        "1", "true", "yes")


def declared_backends() -> list:
    """Inventaire : backends connus + disponibilité + raison.

    GGUF_DIRECT (llama-server) et HITECH_OS_DAEMON (UDS) sont déclarés même
    indisponibles — traçabilité Phase 14, jamais de fallback silencieux.
    """
    import os as _os
    import shutil as _sh
    out = [{"backend": Backend.OLLAMA_LOCAL, "available": True,
            "reason": "local ollama"}]
    gguf = bool(_sh.which("llama-server") or _os.getenv("GENIO_GGUF_URL"))
    out.append({"backend": Backend.GGUF_DIRECT, "available": gguf,
                "reason": "llama-server/GENIO_GGUF_URL absent"
                if not gguf else "llama-server présent"})
    sock = _os.getenv("GENIO_HITECHOS_SOCK", "/run/hitechos/ai.sock")
    present = bool(_os.path.exists(sock))
    out.append({"backend": Backend.HITECH_OS_DAEMON, "available": present,
                "reason": "socket indisponible (Phase 14)"
                if not present else f"socket {sock}"})
    out.append({"backend": Backend.CLOUD_FALLBACK,
                "available": cloud_authorized(),
                "reason": "GENIO_ALLOW_CLOUD=1"
                if cloud_authorized() else "cloud non autorisé (défaut)"})
    return out


@dataclass
class RouterState:
    failures: dict = field(default_factory=dict)
    last_success: dict = field(default_factory=dict)
    cooldown_until: dict = field(default_factory=dict)


class ModelRouter:
    """Intelligent LLM dispatch with failover chain and kill propagation."""

    def __init__(self):
        cfg = get_config()
        self.endpoints = [
            ModelEndpoint(
                name="ollama-primary",
                base_url=cfg.ollama.base_url,
                model=cfg.ollama.primary_model,
                timeout=180.0,
                priority=0,
                num_ctx=cfg.ollama.num_ctx,
                think=False,
                keep_alive="10m",
            ),
            *[ModelEndpoint(
                name=f"ollama-backup-{i}",
                base_url=cfg.ollama.base_url,
                model=m,
                timeout=120.0,
                priority=i + 1,
                num_ctx=cfg.ollama.backup_num_ctx,
                think=False,
                keep_alive="5m",
            ) for i, m in enumerate(cfg.ollama.backup_models)],
        ]
        if cfg.openrouter.api_key:
            self.endpoints.append(ModelEndpoint(
                name="openrouter",
                base_url=cfg.openrouter.base_url,
                model=cfg.openrouter.model,
                api_key=cfg.openrouter.api_key,
                timeout=60.0,
                priority=100,
                backend=Backend.CLOUD_FALLBACK,
            ))
        # Phase C: Gemini as additional provider endpoint, failover via ModelRouter.
        # Key is read server-side only via GENIO_GEMINI_API_KEY; never exposed to client.
        # Désactivable explicitement via GENIO_GEMINI_API_KEY="" (défaut vide).
        if cfg.gemini.api_key:
            self.endpoints.append(ModelEndpoint(
                name="gemini",
                base_url=cfg.gemini.base_url,
                model=cfg.gemini.model,
                api_key=cfg.gemini.api_key,
                timeout=60.0,
                priority=90,
                backend=Backend.CLOUD_FALLBACK,
            ))
        self.state = RouterState()
        self.endpoints.sort(key=lambda e: e.priority)

    def _is_available(self, ep: ModelEndpoint) -> bool:
        cooldown = self.state.cooldown_until.get(ep.name, 0)
        if time.monotonic() < cooldown:
            return False
        return True

    def _cloud_ok(self, ep: ModelEndpoint, errors: list) -> bool:
        """Porte de confidentialité Phase 13 : cloud = autorisation explicite.

        Sans GENIO_ALLOW_CLOUD=1, l'endpoint est sauté (jamais de fuite
        silencieuse) et le saut est consigné dans errors pour traçabilité.
        """
        if ep.backend == Backend.CLOUD_FALLBACK and not cloud_authorized():
            errors.append(f"{ep.name}: skipped (cloud not authorized — "
                          f"set GENIO_ALLOW_CLOUD=1)")
            logger.info(f"[router] 🔒 {ep.name} skipped: cloud not authorized")
            return False
        return True

    def breaker_state(self, name: str) -> dict:
        """État disjoncteur exposé (tests + télémétrie)."""
        return {"failures": self.state.failures.get(name, 0),
                "cooldown_until": self.state.cooldown_until.get(name, 0),
                "in_cooldown": time.monotonic() < self.state.cooldown_until.get(name, 0)}

    def backends(self) -> list:
        """Inventaire déclaré + endpoints vivants."""
        return {"declared": declared_backends(),
                "endpoints": [{"name": e.name, "backend": e.backend,
                               "model": e.model} for e in self.endpoints]}

    def _mark_failure(self, ep: ModelEndpoint):
        count = self.state.failures.get(ep.name, 0) + 1
        self.state.failures[ep.name] = count
        cooldown = min(300, 2 ** count * 5)
        self.state.cooldown_until[ep.name] = time.monotonic() + cooldown
        logger.warning(f"[router] {ep.name} failed (attempt {count}), "
                       f"cooldown {cooldown}s")

    def _mark_success(self, ep: ModelEndpoint):
        self.state.failures[ep.name] = 0
        self.state.last_success[ep.name] = time.monotonic()
        self.state.cooldown_until[ep.name] = 0

    def _check_cancelled(self, cancel_event) -> None:
        import os
        if os.getenv("GENIO_ROUTER_KILL", "1").lower() in ("0", "false", "no"):
            return
        if cancel_event is not None and getattr(cancel_event, "is_set", lambda: False)():
            raise asyncio.CancelledError("killed — router cancelled via kill switch")

    async def generate(self, prompt: str, temperature: float = 0.6,
                       max_tokens: int = 4096, images: Optional[list] = None,
                       cancel_event=None) -> str:
        """Generate text with automatic failover across all endpoints.

        `images` (list of base64 strings) enables multimodal inference on
        Ollama endpoints (passed through as /api/generate `images`).
        If `cancel_event` is set (threading.Event), checks it before each
        endpoint and aborts with CancelledError when killed.
        """
        errors = []
        import os
        turn_timeout = float(os.getenv("GENIO_MODEL_TURN_TIMEOUT", "120"))
        for ep in self.endpoints:
            self._check_cancelled(cancel_event)
            if not self._is_available(ep):
                continue
            if not self._cloud_ok(ep, errors):
                continue
            for attempt in range(1, 3):  # one retry for gemma4 empty-generation bug
                self._check_cancelled(cancel_event)
                try:
                    result = await asyncio.wait_for(
                        self._call_endpoint(ep, prompt, temperature,
                                            max_tokens, images, cancel_event),
                        timeout=turn_timeout,
                    )
                    if result:
                        self._mark_success(ep)
                        logger.info(f"[router] ✅ {ep.name} succeeded (attempt {attempt})")
                        return result
                    if attempt == 1 and "11434" in ep.base_url:
                        logger.warning(f"[router] {ep.name} returned empty result, retrying")
                        await asyncio.sleep(0.5)
                        continue
                except asyncio.TimeoutError:
                    logger.warning(f"[router] ⏱ {ep.name} exceeded turn timeout "
                                   f"({turn_timeout}s), failover")
                    self._mark_failure(ep)
                    errors.append(f"{ep.name}: timed out after {turn_timeout}s")
                    break
                except asyncio.CancelledError:
                    raise
                except Exception as exc:
                    self._mark_failure(ep)
                    errors.append(f"{ep.name}: {exc}")
                    logger.warning(f"[router] ❌ {ep.name} failed: {exc}")
                    break
        self._check_cancelled(cancel_event)
        raise RuntimeError(f"All LLM endpoints failed: {errors}")

    async def chat(self, messages: list, cancel_event=None) -> tuple[str, int, float]:
        """Chat with failover — Q4 endpoints valid as-is, used by AgentLoop._chat.

        Returns (content, eval_count, tok_per_s) matching AgentLoop._chat signature.
        Cancellation via cancel_event is checked before each endpoint and propagated
        via CancelledError; the caller should race this against cancel_event and
        cancel the task to close the HTTP connection.
        """
        import os
        turn_timeout = float(os.getenv("GENIO_MODEL_TURN_TIMEOUT", "120"))
        errors = []
        for ep in self.endpoints:
            self._check_cancelled(cancel_event)
            if not self._is_available(ep):
                continue
            if not self._cloud_ok(ep, errors):
                continue
            try:
                content, eval_count, tok_per_s = await asyncio.wait_for(
                    self._call_chat_endpoint(ep, messages, cancel_event),
                    timeout=turn_timeout,
                )
                # An empty assistant message is a failed turn, never a success:
                # thinking-only models (or a truncated generation) would
                # otherwise masquerade as a valid reply and stall AgentLoop.
                if content and content.strip():
                    self._mark_success(ep)
                    return content, eval_count, tok_per_s
                self._mark_failure(ep)
                errors.append(f"{ep.name}: empty assistant content")
                logger.warning(f"[router] {ep.name} returned empty content, "
                               f"failing over")
                continue
            except asyncio.TimeoutError:
                # Phase 1 v2.1: watchdog — turn exceeded GENIO_MODEL_TURN_TIMEOUT.
                logger.warning(f"[router] ⏱ {ep.name} exceeded turn timeout "
                               f"({turn_timeout}s), failover")
                self._mark_failure(ep)
                errors.append(f"{ep.name}: timed out after {turn_timeout}s")
                continue
            except asyncio.CancelledError:
                raise
            except Exception as exc:
                self._mark_failure(ep)
                errors.append(f"{ep.name}: {exc}")
                continue
        self._check_cancelled(cancel_event)
        raise RuntimeError(f"All chat endpoints failed: {errors}")

    async def _call_chat_endpoint(self, ep: ModelEndpoint, messages: list, cancel_event=None) -> tuple[str, int, float]:
        # Phase C: Gemini endpoint — server-side key via GENIO_GEMINI_API_KEY, never client.
        if "generativelanguage" in ep.base_url:
            return await self._call_gemini_chat(ep, messages)
        headers = {}
        if ep.api_key:
            headers["Authorization"] = f"Bearer {ep.api_key}"
        # Use Ollama chat API for Ollama endpoints, OpenRouter chat for cloud
        if "11434" in ep.base_url:
            url = f"{ep.base_url}/api/chat"
            payload = {
                "model": ep.model,
                "messages": messages,
                "stream": False,
                # Qwen3.5-family models (OpenFrogNano) default to thinking,
                # which can burn the whole budget and return empty content.
                "think": bool(ep.think),
                "keep_alive": ep.keep_alive,
                "options": {
                    "temperature": 0.3,
                    "num_ctx": int(ep.num_ctx),
                },
            }
        else:
            url = f"{ep.base_url}/chat/completions"
            payload = {
                "model": ep.model,
                "messages": messages,
                "temperature": 0.3,
            }
        async with httpx.AsyncClient(timeout=ep.timeout) as client:
            resp = await client.post(url, json=payload, headers=headers)
            resp.raise_for_status()
            data = resp.json()
            if not isinstance(data, dict):
                return "", 0, 0.0
            # Ollama chat returns message.content + eval_count
            content = str(data.get("message", {}).get("content", "")) if "message" in data else ""
            if not content and "choices" in data:
                content = str(data["choices"][0]["message"]["content"])
            eval_count = int(data.get("eval_count") or 0)
            eval_ns = int(data.get("eval_duration") or 0)
            tok_per_s = (eval_count / (eval_ns / 1e9)) if eval_ns > 0 else 0.0
            return content, eval_count, round(tok_per_s, 1)

    async def _call_gemini_chat(self, ep: ModelEndpoint, messages: list) -> tuple[str, int, float]:
        """Server-side Gemini chat via ModelRouter (Phase C). Key stays in env."""
        import json as _json
        # Extract system instruction if first message is system
        system_text = ""
        contents: list = []
        for m in messages:
            role = m.get("role", "user")
            content = str(m.get("content", ""))
            if role == "system" and not system_text:
                system_text = content
                continue
            # Map assistant -> model, user -> user
            g_role = "model" if role == "assistant" else "user"
            contents.append({"role": g_role, "parts": [{"text": content}]})
        payload: dict = {
            "contents": contents,
            "generationConfig": {"temperature": 0.3, "maxOutputTokens": 2048},
        }
        if system_text:
            payload["systemInstruction"] = {"parts": [{"text": system_text}]}
        # Map to Gemini functionDeclarations matching gemini_provider's tool set
        payload["tools"] = [{"functionDeclarations": [
            {"name": "bash", "description": "Execute a shell command", "parameters": {"type": "OBJECT", "properties": {"command": {"type": "STRING"}}, "required": ["command"]}},
            {"name": "browser", "description": "Headless browsing", "parameters": {"type": "OBJECT", "properties": {"action": {"type": "STRING"}}, "required": ["action"]}},
            {"name": "computer", "description": "GUI control", "parameters": {"type": "OBJECT", "properties": {"action": {"type": "STRING"}}, "required": ["action"]}},
        ]}]
        url = f"{ep.base_url}/models/{ep.model}:generateContent?key={ep.api_key}"
        headers = {"Content-Type": "application/json"}
        async with httpx.AsyncClient(timeout=ep.timeout) as client:
            resp = await client.post(url, json=payload, headers=headers)
            resp.raise_for_status()
            data = resp.json()
            if not isinstance(data, dict):
                return "", 0, 0.0
            cands = data.get("candidates") or []
            text_parts: list[str] = []
            for c in cands:
                parts = (c.get("content") or {}).get("parts") or []
                for p in parts:
                    if p.get("text"):
                        text_parts.append(str(p["text"]))
                    # Tool calls in Gemini are functionCall parts — serialize as JSON tool call for AgentLoop
                    if p.get("functionCall"):
                        fc = p["functionCall"]
                        name = fc.get("name", "bash")
                        args = fc.get("args") or {}
                        # AgentLoop expects {"tool": "...", "command": "..."} JSON
                        cmd = args.get("command") or _json.dumps(args)
                        text_parts.append(_json.dumps({"tool": name, "command": cmd}))
            content = "".join(text_parts)
            # Gemini does not return eval_count; estimate tokens as ~ len/4
            eval_count = max(1, len(content) // 4) if content else 0
            return content, eval_count, 0.0

    async def _call_endpoint(self, ep: ModelEndpoint, prompt: str,
                             temperature: float, max_tokens: int,
                             images: Optional[list] = None,
                             cancel_event=None) -> str:
        # Phase C: Gemini single-prompt via same server-side path
        if "generativelanguage" in ep.base_url:
            content, _, _ = await self._call_gemini_chat(ep, [{"role": "user", "content": prompt}])
            return content
        headers = {}
        if ep.api_key:
            headers["Authorization"] = f"Bearer {ep.api_key}"

        async with httpx.AsyncClient(timeout=ep.timeout) as client:
            response = await client.post(
                f"{ep.base_url}/api/generate" if "11434" in ep.base_url
                else f"{ep.base_url}/chat/completions",
                json=self._build_payload(ep, prompt, temperature,
                                         max_tokens, images),
                headers=headers,
            )
            if response.status_code == 200:
                data = response.json()
                if "response" in data:
                    return data["response"]
                if "choices" in data:
                    return data["choices"][0]["message"]["content"]
            elif response.status_code in (429, 500, 502, 503):
                raise ConnectionError(f"HTTP {response.status_code}")
        return ""

    @staticmethod
    def _build_payload(ep: ModelEndpoint, prompt: str,
                       temperature: float, max_tokens: int,
                       images: Optional[list] = None) -> dict:
        if "11434" in ep.base_url:
            # Ollama/Gemma4 quirk: num_predict <= 512 returns an empty
            # response (done_reason=length, 0 visible tokens). Floor it.
            num_predict = max(max_tokens, 1024) if ep.model.startswith("gemma") else max_tokens
            payload = {
                "model": ep.model,
                "prompt": prompt,
                "stream": False,
                "options": {
                    "temperature": temperature,
                    "top_p": 0.9,
                    "num_predict": num_predict,
                    "num_ctx": 8192,
                },
            }
            if images:
                payload["images"] = images
            return payload
        return {
            "model": ep.model,
            "messages": [{"role": "user", "content": prompt}],
            "temperature": temperature,
            "max_tokens": max_tokens,
        }

    def health(self) -> dict:
        return {
            ep.name: {
                "available": self._is_available(ep),
                "failures": self.state.failures.get(ep.name, 0),
                "last_success": self.state.last_success.get(ep.name),
            }
            for ep in self.endpoints
        }
