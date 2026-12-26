"""Member accounts, emailed API keys, roles, quota and subscriptions.

Covers the additive layer on top of the master ``GENIO_API_KEY``:
* registration by email -> hashed key + outbox/spool delivery
* admin emails (azmi.hitech@gmail.com / azmi@hitech.tn) => role admin
* member role => chat/content tools only, 10 messages/day free
* plans day (1 TND / 24h) & month (20 TND / 30 days), manual admin approval
* token minting bound to the member key (no privilege escalation)
"""
from __future__ import annotations

import hashlib
import re
import sqlite3
import stat
import sys
import time

sys.path.insert(0, "/data/ai_tools/genio")

import pytest
from fastapi.testclient import TestClient

import genio_server.server.main as main
from genio_server.server import account_routes, account_store, auth_tokens
from genio_server.server.principals import Principal, USER_ALLOWED_TOOLS

MASTER = "test-master-key"
KEY_RE = re.compile(r"gk_[0-9a-f]{10}_[A-Za-z0-9_\-]{20,}")


class FakeAgentLoop:
    instances = []

    def __init__(self, **kwargs):
        self.kwargs = kwargs
        self.model = "fake-model"
        FakeAgentLoop.instances.append(self)

    async def run(self, text):
        yield {"type": "thought", "text": "fake-thought"}
        yield {"type": "answer", "text": f"echo: {text}"}


@pytest.fixture()
def env(tmp_path, monkeypatch):
    monkeypatch.setenv("GENIO_ACCOUNTS_DB", str(tmp_path / "accounts.db"))
    monkeypatch.setenv("GENIO_MAIL_OUTBOX_DIR", str(tmp_path / "outbox"))
    monkeypatch.setenv("GENIO_API_KEY", MASTER)
    monkeypatch.setenv("GENIO_ADMIN_EMAILS", "azmi.hitech@gmail.com,azmi@hitech.tn")
    monkeypatch.setenv("GENIO_REGISTER_COOLDOWN_SECONDS", "0")
    monkeypatch.setenv("GENIO_REGISTER_MAX_PER_HOUR", "10000")
    monkeypatch.setenv("GENIO_RATE_LIMIT_RPS", "1000")
    monkeypatch.setenv("GENIO_RATE_LIMIT_BURST", "1000")
    monkeypatch.delenv("GENIO_SMTP_HOST", raising=False)
    monkeypatch.delenv("GENIO_FREE_DAILY_MESSAGES", raising=False)
    monkeypatch.delenv("GENIO_PLAN_DAY_HOURS", raising=False)
    monkeypatch.delenv("GENIO_PLAN_MONTH_DAYS", raising=False)
    account_store.reset_account_stores()
    account_routes.reset_register_throttle()
    FakeAgentLoop.instances = []
    monkeypatch.setattr(main, "API_KEY", MASTER)
    monkeypatch.setattr(main, "AgentLoop", FakeAgentLoop)
    with TestClient(main.app) as client:
        yield client, tmp_path
    account_store.reset_account_stores()
    account_routes.reset_register_throttle()


def _register(client, email):
    return client.post("/api/v1/auth/register", json={"email": email})


def _outbox_keys(tmp_path, email):
    out = tmp_path / "outbox"
    keys = []
    if not out.exists():
        return keys
    for f in sorted(out.glob("*.txt")):
        txt = f.read_text(encoding="utf-8")
        if f"To: {email}\n" in txt:
            keys.append((f, KEY_RE.findall(txt)))
    return keys


def _register_and_key(client, tmp_path, email):
    r = _register(client, email)
    assert r.status_code == 200, r.text
    assert KEY_RE.search(r.text) is None  # raw key never in HTTP response
    found = _outbox_keys(tmp_path, email)
    assert found, f"no outbox mail for {email}"
    key = found[-1][1][-1]
    return r.json(), key


def _ws_prompt(ws, text, sid=None):
    msg = {"action": "prompt", "text": text}
    if sid:
        msg["session_id"] = sid
    ws.send_json(msg)
    events = []
    while True:
        ev = ws.receive_json()
        events.append(ev)
        if ev.get("type") in ("answer", "error") and ev.get("code") != "forbidden":
            # `answer`/`error` terminate a prompt turn (busy errors too)
            if ev.get("type") == "error" and ev.get("message") == "agent is already busy":
                time.sleep(0.03)
                ws.send_json(msg)
                events = []
                continue
            return events


