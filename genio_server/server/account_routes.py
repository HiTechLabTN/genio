"""HTTP routes for member accounts, keys, quotas, billing and admin.

Registered from :mod:`genio_server.server.main` (dependencies injected so this
module never imports the FastAPI app — no cycles).

Public:
* ``POST /api/v1/auth/register``       — email → account + API key sent by email
* ``GET  /api/v1/billing/plans``       — public pricing (TND)

Authenticated (any valid key / token / OAuth session):
* ``GET  /api/v1/account/me``          — profile, role, quota, plans
* ``GET  /api/v1/billing/orders``      — own subscription orders
* ``POST /api/v1/billing/orders``      — request a day/month plan (manual val.)

Admin only:
* ``GET  /api/v1/admin/accounts``
* ``POST /api/v1/admin/accounts/{id}/plan``   — grant/revoke a plan
* ``POST /api/v1/admin/accounts/{id}/block``  — block/unblock an account
* ``POST /api/v1/admin/accounts/{id}/keys``   — issue a fresh key (email or manual)
* ``GET  /api/v1/admin/orders``               — list/filter orders
* ``POST /api/v1/admin/orders/{ref}/approve`` — validate payment, activate plan
* ``POST /api/v1/admin/orders/{ref}/reject``  — reject an order
"""
from __future__ import annotations

import asyncio
import logging
import os
import threading
import time
from typing import Any, Dict, List, Optional

from fastapi import Depends, HTTPException, Query, Request

from genio_server.server.account_store import (
    admin_emails,
    free_daily_limit,
    get_account_store,
    normalize_email,
    plan_price_tnd,
    plans_public,
    valid_email,
)
from genio_server.server.mailer import (
    api_key_email,
    new_order_admin_email,
    plan_activated_email,
    send_mail,
    smtp_configured,
)
from genio_server.server.principals import Principal

logger = logging.getLogger("genio.accounts")

# --------------------------------------------------------------------------- #
# Registration anti-abuse (in-memory per-process, generous for real users)
# --------------------------------------------------------------------------- #
_REG_LOCK = threading.Lock()
_REG_BY_IP: Dict[str, List[float]] = {}


def _env_int(name: str, default: int) -> int:
    try:
        return int(float(os.getenv(name, str(default))))
    except (TypeError, ValueError):
        return default


def _env_float(name: str, default: float) -> float:
    try:
        return float(os.getenv(name, str(default)))
    except (TypeError, ValueError):
        return default


def reset_register_throttle() -> None:
    with _REG_LOCK:
        _REG_BY_IP.clear()


def _ip_retry_after(ip: str, now: Optional[float] = None) -> Optional[int]:
    """Return seconds to wait if this IP exceeded its hourly registration cap."""
    cap = max(1, _env_int("GENIO_REGISTER_MAX_PER_HOUR", 30))
    window = 3600.0
    ts = time.time() if now is None else float(now)
    with _REG_LOCK:
        hits = [t for t in _REG_BY_IP.get(ip, []) if ts - t < window]
        if len(hits) >= cap:
            _REG_BY_IP[ip] = hits
            return max(1, int(window - (ts - hits[0])) + 1)
        hits.append(ts)
        _REG_BY_IP[ip] = hits[-cap:]
    return None


def _public_order(order: Dict[str, Any]) -> Dict[str, Any]:
    keys = (
        "id", "ref", "plan", "amount_tnd", "status", "payment_method",
        "payment_ref", "note", "created_at", "activated_at", "expires_at",
    )
    out = {k: order.get(k) for k in keys if k in order}
    if "account_email" in order:
        out["account_email"] = order["account_email"]
    return out


def _account_view(acc: Dict[str, Any], quota: Dict[str, Any],
                  active_keys: Optional[int] = None) -> Dict[str, Any]:
    view = {
        "id": acc["id"],
        "email": acc.get("email"),
        "role": acc.get("role", "user"),
        "blocked": bool(acc.get("blocked") or 0),
        "created_at": acc.get("created_at"),
        "plan": quota.get("plan", "free"),
        "plan_expires_at": quota.get("plan_expires_at"),
    }
    if acc.get("last_login_at") is not None:
        view["last_login_at"] = acc["last_login_at"]
    if active_keys is not None:
        view["active_keys"] = active_keys
    return view


