"""Short-lived Bearer tokens — Phase 20 (zéro clé API dans les URLs).

Format : ``gsk_<exp_ts>_<hmac>`` où hmac = HMAC-SHA256(API_KEY, exp_ts),
comparaison constant-time. TTL 900s par défaut. Sans API_KEY configurée,
aucun token n'est émis (le serveur est en mode ouvert dev, documenté).
"""
from __future__ import annotations

import hashlib
import hmac
import os
import re
import time

TOKEN_TTL_SECONDS = int(os.getenv("GENIO_TOKEN_TTL", "900"))
_TOKEN_RE = re.compile(r"^gsk_(\d+)_([0-9a-f]{64})$")
# Member-key tokens bind an API-key id: gsk_<exp>_<key_id>_<hmac>
_KEY_TOKEN_RE = re.compile(r"^gsk_(\d+)_(\d+)_([0-9a-f]{64})$")


def _secret() -> str:
    return os.getenv("GENIO_API_KEY", "")


def mint_token(now: float | None = None) -> tuple[str, int]:
    """Émet (token, expires_in_s). Lève RuntimeError si pas de API_KEY."""
    secret = _secret()
    if not secret:
        raise RuntimeError("no API_KEY configured — token issuance disabled")
    exp = int(now or time.time()) + TOKEN_TTL_SECONDS
    mac = hmac.new(secret.encode(), str(exp).encode(),
                   hashlib.sha256).hexdigest()
    return f"gsk_{exp}_{mac}", TOKEN_TTL_SECONDS


def mint_token_for(key_id: int, now: float | None = None) -> tuple[str, int]:
    """Émet un Bearer court lié à une clé membre (id en DB)."""
    secret = _secret()
    if not secret:
        raise RuntimeError("no API_KEY configured — token issuance disabled")
    kid = int(key_id)
    if kid <= 0:
        raise ValueError("invalid key id")
    exp = int(now or time.time()) + TOKEN_TTL_SECONDS
    mac = hmac.new(secret.encode(), f"key:{kid}:{exp}".encode(),
                   hashlib.sha256).hexdigest()
    return f"gsk_{exp}_{kid}_{mac}", TOKEN_TTL_SECONDS


def verify_token_info(token: str, now: float | None = None) -> dict | None:
    """Retourne {'kind': 'master'} ou {'kind': 'key', 'key_id': N}, sinon None."""
    secret = _secret()
    if not secret or not token:
        return None
    raw = token.strip()
    cur = int(now or time.time())
    m = _TOKEN_RE.match(raw)
    if m:
        exp = int(m.group(1))
        if exp < cur:
            return None
        want = hmac.new(secret.encode(), str(exp).encode(),
                        hashlib.sha256).hexdigest()
        if hmac.compare_digest(want, m.group(2)):
            return {"kind": "master"}
        return None
    mk = _KEY_TOKEN_RE.match(raw)
    if mk:
        exp = int(mk.group(1))
        kid = int(mk.group(2))
        if exp < cur or kid <= 0:
            return None
        want = hmac.new(secret.encode(), f"key:{kid}:{exp}".encode(),
                        hashlib.sha256).hexdigest()
        if hmac.compare_digest(want, mk.group(3)):
            return {"kind": "key", "key_id": kid}
        return None
    return None


def verify_token(token: str, now: float | None = None) -> bool:
    """True si signature valide ET non expiré (constant-time)."""
    return verify_token_info(token, now=now) is not None
