"""Email-backed member accounts, API keys, daily quota and subscriptions.

Additive layer on top of the master ``GENIO_API_KEY`` (which remains a full
admin credential):

* ``GENIO_ADMIN_EMAILS`` (default ``azmi.hitech@gmail.com,azmi@hitech.tn``)
  always get the ``admin`` role: every capability, no quota.
* Every other email gets the ``user`` role: chat + multimedia/content
  creation tools, **10 messages/day** free (``GENIO_FREE_DAILY_MESSAGES``).
  Unlimited with an active paid plan: ``day`` (1 TND / 24h) or ``month``
  (20 TND / 30 days) — prices/durations overridable via env.
* Personal API keys look like ``gk_<prefix>_<secret>``; only the prefix and a
  SHA-256 hash are persisted (the raw key is emailed once, never stored).

SQLite database: ``state/accounts.db`` (override ``GENIO_ACCOUNTS_DB``).
No secret ever lives in this file or its logs.
"""
from __future__ import annotations

import hashlib
import os
import re
import secrets
import sqlite3
import threading
import time
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any, Dict, Iterator, List, Optional

DEFAULT_DB_PATH = Path(__file__).resolve().parents[2] / "state" / "accounts.db"
DEFAULT_ADMIN_EMAILS = "azmi.hitech@gmail.com,azmi@hitech.tn"
_EMAIL_RE = re.compile(
    r"^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@"
    r"[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?"
    r"(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$"
)

SCHEMA = """
CREATE TABLE IF NOT EXISTS accounts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT NOT NULL UNIQUE,
    role TEXT NOT NULL DEFAULT 'user',
    plan TEXT NOT NULL DEFAULT 'free',
    plan_expires_at REAL,
    created_at REAL NOT NULL,
    last_login_at REAL,
    blocked INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS api_keys (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    prefix TEXT NOT NULL,
    key_hash TEXT NOT NULL UNIQUE,
    created_at REAL NOT NULL,
    last_used_at REAL,
    revoked_at REAL,
    expires_at REAL
);
CREATE INDEX IF NOT EXISTS idx_api_keys_account ON api_keys(account_id);
CREATE TABLE IF NOT EXISTS daily_usage (
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    day TEXT NOT NULL,
    messages INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (account_id, day)
);
CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    ref TEXT NOT NULL UNIQUE,
    account_id INTEGER NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
    plan TEXT NOT NULL,
    amount_tnd REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending',
    payment_method TEXT,
    payment_ref TEXT,
    note TEXT,
    created_at REAL NOT NULL,
    activated_at REAL,
    expires_at REAL
);
CREATE INDEX IF NOT EXISTS idx_orders_account ON orders(account_id);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
CREATE TABLE IF NOT EXISTS session_claims (
    session_id TEXT PRIMARY KEY,
    owner TEXT NOT NULL,
    created_at REAL NOT NULL
);
"""

_WRITE_LOCK = threading.RLock()
_SCHEMA_READY: set[str] = set()
_SCHEMA_LOCK = threading.Lock()
_STORES: Dict[str, "AccountStore"] = {}
_STORES_LOCK = threading.Lock()


# --------------------------------------------------------------------------- #
# Environment-driven configuration (read per call — tests monkeypatch env)
# --------------------------------------------------------------------------- #
def _env_float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, str(default)))
    except (TypeError, ValueError):
        return float(default)


def _env_int(name: str, default: int) -> int:
    try:
        return int(float(os.getenv(name, str(default))))
    except (TypeError, ValueError):
        return int(default)


def admin_emails() -> set[str]:
    raw = os.getenv("GENIO_ADMIN_EMAILS", "").strip() or DEFAULT_ADMIN_EMAILS
    return {e.strip().lower() for e in raw.split(",") if e.strip()}


def is_admin_email(email: str) -> bool:
    return normalize_email(email) in admin_emails()


def free_daily_limit() -> int:
    return max(0, _env_int("GENIO_FREE_DAILY_MESSAGES", 10))


def plan_price_tnd(plan: str) -> float:
    if plan == "day":
        return _env_float("GENIO_PLAN_DAY_PRICE_TND", 1.0)
    if plan == "month":
        return _env_float("GENIO_PLAN_MONTH_PRICE_TND", 20.0)
    return 0.0