async def _safe_send_plan_email(email: Optional[str], plan: str,
                                expires_at: Optional[float]) -> Dict[str, Any]:
    if not email or expires_at is None:
        return {"delivered": False, "transport": "none"}
    try:
        subject, text, html = plan_activated_email(email, plan, float(expires_at))
        info = await asyncio.to_thread(send_mail, email, subject, text, html)
        return {"delivered": bool(info.get("delivered")),
                "transport": info.get("transport", "")}
    except Exception as exc:  # SMTP outage must not roll back an approval
        logger.warning("plan activation email failed: %s", type(exc).__name__)
        return {"delivered": False, "transport": "error"}


async def _notify_admins_new_order(order: Dict[str, Any], account_email: str) -> None:
    """Best-effort admin notification (outbox in dev, SMTP when configured)."""
    try:
        subject, text, html = new_order_admin_email(order, account_email)
    except Exception:
        return
    for addr in sorted(admin_emails()):
        try:
            await asyncio.to_thread(send_mail, addr, subject, text, html)
        except Exception as exc:
            logger.warning("admin order notification failed: %s", type(exc).__name__)


def register_account_routes(app, require_key, require_admin) -> None:
    """Attach all account/billing/admin routes to ``app``."""

    # ------------------------------------------------------------------ #
    # Public: register (email -> API key emailed once)
    # ------------------------------------------------------------------ #
    @app.post("/api/v1/auth/register")
    async def auth_register(payload: Dict[str, Any], request: Request) -> Dict[str, Any]:
        email = normalize_email(payload.get("email"))
        if not valid_email(email):
            raise HTTPException(status_code=400,
                                detail="الإيميل موش صحيح — اكتب إيميل صالح.")
        ip = request.client.host if request.client else "?"
        retry = _ip_retry_after(ip)
        if retry is not None:
            raise HTTPException(
                status_code=429,
                detail="برشا طلبات إنشاء مفاتيح من نفس العنوان — عاود جرّب من بعد.",
                headers={"Retry-After": str(retry)},
            )
        store = get_account_store()
        cooldown = max(0.0, _env_float("GENIO_REGISTER_COOLDOWN_SECONDS", 90.0))
        try:
            existing = await asyncio.to_thread(store.find_account_by_email, email)
            if existing is not None and cooldown > 0:
                last_key = await asyncio.to_thread(
                    store.latest_active_key_created_at, int(existing["id"]))
                if last_key is not None and (time.time() - float(last_key)) < cooldown:
                    wait = int(cooldown - (time.time() - float(last_key))) + 1
                    raise HTTPException(
                        status_code=429,
                        detail=f"طلب واحد يكفي — المفتاح تبعث من {wait} ثانية. "
                               "شوف الإيميل متاعك (Inbox/Spam).",
                        headers={"Retry-After": str(wait)},
                    )
            account = await asyncio.to_thread(store.get_or_create_account, email)
            raw_key, key_row = await asyncio.to_thread(
                store.create_api_key, int(account["id"]))
        except HTTPException:
            raise
        except Exception as exc:
            logger.error("register store failure: %s", type(exc).__name__)
            raise HTTPException(status_code=500,
                                detail="تعذّر تسجيل الحساب توّة — عاود جرّب.")
        plans = plans_public()
        subject, text, html = api_key_email(
            email, raw_key, str(account["role"]), plans)
        try:
            mail = await asyncio.to_thread(send_mail, email, subject, text, html)
            delivery = str(mail.get("transport") or "outbox")
        except Exception as exc:
            # SMTP failed: never leave an unusable key behind.
            logger.warning("register mail delivery failed: %s", type(exc).__name__)
            try:
                await asyncio.to_thread(store.delete_api_key, int(key_row["id"]))
            except Exception:
                pass
            raise HTTPException(
                status_code=503,
                detail="تعذّر بعث الإيميل توّة — عاود جرّب من بعد ولا كلّم الأدمين.",
            )
        if delivery == "smtp":
            message = "بعثنالك المفتاح على الإيميل — شوف الـ Inbox ولا Spam."
        else:
            message = (
                "تسجّل حسابك والمفتاح تصنع، لكن بعث الإيميل الآلي موش مضبوط توّة "
                "(outbox محلي). الأدمين لازم يوصّللك المفتاح يدويًا — تواصل معاه."
            )
        return {
            "ok": True,
            "email": email,
            "role": account["role"],
            "delivery": delivery,
            "smtp_configured": smtp_configured(),
            "key_prefix": key_row["prefix"],
            "daily_limit": free_daily_limit(),
            "message": message,
        }

    # ------------------------------------------------------------------ #
    # Public: plans & pricing
    # ------------------------------------------------------------------ #
    @app.get("/api/v1/billing/plans")
    async def billing_plans() -> Dict[str, Any]:
        return {
            "ok": True,
            "plans": plans_public(),
            "currency": "TND",
            "payment_mode": "manual_admin_validation",
            "note": "الدفع يتأكّد يدويًا من عند الأدمين (D17 / تحويل بنكي / نقدًا).",
        }

    # ------------------------------------------------------------------ #
    # Authenticated: own account / quota
    # ------------------------------------------------------------------ #
    @app.get("/api/v1/account/me")
    async def account_me(principal: Principal = Depends(require_key)) -> Dict[str, Any]:
        plans = plans_public()
        store = get_account_store()
        if principal.account_id is None:
            quota = {
                "unlimited": True, "plan": "admin", "used": 0,
                "limit": None, "remaining": None, "day": "",
                "resets_at": None, "plan_expires_at": None,
            }
            return {
                "ok": True,
                "account": None,
                "principal": principal.public(),
                "quota": quota,
                "capabilities": list(principal.capabilities),
                "plans": plans,
                "smtp_configured": smtp_configured(),
            }
        try:
            account = await asyncio.to_thread(store.get_account, int(principal.account_id))
            if account is None:
                raise HTTPException(status_code=404, detail="account not found")
            quota = await asyncio.to_thread(store.get_quota, int(principal.account_id))
            active_keys = await asyncio.to_thread(
                store.active_key_count, int(principal.account_id))
        except HTTPException:
            raise
        except Exception as exc:
            logger.error("account/me failure: %s", type(exc).__name__)
            raise HTTPException(status_code=500, detail="account lookup failed")
        return {
            "ok": True,
            "account": _account_view(account, quota, active_keys),
            "principal": principal.public(),
            "quota": quota,
            "capabilities": list(principal.capabilities),
            "plans": plans,
            "smtp_configured": smtp_configured(),
        }

    # ------------------------------------------------------------------ #
    # Authenticated: billing orders (manual admin validation)
    # ------------------------------------------------------------------ #
    @app.get("/api/v1/billing/orders")
    async def billing_list_orders(
            principal: Principal = Depends(require_key)) -> Dict[str, Any]:
        if principal.account_id is None:
            return {"ok": True, "orders": [], "payment_mode": "manual_admin_validation"}
        store = get_account_store()
        try:
            orders = await asyncio.to_thread(
                store.list_orders, int(principal.account_id), None, 50)
        except Exception as exc:
            logger.error("billing list failure: %s", type(exc).__name__)
            raise HTTPException(status_code=500, detail="orders lookup failed")
        return {
            "ok": True,
            "orders": [_public_order(o) for o in orders],
            "payment_mode": "manual_admin_validation",
            "plans": plans_public(),
        }

    @app.post("/api/v1/billing/orders")
    async def billing_create_order(
            payload: Dict[str, Any],
            principal: Principal = Depends(require_key)) -> Dict[str, Any]:
        if principal.account_id is None:
            raise HTTPException(
                status_code=400,
                detail="المفتاح الرئيسي ما عندوش حساب اشتراك — استعمل حساب بالإيميل.",
            )
        plan = str(payload.get("plan") or "").strip().lower()
        if plan not in ("day", "month"):
            raise HTTPException(
                status_code=400,
                detail="الخطة لازم تكون 'day' (يومي) ولا 'month' (شهري).",
            )
        method = str(payload.get("payment_method") or "").strip().lower() or None
        if method is not None and method not in ("d17", "bank_transfer", "cash", "other"):
            raise HTTPException(
                status_code=400,
                detail="طريقة الدفع لازم تكون d17 / bank_transfer / cash / other.",
            )
        note = str(payload.get("note") or "").strip()[:200] or None
        store = get_account_store()
        try:
            order = await asyncio.to_thread(
                store.create_order, int(principal.account_id), plan, method,
                None, note)
            account = await asyncio.to_thread(store.get_account, int(principal.account_id))
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        except Exception as exc:
            logger.error("billing create failure: %s", type(exc).__name__)
            raise HTTPException(status_code=500, detail="order creation failed")
        if account is not None:
            await _notify_admins_new_order(order, str(account.get("email") or ""))
        amount = float(order.get("amount_tnd", plan_price_tnd(plan)))
        return {
            "ok": True,
            "order": _public_order(order),
            "instructions": {
                "mode": "manual_admin_validation",
                "reference": order["ref"],
                "amount_tnd": amount,
                "message": (
                    f"طلبك تسجّل بالمرجع {order['ref']} ({amount:g} د.ت). "
                    "خلّص D17 / تحويل بنكي / نقدًا وعطي المرجع للأدمين — "
                    "الاشتراك يتفعّل من بعد ما يأكّد الدفع."
                ),
            },
        }

    # ------------------------------------------------------------------ #
    # Admin: accounts
    # ------------------------------------------------------------------ #
    @app.get("/api/v1/admin/accounts")
    async def admin_accounts(
            q: str = Query(default=""),
            limit: int = Query(default=200),
            _: Principal = Depends(require_admin)) -> Dict[str, Any]:
        store = get_account_store()
        try:
            accounts = await asyncio.to_thread(store.list_accounts, q, limit)
        except Exception as exc:
            logger.error("admin accounts failure: %s", type(exc).__name__)
            raise HTTPException(status_code=500, detail="accounts lookup failed")
        return {"ok": True, "accounts": accounts}

    @app.post("/api/v1/admin/accounts/{account_id}/plan")
    async def admin_set_plan(
            account_id: int,
            payload: Dict[str, Any],
            _: Principal = Depends(require_admin)) -> Dict[str, Any]:
        plan = str(payload.get("plan") or "").strip().lower()
        store = get_account_store()
        try:
            acc = await asyncio.to_thread(store.set_plan, int(account_id), plan)
            quota = await asyncio.to_thread(store.get_quota, int(account_id))
        except KeyError:
            raise HTTPException(status_code=404, detail="account not found")
        except ValueError as exc:
            raise HTTPException(status_code=400, detail=str(exc))
        return {
            "ok": True,
            "account": _account_view(acc, quota),
            "quota": quota,
        }

    @app.post("/api/v1/admin/accounts/{account_id}/block")
    async def admin_block_account(
            account_id: int,
            payload: Dict[str, Any],
            _: Principal = Depends(require_admin)) -> Dict[str, Any]:
        blocked = bool(payload.get("blocked", True))
        store = get_account_store()
        try:
            acc = await asyncio.to_thread(store.set_blocked, int(account_id), blocked)
            quota = await asyncio.to_thread(store.get_quota, int(account_id))
        except KeyError:
            raise HTTPException(status_code=404, detail="account not found")
        return {"ok": True, "account": _account_view(acc, quota), "quota": quota}

    @app.post("/api/v1/admin/accounts/{account_id}/keys")
    async def admin_issue_key(
            account_id: int,
            _: Principal = Depends(require_admin)) -> Dict[str, Any]:
        """Issue a fresh key for an account.

        * SMTP configured → key is emailed, never returned over HTTP.
        * SMTP absent → the key is returned ONCE to the admin for manual
          delivery (no email transport available on this host).
        """
        store = get_account_store()
        acc = await asyncio.to_thread(store.get_account, int(account_id))
        if acc is None:
            raise HTTPException(status_code=404, detail="account not found")
        role = "admin" if acc.get("role") == "admin" else "user"
        raw, key_row = await asyncio.to_thread(store.create_api_key, int(account_id))
        if smtp_configured():
            subject, text, html = api_key_email(
                acc["email"], raw, role, plans_public())
            try:
                mail = await asyncio.to_thread(send_mail, acc["email"], subject, text, html)
            except Exception as exc:
                logger.warning("admin key email failed: %s", type(exc).__name__)
                try:
                    await asyncio.to_thread(store.delete_api_key, int(key_row["id"]))
                except Exception:
                    pass
                raise HTTPException(
                    status_code=503,
                    detail="تعذّر بعث الإيميل — المفتاح ما تسجّلش.",
                )
            return {
                "ok": True,
                "delivery": mail.get("transport", "smtp"),
                "key_prefix": key_row["prefix"],
                "email": acc["email"],
            }
        return {
            "ok": True,
            "delivery": "manual",
            "key_prefix": key_row["prefix"],
            "email": acc["email"],
            "api_key": raw,
            "warning": (
                "SMTP موش مضبوط — المفتاح يظهر هنا مرة واحدة فقط. "
                "سلّمه لصاحبه يدويًا وما تخزّنوش في نص ولا log."
            ),
        }

    # ------------------------------------------------------------------ #
    # Admin: orders
    # ------------------------------------------------------------------ #
    @app.get("/api/v1/admin/orders")
    async def admin_orders(
            status: str = Query(default=""),
            _: Principal = Depends(require_admin)) -> Dict[str, Any]:
        st = status.strip().lower()
        if st and st not in ("pending", "active", "rejected"):
            raise HTTPException(status_code=400, detail="invalid status filter")
        store = get_account_store()
        try:
            orders = await asyncio.to_thread(store.list_orders, None, st or None, 200)
        except Exception as exc:
            logger.error("admin orders failure: %s", type(exc).__name__)
            raise HTTPException(status_code=500, detail="orders lookup failed")
        return {"ok": True, "orders": orders}

    @app.post("/api/v1/admin/orders/{ref}/approve")
    async def admin_approve_order(
            ref: str,
            payload: Optional[Dict[str, Any]] = None,
            _: Principal = Depends(require_admin)) -> Dict[str, Any]:
        body = payload or {}
        store = get_account_store()
        try:
            res = await asyncio.to_thread(
                store.approve_order, ref, body.get("payment_ref"))
        except KeyError:
            raise HTTPException(status_code=404, detail="order not found")
        except ValueError as exc:
            raise HTTPException(status_code=409, detail=str(exc))
        order = res["order"]
        acc = res["account"]
        quota = await asyncio.to_thread(store.get_quota, int(acc["id"]))
        mail = await _safe_send_plan_email(
            acc.get("email"), str(order.get("plan")), order.get("expires_at"))
        return {
            "ok": True,
            "order": _public_order(order),
            "account": _account_view(acc, quota),
            "quota": quota,
            "email": mail,
        }

    @app.post("/api/v1/admin/orders/{ref}/reject")
    async def admin_reject_order(
            ref: str,
            payload: Optional[Dict[str, Any]] = None,
            _: Principal = Depends(require_admin)) -> Dict[str, Any]:
        body = payload or {}
        note = body.get("note")
        store = get_account_store()
        try:
            order = await asyncio.to_thread(store.reject_order, ref, note)
        except KeyError:
            raise HTTPException(status_code=404, detail="order not found")
        except ValueError as exc:
            raise HTTPException(status_code=409, detail=str(exc))
        return {"ok": True, "order": _public_order(order)}
