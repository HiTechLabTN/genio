"""Outbound email delivery for API keys and subscription notices.

Transport selection:
* ``GENIO_SMTP_HOST`` set → real SMTP delivery (SSL on 465, STARTTLS on 587
  by default, or ``GENIO_SMTP_SECURITY=none`` for a local relay).
* Otherwise → a private local outbox file (``state/mail_outbox/``, mode 600)
  so the key is never returned over HTTP in production. Configure SMTP to
  deliver real emails to members.

Env: ``GENIO_SMTP_HOST``, ``GENIO_SMTP_PORT``, ``GENIO_SMTP_USER``,
``GENIO_SMTP_PASSWORD``, ``GENIO_SMTP_FROM``, ``GENIO_SMTP_SECURITY``
(starttls|ssl|none), ``GENIO_SMTP_TIMEOUT`` (s), ``GENIO_MAIL_OUTBOX_DIR``,
``GENIO_PUBLIC_URL``.

The raw API key is only ever placed inside the email body (never logged).
"""
from __future__ import annotations

import html
import os
import re
import smtplib
import ssl
import time
from email.message import EmailMessage
from email.utils import formatdate, make_msgid
from pathlib import Path
from typing import Any, Dict, Optional

DEFAULT_OUTBOX_DIR = Path(__file__).resolve().parents[2] / "state" / "mail_outbox"