def _ws_key(client, key):
    from contextlib import contextmanager

    @contextmanager
    def _cm():
        with client.websocket_connect(f"/ws/agent?key={key}") as ws:
            yield ws

    return _cm()


# --------------------------------------------------------------------------- #
# Registration & delivery
# --------------------------------------------------------------------------- #
def test_register_creates_hashed_key_and_spools_mail(env):
    client, tmp_path = env
    doc, raw = _register_and_key(client, tmp_path, "member1@example.com")
    assert doc["ok"] is True
    assert doc["role"] == "user"
    assert doc["delivery"] == "outbox"
    assert doc["smtp_configured"] is False
    assert doc["key_prefix"].startswith("gk_")
    assert doc["key_prefix"] in raw
    rid = doc["key_prefix"].split("_")[1]
    assert raw.startswith(f"gk_{rid}_")

    # outbox file is 0600, key is inside, raw key is NOT in the database file
    f, keys = _outbox_keys(tmp_path, "member1@example.com")[0]
    assert stat.S_IMODE(f.stat().st_mode) == 0o600
    assert raw in keys
    db_bytes = (tmp_path / "accounts.db").read_bytes()
    assert raw.encode() not in db_bytes
    db = sqlite3.connect(str(tmp_path / "accounts.db"))
    db.row_factory = sqlite3.Row
    row = db.execute("SELECT * FROM api_keys").fetchone()
    assert row["key_hash"] == hashlib.sha256(raw.encode()).hexdigest()
    assert row["prefix"] == doc["key_prefix"]
    db.close()


def test_register_validation_and_cooldown(env, monkeypatch):
    client, _ = env
    assert client.post("/api/v1/auth/register", json={}).status_code == 400
    assert client.post("/api/v1/auth/register",
                       json={"email": "not-an-email"}).status_code == 400
    assert client.post("/api/v1/auth/register",
                       json={"email": "a@b"}).status_code == 400
    monkeypatch.setenv("GENIO_REGISTER_COOLDOWN_SECONDS", "90")
    r1 = _register(client, "cool@example.com")
    assert r1.status_code == 200
    r2 = _register(client, "cool@example.com")
    assert r2.status_code == 429
    assert int(r2.headers.get("Retry-After", "0")) >= 1


def test_register_ip_throttle(env, monkeypatch):
    client, _ = env
    monkeypatch.setenv("GENIO_REGISTER_MAX_PER_HOUR", "1")
    account_routes.reset_register_throttle()
    assert _register(client, "ip1@example.com").status_code == 200
    r = _register(client, "ip2@example.com")
    assert r.status_code == 429


def test_register_mail_failure_deletes_key(env, monkeypatch):
    client, tmp_path = env
    boom = {"fail": True}

    def fake_send(*a, **k):
        if boom["fail"]:
            raise RuntimeError("smtp down")
        return {"delivered": True, "transport": "smtp"}

    monkeypatch.setattr(account_routes, "send_mail", fake_send)
    r = _register(client, "fail@example.com")
    assert r.status_code == 503
    assert "gk_" not in r.text
    store = account_store.get_account_store()
    acc = store.find_account_by_email("fail@example.com")
    assert store.active_key_count(int(acc["id"])) == 0
    # retry succeeds once SMTP is back (key had been deleted -> cooldown clear)
    boom["fail"] = False
    r2 = _register(client, "fail@example.com")
    assert r2.status_code == 200
    assert r2.json()["delivery"] == "smtp"
    assert "Inbox" in r2.json()["message"]
    assert KEY_RE.search(r2.text) is None


def test_register_smtp_configured_flag(env, tmp_path, monkeypatch):
    client, _ = env
    monkeypatch.setenv("GENIO_SMTP_HOST", "smtp.example.tn")
    monkeypatch.setattr(account_routes, "send_mail",
                        lambda *a, **k: {"delivered": True, "transport": "smtp"})
    r = _register(client, "smtp@example.com")
    assert r.status_code == 200
    doc = r.json()
    assert doc["delivery"] == "smtp"
    assert doc["smtp_configured"] is True
    assert "الإيميل" in doc["message"]
    assert not _outbox_keys(tmp_path, "smtp@example.com")


