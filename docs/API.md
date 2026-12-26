# API — référence (implémentation)

Base : `http://127.0.0.1:8000` (+ tunnel même-origine en prod).
Auth : `X-API-Key` ou `Authorization: Bearer <15min>` (`POST /api/v1/auth/token`
avec clé) ; ouvert si `API_KEY` vide (dev assumé). WS `/ws/agent` : header,
`?token=` (Bearer, préféré), `?key=` legacy. Rate-limit IP (20rps/40burst,
429), corps 10MB max (413), erreurs assainies (pas de traceback/chemins).

Comptes membres (couche additive, rétro-compatible avec la clé maîtresse) :
- Clé maîtresse `GENIO_API_KEY` → rôle `admin`, toutes permissions, quota illimité.
- Compte créé par `POST /api/v1/auth/register` avec un email → clé membre
  `gk_<prefix>_<secret>` envoyée **une seule fois** par email (SMTP ou, si
  `GENIO_SMTP_HOST` est vide, outbox locale `state/mail_outbox/*.txt` 0600).
  Seuls le préfixe et le SHA-256 sont stockés dans `state/accounts.db`.
- Emails admin par défaut (`GENIO_ADMIN_EMAILS`) : `azmi.hitech@gmail.com`,
  `azmi@hitech.tn` → rôle `admin`. Tout autre email → rôle `user` :
  chat + création de contenu, quota `GENIO_FREE_DAILY_MESSAGES=10` messages/jour
  (jour local `Africa/Tunis`, compté sur l'action WS `prompt`). Actions WS
  admin-only (`screenshot`, `screen_stream`, `kill`, `rearm`, `exec`) et routes
  `/api/v1/admin/*` + `POST /api/v1/safety` renvoient 403/`forbidden` pour un membre.
- Abonnements : `day` = 1 TND / 24 h, `month` = 20 TND / 30 jours (prix/durées
  surchargeables par env). Pas de passerelle de paiement : le membre crée une
  commande (statut `pending`), un admin la valide (`approve`) ou la refuse
  (`reject`) ; l'approbation active le plan et envoie un email de confirmation.
- Un Bearer éphémère émis avec une clé membre est **lié à cette clé**
  (`gsk_<exp>_<key_id>_<hmac>`) : il ne donne jamais les droits admin, et la
  révocation/blocage du compte l'invalide immédiatement. Un Bearer émis avec la
  clé maîtresse reste admin.
- Sessions : un compte membre ne peut lire/continuer que ses propres sessions
  (`/api/v1/sessions/{sid}`, `/api/v1/executions/{sid}` → 403 sinon).

Routes : `GET /` `/health` `/health/{liveness,readiness,metrics}`
`GET /api/v1/status|safety|telemetry(SSE)|system/telemetry|sessions/{sid}`
`POST /api/v1/safety|auth/token|analytics|motion/record|voice/transcribe`
`GET /api/v1/motion/recommend` `GET /api/v1/executions/{sid}`
`POST /api/v1/auth/register` (public, email → clé envoyée par email)
`GET /api/v1/billing/plans` (public) — tarifs `day`/`month`
`GET /api/v1/account/me` — rôle, quota restant, plan, capacités
`GET|POST /api/v1/billing/orders` — mes commandes / demander un abonnement
`GET /api/v1/admin/accounts` — liste des comptes (filtre `?q=`)
`POST /api/v1/admin/accounts/{id}/plan|block|keys` — plan, blocage (révoque les
clés), émission d'une nouvelle clé (email si SMTP, sinon renvoyée une fois à
l'admin pour remise manuelle)
`GET /api/v1/admin/orders` — commandes (`?status=pending|active|rejected`)
`POST /api/v1/admin/orders/{ref}/approve|reject` — validation manuelle
`WS /ws/agent` (prompt/kill/rearm/resume/approve/screenshot/screen_stream/
attach/voice_wav/exec). Voix : `:5050/synthesize|health` (localhost, sans auth).

Conventions : JSON partout, `request_id` écho `X-Request-ID`, events WS
`{type, ...}` (`thought/answer/tool_call/tool_result/capability.requested/
action_confirmation_required/error/stats`).
Tests : `tests/test_api_security.py`, `tests/test_observability.py`,
`tests/test_oauth_login.py`, `tests/test_accounts_auth.py`.

Mise en production (SMTP, paiement manuel, moteur média, signatures, Docker) :
[docs/PRODUCTION_SETUP.md](PRODUCTION_SETUP.md).