def plan_duration_s(plan: str) -> float:
    if plan == "day":
        return _env_float("GENIO_PLAN_DAY_HOURS", 24.0) * 3600.0
    if plan == "month":
        return _env_float("GENIO_PLAN_MONTH_DAYS", 30.0) * 86400.0
    return 0.0


def plans_public() -> Dict[str, Any]:
    return {
        "currency": "TND",
        "free": {"price_tnd": 0.0, "daily_messages": free_daily_limit()},
        "day": {
            "price_tnd": plan_price_tnd("day"),
            "hours": _env_float("GENIO_PLAN_DAY_HOURS", 24.0),
            "unlimited": True,
            "label_ar": "يومي",
            "label": "1 jour",
        },
        "month": {
            "price_tnd": plan_price_tnd("month"),
            "days": _env_float("GENIO_PLAN_MONTH_DAYS", 30.0),
            "unlimited": True,
            "label_ar": "شهري",
            "label": "30 jours",
        },
    }


def normalize_email(email: Any) -> str:
    return str(email or "").strip().lower()


def valid_email(email: str) -> bool:
    e = normalize_email(email)
    return bool(e) and len(e) <= 254 and bool(_EMAIL_RE.match(e))


def local_tz():
    try:
        from zoneinfo import ZoneInfo
        return ZoneInfo(os.getenv("GENIO_QUOTA_TZ", "Africa/Tunis"))
    except Exception:
        return timezone(timedelta(hours=1))


def local_day(ts: Optional[float] = None) -> str:
    now = time.time() if ts is None else float(ts)
    return datetime.fromtimestamp(now, tz=local_tz()).strftime("%Y-%m-%d")


def next_local_reset(ts: Optional[float] = None) -> float:
    now = time.time() if ts is None else float(ts)
    tz = local_tz()
    dt = datetime.fromtimestamp(now, tz=tz)
    nxt = (dt + timedelta(days=1)).replace(hour=0, minute=0, second=0, microsecond=0)
    return nxt.timestamp()


def quota_exceeded_message(quota: Dict[str, Any]) -> str:
    limit = quota.get("limit", free_daily_limit())
    plans = plans_public()
    day_price = plans["day"]["price_tnd"]
    month_price = plans["month"]["price_tnd"]

    def _fmt(v: float) -> str:
        return f"{v:g}"

    return (
        f"وصلت للحدّ اليومي ({limit} رسالة في اليوم). "
        f"باش تكمّل بلا حدود: اشترك بـ {_fmt(day_price)} د.ت/اليوم "
        f"ولا {_fmt(month_price)} د.ت/الشهر — من زرّ الحساب في الأعلى."
    )