# --------------------------------------------------------------------------- #
# Roles & admin emails
# --------------------------------------------------------------------------- #
def test_admin_emails_get_admin_role_and_unlimited_quota(env):
    client, tmp_path = env
    for addr in ("azmi.hitech@gmail.com", "azmi@hitech.tn"):
        doc, key = _register_and_key(client, tmp_path, addr)
        assert doc["role"] == "admin"
        me = client.get("/api/v1/account/me", headers={"X-API-Key": key}).json()
        assert me["account"]["role"] == "admin"
        assert me["quota"]["unlimited"] is True
        assert me["capabilities"] == ["*"]
        store = account_store.get_account_store()
        acc_id = me["account"]["id"]
        for _ in range(20):
            q = store.consume_message(acc_id)
            assert q["allowed"] is True and q["unlimited"] is True


def test_admin_emails_env_override(env, monkeypatch):
    client, tmp_path = env
    monkeypatch.setenv("GENIO_ADMIN_EMAILS", "boss@example.tn")
    doc, _ = _register_and_key(client, tmp_path, "boss@example.tn")
    assert doc["role"] == "admin"
    doc2, _ = _register_and_key(client, tmp_path, "azmi.hitech@gmail.com")
    assert doc2["role"] == "user"


def test_member_me_quota_and_plans(env):
    client, tmp_path = env
    _, key = _register_and_key(client, tmp_path, "member@example.com")
    me = client.get("/api/v1/account/me", headers={"X-API-Key": key}).json()
    assert me["principal"]["kind"] == "api_key"
    assert me["principal"]["email"] == "member@example.com"
    assert me["account"]["role"] == "user"
    assert me["account"]["active_keys"] == 1
    assert me["quota"] == {
        **me["quota"],
        "unlimited": False, "plan": "free", "limit": 10, "used": 0,
        "remaining": 10,
    }
    assert me["capabilities"] == ["chat", "media"]
    assert me["plans"]["day"]["price_tnd"] == 1.0
    assert me["plans"]["month"]["price_tnd"] == 20.0
    # master key -> admin without account
    me_master = client.get("/api/v1/account/me",
                           headers={"X-API-Key": MASTER}).json()
    assert me_master["principal"]["kind"] == "master"
    assert me_master["quota"]["unlimited"] is True
    assert me_master["account"] is None


# --------------------------------------------------------------------------- #
# Permissions (HTTP + WS)
# --------------------------------------------------------------------------- #
def test_member_cannot_admin_or_actuate(env):
    client, tmp_path = env
    _, key = _register_and_key(client, tmp_path, "user@example.com")
    h = {"X-API-Key": key}
    assert client.post("/api/v1/safety", json={"action": "arm"},
                       headers=h).status_code == 403
    assert client.get("/api/v1/admin/accounts", headers=h).status_code == 403
    assert client.get("/api/v1/admin/orders", headers=h).status_code == 403
    assert client.post("/api/v1/admin/orders/GEN-X/approve",
                       json={}, headers=h).status_code == 403
    assert client.get("/api/v1/status", headers=h).status_code == 200
    assert client.get("/api/v1/safety", headers=h).status_code == 200
    # master key still admin
    hh = {"X-API-Key": MASTER}
    assert client.get("/api/v1/admin/accounts", headers=hh).status_code == 200
    assert client.post("/api/v1/safety", json={"action": "arm"},
                       headers=hh).status_code == 200


def test_ws_member_forbidden_actions_and_admin_exec(env, monkeypatch):
    client, tmp_path = env
    _, key = _register_and_key(client, tmp_path, "wsuser@example.com")
    with _ws_key(client, key) as ws:
        for action, extra in (("exec", {"command": "id"}),
                              ("screenshot", {}),
                              ("kill", {}),
                              ("rearm", {}),
                              ("screen_stream", {"active": True})):
            ws.send_json({"action": action, **extra})
            ev = ws.receive_json()
            assert ev["type"] == "error", (action, ev)
            assert ev.get("code") == "forbidden", (action, ev)
    # admin (master) can exec
    called = {}

    def fake_invoke(tool, command, sid):
        called.update(tool=tool, command=command)
        return {"tool": tool, "stdout": "ok", "returncode": 0}

    monkeypatch.setattr(main, "invoke_tool", fake_invoke)
    with _ws_key(client, MASTER) as ws:
        ws.send_json({"action": "exec", "command": "echo hi"})
        assert ws.receive_json()["type"] == "tool_call"
        res = ws.receive_json()
        assert res["type"] == "tool_result"
        assert called == {"tool": "bash", "command": "echo hi"}


