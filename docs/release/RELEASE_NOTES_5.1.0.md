# Release notes — Genio 5.1.0 (Darija-first accounts & subscriptions)

Product version 5.1.0 (minor after v5.0.0).
Components: genio-client 5.1.0 · installer 1.0.0 · IPC v1.0 · API app 1.0.0.

## New

- Multi-user accounts on SQLite (`state/accounts.db`, override
  `GENIO_ACCOUNTS_DB`): keys stored as SHA-256 hashes only, raw `gk_…` keys
  are shown/emailed once and never returned by HTTP afterwards.
- Admin roles for `azmi.hitech@gmail.com` and `azmi@hitech.tn` (all
  permissions); the master `GENIO_API_KEY` stays an unlimited admin.
- Member quota: 10 messages/day (`Africa/Tunis`), enforced atomically at the
  HTTP and WebSocket prompt gates; daily 1 TND/24 h and monthly 20 TND/30 days
  plans with manual admin validation (`d17`, `bank_transfer`, `cash`, `other`).
- Email delivery via SMTP (`GENIO_SMTP_*`) with an honest local outbox
  fallback (`state/mail_outbox/`, directory `0700`, files `0600`); admin key
  issuance endpoint `POST /api/v1/admin/accounts/{id}/keys`.
- Member tool allowlist (`USER_ALLOWED_TOOLS = ("social_post",)`), admin-only
  actions (`exec`, `screenshot`, `screen_stream`, `kill`, `rearm`) refused for
  members, admin routes/`POST /api/v1/safety` protected, per-session isolation
  with `403` on cross-user access.
- Tunisian-derja-first interface (FR/EN selectable, RTL) across KeyGate,
  AccountPanel, CommandCenter and the landing page, with sections for accounts
  and API keys, quotas and subscriptions, and roles/security.
- `docs/PRODUCTION_SETUP.md`: activation guide for SMTP (SPF/DKIM/DMARC),
  manual payments and future gateway prerequisites, media engine allowlist,
  Android/Tauri signing, Docker/GHCR publication, backups and key rotation.

## Changed

- Landing page (`genio.hitech.tn`) documents real quotas (10 messages/day,
  1 TND/24 h, 20 TND/30 days), manual payment validation, admin emails,
  session isolation and member/admin boundaries.
- `docs/API.md`, `docs/SECURITY.md` and `README.md` link the new production
  setup guide and accounts documentation.
- Release tooling (`gen-product-data.mjs`, `sync-portal-docs.mjs`) now reads
  the 5.1.0 release notes and ships the production guide in the portal docs.

## Fixed

- CI/dependency checks stabilized on the v5 branch; frontend budgets green.
- Accounts/auth test coverage added (`tests/test_accounts_auth.py`, 19 tests);
  frontend suite covers language completeness and landing accounts sections.

## Security

- No plaintext API key in the accounts database, HTTP response, logs or git;
  `GENIO_ENV=prod` still refuses to boot without `GENIO_API_KEY`.
- Legacy authentication remains compatible: master `X-API-Key`, 15-minute
  Bearer `gsk_…` tokens and OAuth session cookie keep working.
- Secrets (SMTP password, keystore, Tauri signing key, GHCR token) are only
  read from environment/secrets, never committed.

## Breaking changes — NONE (existing API/WS auth and routes preserved).

## Known limitations

See `KNOWN_LIMITATIONS_5.1.0.md`.
