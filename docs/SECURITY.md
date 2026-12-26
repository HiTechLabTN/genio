# SECURITY — garanties de confinement et politiques

## Garanties (implémentées + testées)

- **Sandbox fail-closed** : strict sans conteneur → `SANDBOX_UNAVAILABLE`
  (125), jamais d'hôte. Quotas : 512m RAM, 256 pids, 2 CPU, FS lecture seule
  sauf `/work` (+`/tmp` tmpfs). Tests : `test_sandbox_security.py`.
- **Bash structuré** : parse shlex + 10 classes BLOCK (privesc, setuid, mkfs,
  dd devices, chmod 777, fork, docker escape/socket, credentials, /proc/sys,
  LD_PRELOAD, traversal, interpreter escape, rm destructif) ; regex en
  défense en profondeur. Tests : `test_bash_security.py`.
- **FS boundary** : autorisation APRÈS realpath (symlink, `..`, /etc/shadow,
  /root/.ssh, docker.sock, devices). Tests : `test_filesystem_security.py`.
- **Computer-use** : kill-switch, rate-limit 0.5s, coords bornées, caps
  (2000ch, 5 touches, scroll ±20). Tests : `test_computer_use_safety.py`.
- **Browser** : anti-SSRF (IP + DNS-rebinding fail-closed), contextes isolés
  par session, contenu `UNTRUSTED_CONTENT`. Tests : `test_browser_isolation.py`.
- **Uploads** : magic bytes (jamais MIME client), quota 50MB/session, TTL 1h,
  0o600. Tests : `test_upload_security.py`.
- **API/WS** : Bearer 15min (HMAC), rate-limit IP, corps 10MB, nonces
  `[0-9a-f]{32}`, erreurs assainies. Tests : `test_api_security.py`.
- **Comptes & clés membres** : clés `gk_<prefix>_<secret>` stockées uniquement
  hachées SHA-256 dans `state/accounts.db` (jamais en clair ni dans une réponse
  HTTP) ; envoi unique par email (SMTP ou outbox locale 0700/0600, gitignorée) ;
  rotation auto au-delà de 5 clés actives ; blocage d'un compte = révocation de
  toutes ses clés. Tests : `test_accounts_auth.py`.
- **Rôles & permissions** : `admin` (clé maîtresse + emails `GENIO_ADMIN_EMAILS`)
  vs `user` (chat + création de contenu, quota 10 messages/jour local
  `Africa/Tunis`, allowlist d'outils agents `social_post`). Routes
  `/api/v1/admin/*` et `POST /api/v1/safety` : 403 pour un membre ; actions WS
  `screenshot`, `screen_stream`, `kill`, `rearm`, `exec` : refus `forbidden`.
  Sessions isolées par compte (403 sinon).
- **Jetons liés** : un Bearer émis avec une clé membre est lié à son `key_id`
  (`gsk_<exp>_<key_id>_<hmac>`) — aucun passage admin possible, invalidation
  immédiate au blocage ; le Bearer de la clé maîtresse reste admin.
  Tests : `test_member_token_is_bound_to_key`.
- **Anti-abus inscription** : throttle par IP (`GENIO_REGISTER_MAX_PER_HOUR=30`),
  cooldown par email (`GENIO_REGISTER_COOLDOWN_SECONDS=90`), validation email.
- **Abonnements** : aucun paiement automatisé ; commande membre (`pending`) +
  validation manuelle admin (`approve`/`reject`), historique et notes conservés.
- **Garde de démarrage** : `GENIO_ENV=prod` ou `GENIO_SECURITY_MODE=strict`
  + `GENIO_API_KEY` vide = refus de démarrage (`RuntimeError`, jamais
  d'ouverture silencieuse). Tests : `tests/test_rc_boot_guard.py`.

## Limites connues (honnêtes)

- Mode `development` (défaut) : sandbox opt-in (`GENIO_SANDBOX_MODE`) ;
  durcissement complet = `GENIO_SECURITY_MODE=strict`.
- `API_KEY` vide = API ouverte (dev assumé ; prod exige clé + Bearer).
- noexec des stagings = montage hôte (non applicable d'ici).
- Modèles `:cloud` via router Ollama local = confiance router (limitation
  connue : pas d'allowlist par modèle à ce stade).
- **SMTP non configuré par défaut** : sans `GENIO_SMTP_*`, aucun email réel
  n'est envoyé — les clés/notifications vont dans l'outbox locale 0600
  (`state/mail_outbox/`) et l'admin doit remettre la clé manuellement
  (`POST /api/v1/admin/accounts/{id}/keys` la renvoie une fois). L'UI
  l'indique honnêtement (pas de faux « email envoyé »).
- **Pas de passerelle de paiement** : les abonnements (1 TND/jour, 20 TND/mois)
  ne sont activés que par validation manuelle admin ; aucune carte bancaire
  n'est collectée par Genio.
- **Pas de moteur de génération média intégré** : la « création multimédia »
  du rôle membre s'appuie sur les outils existants (allowlist
  `USER_ALLOWED_TOOLS` dans `genio_server/server/principals.py`, ex.
  `social_post`) ; l'allowlist est extensible côté code + tests (pas de
  variable d'environnement dédiée à ce jour).
- **Guide de mise en production** : [docs/PRODUCTION_SETUP.md](PRODUCTION_SETUP.md)
  (SMTP, paiement/validation, moteur média, signature Android/Windows,
  Tauri, Docker/GHCR, sauvegardes/rotation).