def test_agent_loop_allowlist_unit():
    from genio_server.core.agent_loop import AgentLoop
    a = AgentLoop(allowed_tools=("social_post",))
    assert a._tool_allowed("social_post") is True
    assert a._tool_allowed("bash") is False
    assert a._tool_allowed("browser") is False
    assert "MEMBER ACCOUNT POLICY" in a.system_prompt
    admin = AgentLoop()
    assert admin.allowed_tools is None
    assert admin._tool_allowed("bash") is True


# --------------------------------------------------------------------------- #
# Quota & WS flow
# --------------------------------------------------------------------------- #
def test_member_quota_10_per_day_ws(env):
    client, tmp_path = env
    doc, key = _register_and_key(client, tmp_path, "quota@example.com")
    with _ws_key(client, key) as ws:
        for i in range(10):
            events = _ws_prompt(ws, f"hello {i}", sid="s-quota")
            assert any(e.get("type") == "answer" for e in events), (i, events)
            time.sleep(0.02)
        # member run received the allowlist
        assert all(inst.kwargs.get("allowed_tools") == USER_ALLOWED_TOOLS
                   for inst in FakeAgentLoop.instances)
        n_before = len(FakeAgentLoop.instances)
        events = _ws_prompt(ws, "one too many")
        err = [e for e in events if e.get("type") == "error"][0]
        assert err["code"] == "quota_exceeded"
        assert "10" in err["message"]
        assert "1" in err["message"] and "20" in err["message"]  # prices hint
        assert err["quota"]["used"] == 10
        assert err["quota"]["remaining"] == 0
        assert len(FakeAgentLoop.instances) == n_before  # never ran the agent
    me = client.get("/api/v1/account/me", headers={"X-API-Key": key}).json()
    assert me["quota"]["used"] == 10
    assert me["quota"]["remaining"] == 0
    # admin member is never limited (unlimited quota, no allowed_tools restriction)
    _, admin_key = _register_and_key(client, tmp_path, "azmi.hitech@gmail.com")
    FakeAgentLoop.instances = []
    with _ws_key(client, admin_key) as ws:
        for i in range(3):
            events = _ws_prompt(ws, f"admin {i}")
            assert any(e.get("type") == "answer" for e in events), events
            time.sleep(0.02)
    assert all("allowed_tools" not in inst.kwargs
               for inst in FakeAgentLoop.instances)


def test_quota_day_reset_and_plan_expiry_store(tmp_path):
    store = account_store.AccountStore(tmp_path / "q.db")
    acc = store.get_or_create_account("reset@example.com")
    day1 = 1_800_000_000.0  # fixed timestamp
    for _ in range(10):
        q = store.consume_message(acc["id"], now=day1)
        assert q["allowed"] is True
    q11 = store.consume_message(acc["id"], now=day1)
    assert q11["allowed"] is False and q11["reason"] == "daily_limit"
    q_next = store.consume_message(acc["id"], now=day1 + 86400)
    assert q_next["allowed"] is True and q_next["used"] == 1
    assert q_next["remaining"] == 9
    # plan expiry downgrades back to free
    day_acc = store.set_plan(acc["id"], "day", now=day1)
    assert day_acc["plan"] == "day"
    q_plan = store.consume_message(acc["id"], now=day1 + 3600)
    assert q_plan["allowed"] is True and q_plan["unlimited"] is True
    q_after = store.consume_message(acc["id"], now=day1 + 25 * 3600)
    assert q_after["unlimited"] is False and q_after["plan"] == "free"
    assert q_after["limit"] == 10


