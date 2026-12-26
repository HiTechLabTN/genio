"""Principal (authenticated caller) + per-role capability constants.

* ``master``  — the static ``GENIO_API_KEY``: admin, unlimited.
* ``api_key`` — a member account key stored hashed in ``accounts.db``.
* ``cookie``  — an OAuth login session (mapped to an account by email).
* ``open``    — dev mode without any API key configured (documented open dev).
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any, Dict, Optional, Tuple

# Tools that member (non-admin) accounts may trigger through the agent loop.
# They cover chat + multimedia/content creation; all system/server/browser/
# actuator tools stay admin-only. Extend this set when new media tools land.
USER_ALLOWED_TOOLS: Tuple[str, ...] = ("social_post",)


@dataclass(frozen=True)
class Principal:
    kind: str  # master | api_key | cookie | open
    role: str = "user"  # admin | user
    email: Optional[str] = None
    account_id: Optional[int] = None
    key_id: Optional[int] = None
    user_id: Optional[int] = None
    key_prefix: Optional[str] = None

    @property
    def is_admin(self) -> bool:
        return self.role == "admin"

    @property
    def capabilities(self) -> Tuple[str, ...]:
        if self.is_admin:
            return ("*",)
        return ("chat", "media")

    def public(self) -> Dict[str, Any]:
        """Safe description for API responses (never a secret)."""
        return {
            "kind": self.kind,
            "role": self.role,
            "email": self.email,
            "account_id": self.account_id,
            "key_id": self.key_id,
            "key_prefix": self.key_prefix,
        }