# --------------------------------------------------------------------------- #
# Store
# --------------------------------------------------------------------------- #
class AccountStore:
    """Small SQLite store (stdlib driver, one connection per operation)."""

    def __init__(self, db_path: Optional[str | Path] = None) -> None:
        env_path = os.getenv("GENIO_ACCOUNTS_DB", "").strip()
        raw = db_path if db_path is not None else (env_path or DEFAULT_DB_PATH)
        self.db_path = Path(raw)

    # -- plumbing ---------------------------------------------------------- #
    def _ensure_schema(self) -> None:
        key = str(self.db_path.resolve())
        with _SCHEMA_LOCK:
            if key in _SCHEMA_READY:
                return
            self.db_path.parent.mkdir(parents=True, exist_ok=True)
            conn = sqlite3.connect(str(self.db_path), timeout=15.0)
            try:
                conn.execute("PRAGMA journal_mode=WAL")
                conn.executescript(SCHEMA)
                conn.commit()
            finally:
                conn.close()
            _SCHEMA_READY.add(key)

    @contextmanager
    def _db(self) -> Iterator[sqlite3.Connection]:
        self._ensure_schema()
        conn = sqlite3.connect(str(self.db_path), timeout=15.0)
        conn.row_factory = sqlite3.Row
        conn.execute("PRAGMA foreign_keys=ON")
        try:
            yield conn
            conn.commit()
        except Exception:
            conn.rollback()
            raise
        finally:
            conn.close()

    @staticmethod
    def _now(now: Optional[float]) -> float:
        return time.time() if now is None else float(now)

    # -- accounts ---------------------------------------------------------- #
    def get_or_create_account(self, email: str, now: Optional[float] = None) -> Dict[str, Any]:
        email = normalize_email(email)
        ts = self._now(now)
        admin = is_admin_email(email)
        with _WRITE_LOCK, self._db() as db:
            row = db.execute("SELECT * FROM accounts WHERE email=?", (email,)).fetchone()
            if row is None:
                db.execute(
                    "INSERT INTO accounts (email, role, plan, created_at, last_login_at) "
                    "VALUES (?,?,?,?,?)",
                    (email, "admin" if admin else "user", "free", ts, ts),
                )
                row = db.execute("SELECT * FROM accounts WHERE email=?", (email,)).fetchone()
            elif admin and row["role"] != "admin":
                db.execute("UPDATE accounts SET role='admin' WHERE id=?", (row["id"],))
                row = db.execute("SELECT * FROM accounts WHERE id=?", (row["id"],)).fetchone()
            return dict(row)

    def get_account(self, account_id: int) -> Optional[Dict[str, Any]]:
        with self._db() as db:
            row = db.execute("SELECT * FROM accounts WHERE id=?", (int(account_id),)).fetchone()
            return dict(row) if row else None

    def find_account_by_email(self, email: str) -> Optional[Dict[str, Any]]:
        with self._db() as db:
            row = db.execute(
                "SELECT * FROM accounts WHERE email=?", (normalize_email(email),)
            ).fetchone()
            return dict(row) if row else None

    def active_key_count(self, account_id: int) -> int:
        with self._db() as db:
            row = db.execute(
                "SELECT COUNT(*) AS n FROM api_keys WHERE account_id=? "
                "AND revoked_at IS NULL AND (expires_at IS NULL OR expires_at>?)",
                (int(account_id), time.time()),
            ).fetchone()
            return int(row["n"]) if row else 0

    def set_blocked(self, account_id: int, blocked: bool,
                    now: Optional[float] = None) -> Dict[str, Any]:
        """Block/unblock an account. Blocking revokes every active key."""
        ts = self._now(now)
        with _WRITE_LOCK, self._db() as db:
            row = db.execute("SELECT * FROM accounts WHERE id=?", (int(account_id),)).fetchone()
            if row is None:
                raise KeyError("account not found")
            db.execute("UPDATE accounts SET blocked=? WHERE id=?",
                       (1 if blocked else 0, int(account_id)))
            if blocked:
                db.execute(
                    "UPDATE api_keys SET revoked_at=? "
                    "WHERE account_id=? AND revoked_at IS NULL",
                    (ts, int(account_id)),
                )
            row = db.execute("SELECT * FROM accounts WHERE id=?", (int(account_id),)).fetchone()
            return dict(row)

    # -- API keys ---------------------------------------------------------- #
    def create_api_key(self, account_id: int, now: Optional[float] = None) -> tuple[str, Dict[str, Any]]:
        """Create a new key. Raw key is returned ONCE; only hash+prefix persisted."""
        ts = self._now(now)
        prefix = secrets.token_hex(5)
        raw = f"gk_{prefix}_{secrets.token_urlsafe(32)}"
        digest = hashlib.sha256(raw.encode()).hexdigest()
        max_active = max(1, _env_int("GENIO_MAX_ACTIVE_KEYS", 5))
        with _WRITE_LOCK, self._db() as db:
            active = db.execute(
                "SELECT id FROM api_keys WHERE account_id=? AND revoked_at IS NULL "
                "ORDER BY created_at ASC, id ASC",
                (int(account_id),),
            ).fetchall()
            to_revoke = len(active) - (max_active - 1)
            if to_revoke > 0:
                for r in active[:to_revoke]:
                    db.execute("UPDATE api_keys SET revoked_at=? WHERE id=?", (ts, r["id"]))
            cur = db.execute(
                "INSERT INTO api_keys (account_id, prefix, key_hash, created_at) VALUES (?,?,?,?)",
                (int(account_id), f"gk_{prefix}", digest, ts),
            )
            row = db.execute("SELECT * FROM api_keys WHERE id=?", (cur.lastrowid,)).fetchone()
            return raw, dict(row)

    def delete_api_key(self, key_id: int) -> None:
        with _WRITE_LOCK, self._db() as db:
            db.execute("DELETE FROM api_keys WHERE id=?", (int(key_id),))

    def revoke_api_key(self, key_id: int, now: Optional[float] = None) -> bool:
        ts = self._now(now)
        with _WRITE_LOCK, self._db() as db:
            cur = db.execute(
                "UPDATE api_keys SET revoked_at=? WHERE id=? AND revoked_at IS NULL",
                (ts, int(key_id)),
            )
            return (cur.rowcount or 0) > 0

    def latest_active_key_created_at(self, account_id: int) -> Optional[float]:
        with self._db() as db:
            row = db.execute(
                "SELECT MAX(created_at) AS ts FROM api_keys "
                "WHERE account_id=? AND revoked_at IS NULL",
                (int(account_id),),
            ).fetchone()
            return float(row["ts"]) if row and row["ts"] is not None else None

    def _key_active(self, key: sqlite3.Row, now: float) -> bool:
        if key["revoked_at"] is not None:
            return False
        if key["expires_at"] is not None and float(key["expires_at"]) <= now:
            return False
        return True

    def resolve_api_key(self, raw_key: str, now: Optional[float] = None,
                        touch: bool = True) -> Optional[Dict[str, Any]]:
        if not raw_key or not isinstance(raw_key, str):
            return None
        raw = raw_key.strip()
        if not raw.startswith("gk_"):
            return None
        ts = self._now(now)
        digest = hashlib.sha256(raw.encode()).hexdigest()
        with self._db() as db:
            key = db.execute("SELECT * FROM api_keys WHERE key_hash=?", (digest,)).fetchone()
            if key is None or not self._key_active(key, ts):
                return None
            acc = db.execute("SELECT * FROM accounts WHERE id=?", (key["account_id"],)).fetchone()
            if acc is None or int(acc["blocked"] or 0):
                return None
            last = key["last_used_at"]
            if touch and (last is None or ts - float(last) > 30.0):
                db.execute("UPDATE api_keys SET last_used_at=? WHERE id=?", (ts, key["id"]))
                db.execute("UPDATE accounts SET last_login_at=? WHERE id=?", (ts, acc["id"]))
            return {"account": dict(acc), "key_id": int(key["id"]), "prefix": key["prefix"]}

    def resolve_key_by_id(self, key_id: int, now: Optional[float] = None,
                          touch: bool = True) -> Optional[Dict[str, Any]]:
        ts = self._now(now)
        with self._db() as db:
            key = db.execute("SELECT * FROM api_keys WHERE id=?", (int(key_id),)).fetchone()
            if key is None or not self._key_active(key, ts):
                return None
            acc = db.execute("SELECT * FROM accounts WHERE id=?", (key["account_id"],)).fetchone()
            if acc is None or int(acc["blocked"] or 0):
                return None
            if touch:
                db.execute("UPDATE api_keys SET last_used_at=? WHERE id=?", (ts, key["id"]))
            return {"account": dict(acc), "key_id": int(key["id"]), "prefix": key["prefix"]}

    # -- quota ------------------------------------------------------------- #
    @staticmethod
    def _active_plan(acc: Dict[str, Any], now: float) -> bool:
        return (
            acc.get("plan") in ("day", "month")
            and bool(acc.get("plan_expires_at"))
            and float(acc["plan_expires_at"]) > now
        )

    def _refresh_plan(self, db: sqlite3.Connection, account_id: int, now: float) -> Optional[Dict[str, Any]]:
        row = db.execute("SELECT * FROM accounts WHERE id=?", (int(account_id),)).fetchone()
        if row is None:
            return None
        acc = dict(row)
        if acc.get("plan") in ("day", "month") and (
            not acc.get("plan_expires_at") or float(acc["plan_expires_at"]) <= now
        ):
            db.execute("UPDATE accounts SET plan='free', plan_expires_at=NULL WHERE id=?", (acc["id"],))
            acc["plan"] = "free"
            acc["plan_expires_at"] = None
        return acc

    def _quota_snapshot(self, db: sqlite3.Connection, acc: Dict[str, Any], now: float) -> Dict[str, Any]:
        day = local_day(now)
        row = db.execute(
            "SELECT messages FROM daily_usage WHERE account_id=? AND day=?",
            (acc["id"], day),
        ).fetchone()
        used = int(row["messages"]) if row else 0
        base: Dict[str, Any] = {
            "used": used,
            "limit": None,
            "remaining": None,
            "day": day,
            "resets_at": next_local_reset(now),
            "plan_expires_at": None,
        }
        if acc.get("role") == "admin":
            base.update(unlimited=True, plan="admin")
            return base
        if self._active_plan(acc, now):
            base.update(
                unlimited=True,
                plan=acc["plan"],
                plan_expires_at=float(acc["plan_expires_at"]),
            )
            return base
        limit = free_daily_limit()
        base.update(
            unlimited=False,
            plan="free",
            limit=limit,
            remaining=max(0, limit - used),
        )
        return base

    def get_quota(self, account_id: int, now: Optional[float] = None) -> Dict[str, Any]:
        ts = self._now(now)
        with _WRITE_LOCK, self._db() as db:
            acc = self._refresh_plan(db, int(account_id), ts)
            if acc is None:
                return {
                    "unlimited": False, "plan": "free", "used": 0,
                    "limit": free_daily_limit(), "remaining": 0,
                    "day": local_day(ts), "resets_at": next_local_reset(ts),
                    "plan_expires_at": None, "allowed": False,
                    "reason": "account_missing",
                }
            return self._quota_snapshot(db, acc, ts)

    def consume_message(self, account_id: int, now: Optional[float] = None) -> Dict[str, Any]:
        """Check quota and count one message (atomic, per local day)."""
        ts = self._now(now)
        with _WRITE_LOCK, self._db() as db:
            acc = self._refresh_plan(db, int(account_id), ts)
            if acc is None:
                return {"allowed": False, "reason": "account_missing", "unlimited": False,
                        "plan": "free", "used": 0, "limit": free_daily_limit(),
                        "remaining": 0, "day": local_day(ts),
                        "resets_at": next_local_reset(ts), "plan_expires_at": None}
            quota = self._quota_snapshot(db, acc, ts)
            if not quota["unlimited"] and quota["used"] >= int(quota["limit"]):
                quota.update(allowed=False, reason="daily_limit")
                return quota
            db.execute(
                "INSERT INTO daily_usage (account_id, day, messages) VALUES (?,?,1) "
                "ON CONFLICT(account_id, day) DO UPDATE SET messages=messages+1",
                (acc["id"], quota["day"]),
            )
            quota["used"] = int(quota["used"]) + 1
            if not quota["unlimited"]:
                quota["remaining"] = max(0, int(quota["limit"]) - quota["used"])
            quota.update(allowed=True, reason=None)
            return quota

    # -- subscriptions / orders ------------------------------------------- #
    def create_order(self, account_id: int, plan: str, payment_method: Optional[str] = None,
                     now: Optional[float] = None, note: Optional[str] = None) -> Dict[str, Any]:
        plan = str(plan or "").strip().lower()
        if plan not in ("day", "month"):
            raise ValueError("invalid plan (expected 'day' or 'month')")
        ts = self._now(now)
        amount = plan_price_tnd(plan)
        reuse_s = max(0.0, _env_float("GENIO_ORDER_REUSE_SECONDS", 3600.0))
        with _WRITE_LOCK, self._db() as db:
            existing = db.execute(
                "SELECT * FROM orders WHERE account_id=? AND plan=? AND status='pending' "
                "ORDER BY created_at DESC LIMIT 1",
                (int(account_id), plan),
            ).fetchone()
            if existing is not None and ts - float(existing["created_at"]) < reuse_s:
                return dict(existing)
            stamp = datetime.fromtimestamp(ts, tz=local_tz()).strftime("%Y%m%d")
            ref = f"GEN-{stamp}-{secrets.token_hex(3).upper()}"
            cur = db.execute(
                "INSERT INTO orders (ref, account_id, plan, amount_tnd, status, "
                "payment_method, note, created_at) VALUES (?,?,?,?,'pending',?,?,?)",
                (ref, int(account_id), plan, amount,
                 (payment_method or "").strip()[:40] or None,
                 (note or "").strip()[:300] or None, ts),
            )
            row = db.execute("SELECT * FROM orders WHERE id=?", (cur.lastrowid,)).fetchone()
            return dict(row)

    def list_orders(self, account_id: Optional[int] = None, status: Optional[str] = None,
                    limit: int = 100) -> List[Dict[str, Any]]:
        clauses: List[str] = []
        params: List[Any] = []
        if account_id is not None:
            clauses.append("o.account_id=?")
            params.append(int(account_id))
        if status:
            clauses.append("o.status=?")
            params.append(str(status))
        where = ("WHERE " + " AND ".join(clauses)) if clauses else ""
        q = (
            "SELECT o.*, a.email AS account_email FROM orders o "
            "JOIN accounts a ON a.id=o.account_id "
            f"{where} ORDER BY o.created_at DESC LIMIT ?"
        )
        params.append(max(1, min(int(limit), 500)))
        with self._db() as db:
            rows = db.execute(q, params).fetchall()
            return [dict(r) for r in rows]

    def get_order(self, ref: str) -> Optional[Dict[str, Any]]:
        with self._db() as db:
            row = db.execute(
                "SELECT o.*, a.email AS account_email FROM orders o "
                "JOIN accounts a ON a.id=o.account_id WHERE o.ref=?",
                (str(ref),),
            ).fetchone()
            return dict(row) if row else None

    def approve_order(self, ref: str, payment_ref: Optional[str] = None,
                      now: Optional[float] = None) -> Dict[str, Any]:
        ts = self._now(now)
        with _WRITE_LOCK, self._db() as db:
            row = db.execute("SELECT * FROM orders WHERE ref=?", (str(ref),)).fetchone()
            if row is None:
                raise KeyError("order not found")
            if row["status"] != "pending":
                raise ValueError(f"order already {row['status']}")
            acc = self._refresh_plan(db, int(row["account_id"]), ts)
            if acc is None:
                raise KeyError("account not found")
            cur_exp = float(acc["plan_expires_at"]) if (
                acc.get("plan") in ("day", "month") and acc.get("plan_expires_at")
                and float(acc["plan_expires_at"]) > ts
            ) else ts
            new_exp = max(ts, cur_exp) + plan_duration_s(row["plan"])
            new_plan = "month" if (
                row["plan"] == "month"
                or (acc.get("plan") == "month" and float(acc.get("plan_expires_at") or 0) > ts)
            ) else "day"
            db.execute(
                "UPDATE accounts SET plan=?, plan_expires_at=? WHERE id=?",
                (new_plan, new_exp, acc["id"]),
            )
            db.execute(
                "UPDATE orders SET status='active', activated_at=?, expires_at=?, "
                "payment_ref=? WHERE ref=?",
                (ts, new_exp, (payment_ref or "").strip()[:120] or row["payment_ref"], str(ref)),
            )
            order = db.execute(
                "SELECT o.*, a.email AS account_email FROM orders o "
                "JOIN accounts a ON a.id=o.account_id WHERE o.ref=?",
                (str(ref),),
            ).fetchone()
            acc_row = db.execute("SELECT * FROM accounts WHERE id=?", (acc["id"],)).fetchone()
            return {"order": dict(order), "account": dict(acc_row)}

    def reject_order(self, ref: str, note: Optional[str] = None,
                     now: Optional[float] = None) -> Dict[str, Any]:
        ts = self._now(now)
        with _WRITE_LOCK, self._db() as db:
            row = db.execute("SELECT * FROM orders WHERE ref=?", (str(ref),)).fetchone()
            if row is None:
                raise KeyError("order not found")
            if row["status"] != "pending":
                raise ValueError(f"order already {row['status']}")
            db.execute(
                "UPDATE orders SET status='rejected', note=?, activated_at=? WHERE ref=?",
                ((note or "").strip()[:300] or None, ts, str(ref)),
            )
            order = db.execute(
                "SELECT o.*, a.email AS account_email FROM orders o "
                "JOIN accounts a ON a.id=o.account_id WHERE o.ref=?",
                (str(ref),),
            ).fetchone()
            return dict(order)

    def set_plan(self, account_id: int, plan: str, now: Optional[float] = None) -> Dict[str, Any]:
        plan = str(plan or "").strip().lower()
        if plan not in ("free", "day", "month"):
            raise ValueError("invalid plan (expected 'free', 'day' or 'month')")
        ts = self._now(now)
        with _WRITE_LOCK, self._db() as db:
            acc = db.execute("SELECT * FROM accounts WHERE id=?", (int(account_id),)).fetchone()
            if acc is None:
                raise KeyError("account not found")
            if plan == "free":
                db.execute("UPDATE accounts SET plan='free', plan_expires_at=NULL WHERE id=?", (acc["id"],))
            else:
                db.execute(
                    "UPDATE accounts SET plan=?, plan_expires_at=? WHERE id=?",
                    (plan, ts + plan_duration_s(plan), acc["id"]),
                )
            row = db.execute("SELECT * FROM accounts WHERE id=?", (acc["id"],)).fetchone()
            return dict(row)

    def list_accounts(self, query: str = "", limit: int = 200) -> List[Dict[str, Any]]:
        q = normalize_email(query)
        cols = (
            "SELECT a.*, (SELECT COUNT(*) FROM api_keys k WHERE k.account_id=a.id "
            "AND k.revoked_at IS NULL) AS active_keys FROM accounts a"
        )
        with self._db() as db:
            if q:
                rows = db.execute(
                    f"{cols} WHERE a.email LIKE ? ORDER BY a.created_at DESC LIMIT ?",
                    (f"%{q}%", max(1, min(int(limit), 500))),
                ).fetchall()
            else:
                rows = db.execute(
                    f"{cols} ORDER BY a.created_at DESC LIMIT ?",
                    (max(1, min(int(limit), 500)),),
                ).fetchall()
            accounts = [dict(r) for r in rows]
        for acc in accounts:
            quota = self.get_quota(acc["id"])
            acc["quota"] = quota
            acc["plan"] = quota.get("plan", acc.get("plan"))
            acc["plan_expires_at"] = quota.get("plan_expires_at")
        return accounts

    # -- lightweight session ownership for member accounts ---------------- #
    def claim_session(self, session_id: str, owner: str, now: Optional[float] = None) -> bool:
        if not session_id or not owner:
            return True
        ts = self._now(now)
        with _WRITE_LOCK, self._db() as db:
            db.execute(
                "INSERT OR IGNORE INTO session_claims (session_id, owner, created_at) "
                "VALUES (?,?,?)",
                (str(session_id), str(owner), ts),
            )
            row = db.execute(
                "SELECT owner FROM session_claims WHERE session_id=?", (str(session_id),)
            ).fetchone()
            return bool(row and row["owner"] == str(owner))

    def session_owner(self, session_id: str) -> Optional[str]:
        if not session_id:
            return None
        with self._db() as db:
            row = db.execute(
                "SELECT owner FROM session_claims WHERE session_id=?", (str(session_id),)
            ).fetchone()
            return str(row["owner"]) if row else None


# --------------------------------------------------------------------------- #
# Singleton accessors
# --------------------------------------------------------------------------- #
def account_db_path() -> Path:
    env_path = os.getenv("GENIO_ACCOUNTS_DB", "").strip()
    return Path(env_path) if env_path else DEFAULT_DB_PATH


def get_account_store(db_path: Optional[str | Path] = None) -> AccountStore:
    path = str(Path(db_path) if db_path is not None else account_db_path())
    with _STORES_LOCK:
        store = _STORES.get(path)
        if store is None:
            store = AccountStore(path)
            _STORES[path] = store
        return store


def reset_account_stores() -> None:
    """Drop cached store instances (tests / isolated databases)."""
    with _STORES_LOCK:
        _STORES.clear()
    with _SCHEMA_LOCK:
        _SCHEMA_READY.clear()