# --------------------------------------------------------------------------- #
# Token binding (no privilege escalation)
# --------------------------------------------------------------------------- #
def test_member_token_is_bound_to_key(env):
    client, tmp_path = env
    _, key = _register_and_key(client, tmp_path, "token@example.com")
    r = client.post("/api/v1/auth/token", headers={"X-API-Key": key})
    assert r.status_code == 200
    tok = r.json()["token"]
    assert tok.startswith("gsk_") and r.json()["role"] == "user"
    assert auth_tokens.verify_token(tok) is True
    info = auth_tokens.verify_token_info(tok)
    assert info and info["kind"] == "key" and info["key_id"] > 0
    h = {"Authorization": f"Bearer {tok}"}
    me = client.get("/api/v1/account/me", headers=h).json()
    assert me["principal"]["email"] == "token@example.com"
    assert me["principal"]["kind"] == "api_key"
    # member Bearer cannot reach admin routes (would be master if unbound)
    assert client.get("/api/v1/admin/accounts", headers=h).status_code == 403
    assert client.post("/api/v1/auth/token",
                       headers={"Authorization": "Bearer gsk_1_deadbeef"}).status_code == 401
    # forged key-id token (valid HMAC for a non-existent key) rejected
    fake_tok, _ = auth_tokens.mint_token_for(999999)
    assert client.get("/api/v1/account/me",
                      headers={"Authorization": f"Bearer {fake_tok}"}).status_code == 401
    # revoked/blocked account invalidates its token immediately
    acc_id = me["account"]["id"]
    r = client.post(f"/api/v1/admin/accounts/{acc_id}/block",
                    json={"blocked": True}, headers={"X-API-Key": MASTER})
    assert r.status_code == 200
    assert client.get("/api/v1/account/me", headers=h).status_code == 401
    # master key token is still admin
    mt = client.post("/api/v1/auth/token", headers={"X-API-Key": MASTER}).json()["token"]
    assert client.get("/api/v1/admin/accounts",
                      headers={"Authorization": f"Bearer {mt}"}).status_code == 200


# --------------------------------------------------------------------------- #
# Billing / orders / admin validation
# --------------------------------------------------------------------------- #
def test_billing_order_approve_and_reject_flow(env):
    client, tmp_path = env
    _, key = _register_and_key(client, tmp_path, "sub@example.com")
    h = {"X-API-Key": key}
    # plans are public
    plans = client.get("/api/v1/billing/plans").json()
    assert plans["plans"]["day"]["price_tnd"] == 1.0
    assert plans["plans"]["month"]["price_tnd"] == 20.0
    assert plans["payment_mode"] == "manual_admin_validation"
    # master key has no member account -> cannot order
    assert client.post("/api/v1/billing/orders", json={"plan": "day"},
                       headers={"X-API-Key": MASTER}).status_code == 400
    assert client.post("/api/v1/billing/orders", json={"plan": "week"},
                       headers=h).status_code == 400
    assert client.post("/api/v1/billing/orders",
                       json={"plan": "day", "payment_method": "bitcoin"},
                       headers=h).status_code == 400
    r1 = client.post("/api/v1/billing/orders",
                     json={"plan": "day", "payment_method": "d17"},
                     headers=h)
    assert r1.status_code == 200
    o1 = r1.json()["order"]
    assert o1["status"] == "pending" and o1["amount_tnd"] == 1.0
    assert o1["ref"].startswith("GEN-")
    assert o1["ref"] in r1.json()["instructions"]["message"]
    # pending reuse within the hour
    r1b = client.post("/api/v1/billing/orders", json={"plan": "day"}, headers=h)
    assert r1b.json()["order"]["ref"] == o1["ref"]
    o2 = client.post("/api/v1/billing/orders", json={"plan": "month"},
                     headers=h).json()["order"]
    assert o2["amount_tnd"] == 20.0

    mine = client.get("/api/v1/billing/orders", headers=h).json()["orders"]
    assert {o["ref"] for o in mine} == {o1["ref"], o2["ref"]}
    # admin notification outbox sent to admin emails
    assert _outbox_keys(tmp_path, "azmi.hitech@gmail.com")
    assert _outbox_keys(tmp_path, "azmi@hitech.tn")

    ah = {"X-API-Key": MASTER}
    pending = client.get("/api/v1/admin/orders?status=pending", headers=ah).json()["orders"]
    assert {o["ref"] for o in pending} == {o1["ref"], o2["ref"]}
    # member cannot approve
    assert client.post(f"/api/v1/admin/orders/{o1['ref']}/approve",
                       json={}, headers=h).status_code == 403
    # approve day
    ap = client.post(f"/api/v1/admin/orders/{o1['ref']}/approve",
                     json={"payment_ref": "D17-777"}, headers=ah)
    assert ap.status_code == 200, ap.text
    doc = ap.json()
    assert doc["order"]["status"] == "active"
    assert doc["order"]["payment_ref"] == "D17-777"
    assert doc["account"]["plan"] == "day"
    assert doc["quota"]["unlimited"] is True
    assert doc["quota"]["plan"] == "day"
    span = doc["order"]["expires_at"] - doc["order"]["activated_at"]
    assert abs(span - 86400) < 5
    assert doc["email"]["transport"] == "outbox"
    assert _outbox_keys(tmp_path, "sub@example.com")
    # re-approve is a conflict
    assert client.post(f"/api/v1/admin/orders/{o1['ref']}/approve",
                       json={}, headers=ah).status_code == 409
    # member now unlimited
    me = client.get("/api/v1/account/me", headers=h).json()
    assert me["quota"]["unlimited"] is True
    assert me["account"]["plan"] == "day"
    # reject month order
    rj = client.post(f"/api/v1/admin/orders/{o2['ref']}/reject",
                     json={"note": "pas de paiement"}, headers=ah)
    assert rj.status_code == 200
    assert rj.json()["order"]["status"] == "rejected"
    assert rj.json()["order"]["note"] == "pas de paiement"
    assert client.post(f"/api/v1/admin/orders/{o2['ref']}/reject",
                       json={}, headers=ah).status_code == 409
    assert client.post("/api/v1/admin/orders/GEN-NOPE/approve",
                       json={}, headers=ah).status_code == 404
    # new month order then approve -> month extends current expiry
    o3 = client.post("/api/v1/billing/orders", json={"plan": "month"},
                     headers=h).json()["order"]
    ap3 = client.post(f"/api/v1/admin/orders/{o3['ref']}/approve",
                      json={}, headers=ah).json()
    assert ap3["quota"]["plan"] == "month"
    assert ap3["quota"]["unlimited"] is True
    assert ap3["order"]["expires_at"] > doc["order"]["expires_at"] + 29 * 86400