def _env(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip()


def public_url() -> str:
    return _env("GENIO_PUBLIC_URL", "https://genio.hitech.tn/app").rstrip("/")


def smtp_config() -> Optional[Dict[str, Any]]:
    host = _env("GENIO_SMTP_HOST")
    if not host:
        return None
    security = (_env("GENIO_SMTP_SECURITY") or "").lower()
    if not security:
        security = "ssl" if _env("GENIO_SMTP_PORT") == "465" else "starttls"
    port_raw = _env("GENIO_SMTP_PORT") or ("465" if security == "ssl" else "587" if security == "starttls" else "25")
    try:
        port = int(port_raw)
    except ValueError:
        port = 465 if security == "ssl" else 587
    try:
        timeout = float(_env("GENIO_SMTP_TIMEOUT") or "15")
    except ValueError:
        timeout = 15.0
    sender = _env("GENIO_SMTP_FROM") or _env("GENIO_SMTP_USER") or "no-reply@hitech.tn"
    return {
        "host": host,
        "port": port,
        "user": _env("GENIO_SMTP_USER"),
        "password": os.getenv("GENIO_SMTP_PASSWORD", ""),
        "from": sender,
        "security": security,
        "timeout": timeout,
    }


def smtp_configured() -> bool:
    return smtp_config() is not None


def outbox_dir() -> Path:
    raw = _env("GENIO_MAIL_OUTBOX_DIR")
    return Path(raw) if raw else DEFAULT_OUTBOX_DIR


def _outbox_write(to: str, subject: str, message: EmailMessage,
                  text_body: Optional[str] = None) -> Path:
    """Write a human-readable 0600 spool file (plain text body, raw key
    visible for the operator when SMTP is not configured)."""
    d = outbox_dir()
    d.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(d, 0o700)
    except OSError:
        pass
    safe_to = re.sub(r"[^a-z0-9._@-]+", "_", to.lower())[:80]
    ts = time.time()
    path = d / f"{int(ts)}_{int(ts * 1000) % 1000:03d}_{safe_to}.txt"
    if text_body is not None:
        data = (
            f"From: {message.get('From', '')}\n"
            f"To: {to}\n"
            f"Subject: {subject}\n"
            f"Date: {message.get('Date', '')}\n"
            f"Message-ID: {message.get('Message-ID', '')}\n"
            "X-Genio-Transport: outbox (SMTP not configured)\n\n"
            f"{text_body}\n"
        )
    else:
        data = message.as_string()
    flags = os.O_WRONLY | os.O_CREAT | os.O_EXCL
    fd = os.open(str(path), flags, 0o600)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(data)
    finally:
        try:
            os.chmod(path, 0o600)
        except OSError:
            pass
    return path


def send_mail(to: str, subject: str, text_body: str, html_body: Optional[str] = None) -> Dict[str, Any]:
    """Send (or spool) one email. Raises on SMTP failure so callers can act."""
    cfg = smtp_config()
    msg = EmailMessage()
    msg["From"] = (cfg or {}).get("from", "no-reply@hitech.tn")
    msg["To"] = to
    msg["Subject"] = subject
    msg["Date"] = formatdate(localtime=True)
    msg["Message-ID"] = make_msgid(domain="genio.hitech.tn")
    msg.set_content(text_body)
    if html_body:
        msg.add_alternative(html_body, subtype="html")
    if cfg is None:
        path = _outbox_write(to, subject, msg, text_body=text_body)
        return {"delivered": False, "transport": "outbox", "outbox_file": str(path)}
    context = ssl.create_default_context()
    if cfg["security"] == "ssl":
        client: smtplib.SMTP = smtplib.SMTP_SSL(
            cfg["host"], cfg["port"], timeout=cfg["timeout"], context=context)
    else:
        client = smtplib.SMTP(cfg["host"], cfg["port"], timeout=cfg["timeout"])
    try:
        client.ehlo()
        if cfg["security"] == "starttls":
            client.starttls(context=context)
            client.ehlo()
        if cfg["user"]:
            client.login(cfg["user"], cfg["password"])
        client.send_message(msg)
    finally:
        try:
            client.quit()
        except Exception:
            try:
                client.close()
            except Exception:
                pass
    return {"delivered": True, "transport": "smtp"}


# --------------------------------------------------------------------------- #
# Templates (Tunisian derja RTL + technical terms FR/EN)
# --------------------------------------------------------------------------- #
def _html_wrap(title: str, body_html: str) -> str:
    return (
        "<!doctype html><html><body style=\"margin:0;padding:24px;background:#020b1e;"
        "font-family:Arial,Helvetica,sans-serif;color:#e2e8f0;\">"
        "<div dir=\"rtl\" style=\"max-width:560px;margin:0 auto;background:#0b1428;"
        "border:1px solid #1e293b;border-radius:16px;padding:24px;line-height:1.8;\">"
        f"<h1 style=\"margin:0 0 12px;font-size:20px;color:#22d3ee;\">{html.escape(title)}</h1>"
        f"{body_html}"
        "<p style=\"margin-top:20px;font-size:12px;color:#64748b;\">"
        "Genio · HiTech Lab TN · هذا الإيميل آلي، ما تصيفطش عليه معلومات حسّاسة."
        "</p></div></body></html>"
    )


def api_key_email(email: str, raw_key: str, role: str,
                  plans: Optional[Dict[str, Any]] = None) -> tuple[str, str, str]:
    plans = plans or {}
    day_price = (plans.get("day") or {}).get("price_tnd", 1.0)
    month_price = (plans.get("month") or {}).get("price_tnd", 20.0)
    free_limit = (plans.get("free") or {}).get("daily_messages", 10)
    is_admin = role == "admin"
    role_line = (
        "أدمين — عندك كل الصلاحيات (تحكّم كامل في السيرفر والأدوات، بلا حدود)."
        if is_admin else
        f"عضو — دردشة وإنشاء المحتوى/الوسائط، مع {free_limit} رسائل مجانية في اليوم."
    )
    pricing = (
        "" if is_admin else (
            f"\nالاشتراكات الاختيارية (بلا حدود):\n"
            f"  • يومي: {day_price:g} د.ت / 24 ساعة\n"
            f"  • شهري: {month_price:g} د.ت / 30 يوم\n"
            "  تنجّم تطلب الاشتراك من داخل التطبيق (زرّ الحساب فوق).\n"
        )
    )
    url = public_url()
    subject = "🔑 مفتاح Genio متاعك"
    text = (
        "عسلامة،\n\n"
        f"تسجّل طلب مفتاح API جديد لـ Genio بالإيميل: {email}\n\n"
        "المفتاح متاعك (ما تشاركو مع حتّى حد، وما تصيفطوش في URL ولا groupe):\n\n"
        f"    {raw_key}\n\n"
        f"صلاحيتك: {role_line}\n"
        f"{pricing}\n"
        f"كيفاش تدخل: افتح {url} وحطّ المفتاح في KeyGate.\n"
        "المفتاح يتخزّن مشفّر (SHA-256) عندنا، وهذا الإيميل هو الوحيد اللي فيه النسخة الأصلية.\n\n"
        "إذا ما طلبتش المفتاح، تجاهل الإيميل وتواصل مع الأدمين.\n"
    )
    key_html = html.escape(raw_key)
    body = (
        f"<p>عسلامة،</p>"
        f"<p>تسجّل طلب مفتاح API جديد لـ <strong>Genio</strong> بالإيميل: "
        f"<span dir=\"ltr\">{html.escape(email)}</span></p>"
        "<p>المفتاح متاعك — ما تشاركو مع حتّى حد، وما تصيفطوش في URL ولا groupe:</p>"
        "<div dir=\"ltr\" style=\"background:#020617;border:1px solid #334155;"
        "border-radius:10px;padding:12px;font-family:monospace;font-size:13px;"
        "word-break:break-all;color:#67e8f9;\">"
        f"{key_html}</div>"
        f"<p style=\"margin-top:16px;\"><strong>صلاحيتك:</strong> {html.escape(role_line)}</p>"
        + (
            "" if is_admin else
            "<p style=\"color:#94a3b8;font-size:13px;\">"
            f"اشتراكات اختيارية بلا حدود: <strong>{day_price:g} د.ت/يوم</strong> · "
            f"<strong>{month_price:g} د.ت/شهر</strong> — من زرّ الحساب داخل التطبيق.</p>"
        )
        + f"<p>كيفاش تدخل: افتح <a href=\"{html.escape(url)}\" style=\"color:#22d3ee;\">"
        f"{html.escape(url)}</a> وحطّ المفتاح في KeyGate.</p>"
        "<p style=\"font-size:12px;color:#64748b;\">المفتاح يتخزّن مشفّر (SHA-256) عندنا، "
        "وهذا الإيميل هو الوحيد اللي فيه النسخة الأصلية. إذا ما طلبتش المفتاح، تجاهلو.</p>"
    )
    return subject, text, _html_wrap("مفتاح Genio متاعك", body)


def plan_activated_email(email: str, plan: str, expires_at: float) -> tuple[str, str, str]:
    label = "يومي (24 ساعة)" if plan == "day" else "شهري (30 يوم)"
    when = time.strftime("%Y-%m-%d %H:%M", time.localtime(expires_at))
    subject = "✅ اشتراك Genio تفعّل"
    text = (
        "عسلامة،\n\n"
        f"اشتراك Genio متاعك تفعّل: {label}.\n"
        f"صالح حتى: {when}\n"
        "توّة تنجّم تخدم بلا حدود على التطبيق: " + public_url() + "\n\n"
        "شكرًا على الثقة — HiTech Lab TN.\n"
    )
    body = (
        f"<p>اشتراك Genio متاعك تفعّل: <strong>{html.escape(label)}</strong>.</p>"
        f"<p>صالح حتى: <span dir=\"ltr\">{html.escape(when)}</span></p>"
        f"<p>توّة تنجّم تخدم بلا حدود: <a href=\"{html.escape(public_url())}\" "
        f"style=\"color:#22d3ee;\">{html.escape(public_url())}</a></p>"
    )
    return subject, text, _html_wrap("اشتراك Genio تفعّل", body)


def new_order_admin_email(order: Dict[str, Any], account_email: str) -> tuple[str, str, str]:
    ref = order.get("ref", "")
    plan = order.get("plan", "")
    amount = order.get("amount_tnd", 0)
    subject = f"طلب اشتراك جديد — {ref}"
    text = (
        "طلب اشتراك جديد في Genio:\n\n"
        f"  الحساب: {account_email}\n"
        f"  الخطة: {plan}\n"
        f"  المبلغ: {amount:g} د.ت\n"
        f"  المرجع: {ref}\n\n"
        "أكّد الدفع من لوحة الحساب (أدمين) ولا من API:\n"
        f"  POST /api/v1/admin/orders/{ref}/approve\n"
    )
    body = (
        f"<p>طلب اشتراك جديد:</p><ul>"
        f"<li>الحساب: <span dir=\"ltr\">{html.escape(account_email)}</span></li>"
        f"<li>الخطة: {html.escape(str(plan))}</li>"
        f"<li>المبلغ: {amount:g} د.ت</li>"
        f"<li>المرجع: <span dir=\"ltr\">{html.escape(str(ref))}</span></li></ul>"
        "<p>أكّد الدفع من لوحة الحساب في التطبيق (أدمين) بعد استلام المبلغ.</p>"
    )
    return subject, text, _html_wrap("طلب اشتراك جديد", body)