def test_admin_accounts_plan_block_and_issue_key(env):
    client, tmp_path = env
    ah = {"X-API-Key": MASTER}
    _, _ = _register_and_key(client, tmp_path, "managed@example.com")
    accts = client.get("/api/v1/admin/accounts?q=managed@example.com",
                       headers=ah).json()["accounts"]
    assert len(accts) == 1
    acc = accts[0]
    acc_id = acc["id"]
    assert acc["quota"]["limit"] == 10
    assert acc["active_keys"] == 1
    # issue a fresh key with SMTP absent -> returned once (manual delivery)
    r = client.post(f"/api/v1/admin/accounts/{acc_id}/keys", headers=ah)
    assert r.status_code == 200
    doc = r.json()
    assert doc["delivery"] == "manual"
    new_key = doc["api_key"]
    assert new_key.startswith("gk_")
    assert client.get("/api/v1/account/me",
                      headers={"X-API-Key": new_key}).status_code == 200
    # admin sets plan directly
    r = client.post(f"/api/v1/admin/accounts/{acc_id}/plan",
                    json={"plan": "day"}, headers=ah)
    assert r.status_code == 200 and r.json()["quota"]["unlimited"] is True
    assert client.post(f"/api/v1/admin/accounts/{acc_id}/plan",
                       json={"plan": "bogus"}, headers=ah).status_code == 400
    assert client.post("/api/v1/admin/accounts/99999/plan",
                       json={"plan": "day"}, headers=ah).status_code == 404
    # block revokes every active key and denies access
    r = client.post(f"/api/v1/admin/accounts/{acc_id}/block",
                    json={"blocked": True}, headers=ah)
    assert r.status_code == 200 and r.json()["account"]["blocked"] is True
    assert client.get("/api/v1/account/me",
                      headers={"X-API-Key": new_key}).status_code == 401
    blk = client.get("/api/v1/admin/accounts?q=managed@example.com",
                     headers=ah).json()["accounts"][0]
    assert blk["active_keys"] == 0
    # unblock then issue another key
    assert client.post(f"/api/v1/admin/accounts/{acc_id}/block",
                       json={"blocked": False}, headers=ah).status_code == 200
    r2 = client.post(f"/api/v1/admin/accounts/{acc_id}/keys", headers=ah).json()
    assert client.get("/api/v1/account/me",
                      headers={"X-API-Key": r2["api_key"]}).status_code == 200
    # free plan via admin restores the 10/day limit
    r3 = client.post(f"/api/v1/admin/accounts/{acc_id}/plan",
                     json={"plan": "free"}, headers=ah).json()
    assert r3["quota"]["unlimited"] is False and r3["quota"]["limit"] == 10


def test_admin_issue_key_sends_email_when_smtp_configured(env, monkeypatch):
    client, tmp_path = env
    ah = {"X-API-Key": MASTER}
    monkeypatch.setenv("GENIO_SMTP_HOST", "smtp.example.tn")
    sent = {}

    def fake_send(to, subject, text, html=None):
        sent.update(to=to, text=text)
        return {"delivered": True, "transport": "smtp"}

    monkeypatch.setattr(account_routes, "send_mail", fake_send)
    acc = account_store.get_account_store().get_or_create_account("mailkey@example.com")
    r = client.post(f"/api/v1/admin/accounts/{acc['id']}/keys", headers=ah)
    assert r.status_code == 200
    doc = r.json()
    assert doc["delivery"] == "smtp"
    assert "api_key" not in doc
    assert sent["to"] == "mailkey@example.com"
    key = KEY_RE.findall(sent["text"])[-1]
    assert doc["key_prefix"] in key
    assert client.get("/api/v1/account/me",
                      headers={"X-API-Key": key}).status_code == 200


# --------------------------------------------------------------------------- #
# Session ownership isolation for members
# --------------------------------------------------------------------------- #
def test_member_session_isolation(env):
    client, tmp_path = env
    _, key_a = _register_and_key(client, tmp_path, "alice@example.com")
    _, key_b = _register_and_key(client, tmp_path, "bob@example.com")
    with _ws_key(client, key_a) as ws:
        events = _ws_prompt(ws, "hi", sid="sess-shared-1")
        assert any(e.get("type") == "answer" for e in events)
    time.sleep(0.05)
    # Alice can query her session (404 if not persisted yet, never 403)
    assert client.get("/api/v1/sessions/sess-shared-1",
                      headers={"X-API-Key": key_a}).status_code in (200, 404)
    assert client.get("/api/v1/executions/sess-shared-1",
                      headers={"X-API-Key": key_a}).status_code == 200
    # Bob is refused on every session-scoped endpoint and WS actions
    assert client.get("/api/v1/sessions/sess-shared-1",
                      headers={"X-API-Key": key_b}).status_code == 403
    assert client.get("/api/v1/executions/sess-shared-1",
                      headers={"X-API-Key": key_b}).status_code == 403
    n_before = len(FakeAgentLoop.instances)
    with _ws_key(client, key_b) as ws:
        ws.send_json({"action": "prompt", "text": "sneak", "session_id": "sess-shared-1"})
        ev = ws.receive_json()
        assert ev["type"] == "error"
        assert ev["message"] == "session belongs to another account"
        ws.send_json({"action": "resume", "session_id": "sess-shared-1"})
        ev = ws.receive_json()
        assert ev["type"] == "error"
        assert ev["message"] == "session belongs to another account"
    assert len(FakeAgentLoop.instances) == n_before
    # admin (master) has no restriction
    assert client.get("/api/v1/sessions/sess-shared-1",
                      headers={"X-API-Key": MASTER}).status_code in (200, 404)


# --------------------------------------------------------------------------- #
# Unit: principal resolution & auth_tokens binding
# --------------------------------------------------------------------------- #
def test_principal_from_credential_and_token_shapes(env):
    client, tmp_path = env
    _, key = _register_and_key(client, tmp_path, "unit@example.com")
    p = main._principal_from_credential(key)
    assert isinstance(p, Principal) and p.role == "user"
    assert p.email == "unit@example.com" and p.account_id and p.key_id
    pm = main._principal_from_credential(MASTER)
    assert pm is not None and pm.kind == "master" and pm.is_admin
    tok, ttl = auth_tokens.mint_token_for(p.key_id)
    assert ttl > 0
    pk = main._principal_from_credential(f"Bearer {tok}")
    assert pk is not None and pk.email == "unit@example.com" and pk.role == "user"
    assert main._principal_from_credential("Bearer gsk_1_deadbeef") is None
    assert main._principal_from_credential("gk_bad_key") is None
    assert main._authorized(MASTER) is True
    assert main._authorized(key) is True
    assert main._authorized("wrong") is False


if __name__ == "__main__":
    raise SystemExit(pytest.main([__file__, "-q"]))
