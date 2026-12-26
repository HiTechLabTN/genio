# Guide de mise en production — Genio v5.1

Ce guide liste les prérequis **externes** qui ne peuvent pas être fournis par le
dépôt (SMTP, paiement, signature mobile/Windows, registre Docker) et la marche à
suivre exacte pour les activer sans casser les services locaux existants.

> Règle d'or : aucun secret (clé API, mot de passe SMTP, keystore, clé privée de
> signature, jeton GHCR) ne doit être écrit dans le dépôt, un fichier suivi par
> git, une image Docker, un log ou un message de commit. Utilisez les variables
> d'environnement systemd (`chmod 600`) ou les secrets GitHub Actions.

## 1. État vérifié au 26/12/2026

- Backend FastAPI : `:8000` (`genio.service`, uvicorn), auth API/WS active.
- PWA + portail : `:8098` (`genio-web.service`, Vite preview), `genio.hitech.tn`.
- Ollama local : `:11434` / routeur `:11435`, cloud désactivé par défaut.
- Comptes SQLite : `state/accounts.db` (clés hachées SHA-256 uniquement).
- Outbox email de repli : `state/mail_outbox/` (`0700`, fichiers `.txt` `0600`,
  ignorée par git).
- `GENIO_ENV=prod` impose `GENIO_API_KEY` non vide au démarrage.

## 2. SMTP — envoi réel des clés API et notifications

### 2.1 Comportement actuel

Sans `GENIO_SMTP_HOST`, aucun e-mail ne part sur Internet : les clés et
notifications sont écrites dans `state/mail_outbox/` et l'UI l'indique
explicitement. L'admin peut aussi émettre une clé via
`POST /api/v1/admin/accounts/{id}/keys` (affichée une seule fois si SMTP est
absent).

### 2.2 Variables

```bash
GENIO_SMTP_HOST=smtp.example.tn
GENIO_SMTP_PORT=587
GENIO_SMTP_SECURITY=starttls      # starttls | ssl | none (relais local uniquement)
GENIO_SMTP_USER=no-reply@example.tn
GENIO_SMTP_PASSWORD=<mot_de_passe_application>
GENIO_SMTP_FROM="Genio <no-reply@example.tn>"
GENIO_SMTP_TIMEOUT=15
GENIO_PUBLIC_URL=https://genio.hitech.tn/app
GENIO_MAIL_OUTBOX_DIR=state/mail_outbox
```

- Port `587` → `starttls` (défaut) ; port `465` → `ssl` ; `none` réservé à un
  relais interne de confiance.
- `GENIO_SMTP_FROM` doit être un expéditeur autorisé par le fournisseur.
- Le mot de passe ne doit jamais être affiché : `systemctl show`/logs ne doivent
  pas contenir la valeur.

### 2.3 Drop-in systemd (sans écrire le secret dans git)

```bash
sudo install -d -m 755 /etc/systemd/system/genio.service.d
sudo tee /etc/systemd/system/genio.service.d/smtp.conf >/dev/null <<'EOF'
[Service]
Environment=GENIO_SMTP_HOST=smtp.example.tn
Environment=GENIO_SMTP_PORT=587
Environment=GENIO_SMTP_SECURITY=starttls
Environment=GENIO_SMTP_USER=no-reply@example.tn
Environment=GENIO_SMTP_PASSWORD=<A_REMPLACER>
Environment=GENIO_SMTP_FROM=Genio <no-reply@example.tn>
Environment=GENIO_PUBLIC_URL=https://genio.hitech.tn/app
EOF
sudo chmod 600 /etc/systemd/system/genio.service.d/smtp.conf
sudo systemctl daemon-reload
sudo systemctl restart genio.service
```

### 2.4 DNS anti-spam

Configurer chez le registrar/zone DNS : **SPF** (`v=spf1 include:... ~all`),
**DKIM** (clé fournie par le MTA), **DMARC** (`v=DMARC1; p=quarantine; rua=...`).
Sans ces enregistrements, les clés partiront en spam et le support explose.

### 2.5 Vérification

1. `FREE_LIMIT` et prix visibles via `GET /api/v1/billing/plans`.
2. S'inscrire avec une adresse de test :
   `curl -s -X POST https://genio.hitech.tn/api/v1/auth/register -H 'Content-Type: application/json' -d '{"email":"test@example.tn"}'`
   → réponse avec `delivery: "smtp"` (pas de clé brute dans la réponse HTTP).
3. Vérifier la réception, les en-têtes SPF/DKIM/DMARC, et que le fichier
   `state/mail_outbox/` ne reçoit rien pour cet envoi.
4. En cas d'échec SMTP, l'API renvoie une erreur honnête ; ne jamais basculer
   silencieusement vers un succès. Pour tester le repli, vider
   `GENIO_SMTP_HOST` et vérifier les permissions `0700/0600`.

## 3. Paiement et validation des abonnements

### 3.1 Flux actuel (manuel, assumé)

- Gratuit : 10 messages/jour (fuseau `Africa/Tunis`, `GENIO_FREE_DAILY_MESSAGES`).
- Journalier : 1 TND / 24 h (`GENIO_PLAN_DAY_PRICE_TND`, `GENIO_PLAN_DAY_HOURS`).
- Mensuel : 20 TND / 30 jours (`GENIO_PLAN_MONTH_PRICE_TND`, `GENIO_PLAN_MONTH_DAYS`).
- Le membre crée une commande (`POST /api/v1/billing/orders`,
  `payment_method` ∈ `d17 | bank_transfer | cash | other`, statut `pending`).
- Aucune carte bancaire n'est collectée. L'admin valide ou refuse depuis
  l'onglet « Admin » de l'AccountPanel, ou via
  `POST /api/v1/admin/orders/{ref}/approve` / `reject`.
- L'approbation active le plan immédiatement et envoie (SMTP) l'e-mail de
  confirmation.

### 3.2 Checklist opérationnelle D17 / virement / espèces

1. Définir les coordonnées de paiement hors application (RIB/D17) et former les
   admins à vérifier le reçu avant `approve`.
2. Ne jamais approuver sans référence ou vérification du compte destinataire ;
   consigner `payment_ref` dans l'approbation.
3. En cas de remboursement/litige, refuser la commande ou rétrograder le plan
   via `POST /api/v1/admin/accounts/{id}/plan` (`free|day|month`).
4. Surveiller `GET /api/v1/admin/orders?status=pending` (ou l'UI admin).

### 3.3 Passage à une passerelle automatique (plus tard)

Prérequis avant d'activer un PSP (Konnect/Flouci/D17 API, Stripe, etc.) :

- [ ] Webhook signé (HMAC + timestamp + anti-replay), vérifié côté serveur.
- [ ] Idempotence par `order.ref` / `provider_event_id` (table d'événements).
- [ ] Aucune donnée de carte ne transite ni n'est stockée par Genio.
- [ ] Mapping montant/devise → plan validé côté serveur (jamais depuis le client).
- [ ] Réconciliation quotidienne + journal d'audit + alertes d'échec.
- [ ] Procédure de remboursement et de rétrogradation.
- [ ] Tests de non-régression : une commande `pending` ne donne jamais accès
      avant confirmation signée.

## 4. Moteur média (création de contenu)

### 4.1 Ce qui existe réellement

Le rôle membre autorise le chat + les outils d'une allowlist
(`USER_ALLOWED_TOOLS`, par défaut `("social_post",)`), avec quota 10 msg/jour.
Il n'y a **pas** de moteur génératif média dédié (image/vidéo) dans le backend :
ne pas promettre « génération vidéo/image » dans la landing ou le support.

### 4.2 Étendre l'allowlist

L'allowlist est une constante de code dans
`genio_server/server/principals.py` (`USER_ALLOWED_TOOLS = ("social_post",)`),
pas une variable d'environnement. Pour ajouter un outil média :

```python
USER_ALLOWED_TOOLS: Tuple[str, ...] = ("social_post", "media_render")
```

- Ajouter l'outil au registre de capacités et écrire des tests : un membre peut
  l'appeler, un membre ne peut toujours pas appeler les actions admin, un
  compte bloqué est refusé.
- Chaque outil doit respecter les limites d'upload (magic bytes, 50 Mo/session,
  TTL 1 h, `0600`) et les quotas journaliers.
- Les opérations lourdes doivent rester hors sandbox fail-closed ou dans un
  conteneur dédié avec quotas CPU/RAM et sortie réseau contrôlée.
- Si un moteur média externe (ComfyUI, ffmpeg, TTS) est branché : vérifier
  l'isolation réseau, la taille des sorties, la rétention et les droits
  d'accès aux fichiers générés.

## 5. Desktop Linux / Windows

### 5.1 Linux (AppImage + DEB)

- Construit localement : `cd genio_client && npm run electron:build:linux`
  (ou artefact de release déjà publié).
- Vérifier SHA-256 avant diffusion ; ne pas signer avec une clé de test.
- L'AppImage/DEB ne contient aucun secret : contrôle
  `grep -R "GENIO_API_KEY\|gk_"` dans les sources empaquetées et vérifier que
  `.genio_api_key`, `state/accounts.db` et `.env` ne sont pas inclus.

### 5.2 Windows (EXE NSIS)

- Le build Windows nécessite `windows-latest` (GitHub Actions,
  `.github/workflows/release-binaries.yml`) ou une machine Windows avec
  `npm run electron:build:win` ; `wine` absent sur le serveur local.
- L'artefact produit sans certificat est **non signé** : le déclarer comme tel
  (SmartScreen peut alerter). Pour signer, ajouter un certificat de signature de
  code (EV/OV) et les secrets correspondants dans le workflow, sans jamais
  committer le certificat ni son mot de passe.
- Ne pas présenter un EXE non signé comme « signé » ; la landing reflète l'état
  réel des artefacts publiés.

## 6. Android (APK/AAB)

Variables/secrets GitHub requis (déjà attendus par les workflows) :

- `ANDROID_KEYSTORE_BASE64` : keystore release encodé base64.
- `ANDROID_KEYSTORE_PASSWORD` : mot de passe du keystore.
- `ANDROID_KEY_ALIAS` : alias de la clé (défaut `genio`).

Génération hors dépôt (une seule fois, sauvegarde chiffrée) :

```bash
keytool -genkeypair -v -keystore ~/genio-release.keystore -alias genio \
  -keyalg RSA -keysize 4096 -validity 10000
base64 -w0 ~/genio-release.keystore   # à stocker dans GitHub Secrets, jamais dans git
```

- Les workflows refusent explicitement de signer avec une clé debug et
  n'utilisent pas de keystore par défaut (`genio2026` supprimé).
- Vérification après build : `apksigner verify --print-certs <apk>` et
  `zipalign -c -v 4 <apk>`.
- Le certificat de signature doit être conservé : sans lui, aucune mise à jour
  de l'application publiée sur le Play Store n'est possible.
- Ne pas committer `*.keystore`, `*.jks`, `keystore.properties`,
  `android/app/build/outputs/` ni les outputs de signature.

## 7. Tauri / updater signé

- `TAURI_SIGNING_PRIVATE_KEY` et `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` existent
  déjà comme secrets GitHub ; la clé publique correspondante est dans
  `genio_client/src-tauri/tauri.conf.json` (`plugins.updater.pubkey`).
- L'endpoint de mise à jour lit
  `releases/latest/download/latest.json` : publier `latest.json` (et les
  signatures `.sig`) dans la release pour activer les mises à jour.
- Ne jamais imprimer la clé privée ; en cas de compromission, générer une
  nouvelle paire de clés et publier une version de transition signée avec
  l'ancienne clé.

## 8. Docker / GHCR

- Image : `ghcr.io/hitechlabtn/genio:<version>` (Dockerfile.web, port 8080,
  utilisateur non-root uid 10001, HEALTHCHECK `/health`, aucun secret dans
  l'image).
- Build local :

```bash
docker build -f Dockerfile.web -t ghcr.io/hitechlabtn/genio:5.1.0 .
docker tag ghcr.io/hitechlabtn/genio:5.1.0 ghcr.io/hitechlabtn/genio:latest
printf '%s' "$GHCR_TOKEN" | docker login ghcr.io -u HiTechTN --password-stdin
docker push ghcr.io/hitechlabtn/genio:5.1.0
docker push ghcr.io/hitechlabtn/genio:latest
```

- Si le push échoue avec `denied: permission_denied: read_package`, vérifier :
  1. la visibilité du package (`Public`/`Internal`) et l'accès du dépôt dans
     `Package settings → Manage Actions access` ;
  2. le scope `write:packages` du jeton / la permission `packages: write` du
     workflow (`GITHUB_TOKEN`).
- Le workflow `docker-publish.yml` pousse sur `main` (`latest` + branche + sha) ;
  pour un tag de version, publier explicitement l'image `5.1.0` et vérifier le
  digest (`docker inspect --format='{{index .RepoDigests 0}}'`).

## 9. Sauvegardes, rotation et incidents

- **Sauvegarde SQLite** : `sqlite3 state/accounts.db ".backup '/backup/accounts-$(date +%F).db'"`
  (pas un `cp` à chaud), permissions `0600`, rétention chiffrée.
- **Rotation de clé membre** : `POST /api/v1/admin/accounts/{id}/keys` (max 5
  clés actives, au-delà les plus anciennes sont révoquées). Blocage =
  révocation immédiate de toutes les clés (`POST .../block`).
- **Clé maîtresse** : rotation dans le drop-in systemd + redémarrage
  `genio.service`, puis vérification 401 sans clé / 200 avec la nouvelle clé.
- **Outbox** : purger `state/mail_outbox/` après remise des clés (fichiers
  `0600`) ; ne jamais copier un fichier d'outbox dans le dépôt.
- **Kill switch** : `POST /api/v1/safety` avec `{"action":"kill"}` (admin), ou
  événement WS `kill`. Vérifier ensuite `GET /api/v1/safety`.

## 10. Checklist go-live v5.1

- [ ] `pytest tests/ -q` : 0 échec ; `ruff check` propre.
- [ ] `npx tsc --noEmit`, `npx vitest run`, `npm run build`,
      `node scripts/check-budgets.mjs`, `node scripts/gen-product-data.mjs --check`.
- [ ] `curl -s https://genio.hitech.tn/api/v1/status` : 401 sans clé, 200 avec clé.
- [ ] Landing `/` et `/app` : sections comptes, quotas/abonnements, rôles et
      matrice plateformes exactes ; bundle contient la nouvelle UI trilingue.
- [ ] SMTP testé (SPF/DKIM/DMARC) ou outbox purgée/documentée.
- [ ] Commande test `pending` → `approve` admin → quota illimité → `reject`
      testé ; aucune régression sur le quota gratuit 10/jour.
- [ ] Membre : `exec`, `screenshot`, `/api/v1/admin/*` → 403/`forbidden` ;
      isolation des sessions vérifiée.
- [ ] Archives/sha256/BOM (SBOM) publiés et vérifiés ; image Docker `5.1.0`
      publiée avec digest ; limite Windows/Android/macOS déclarée honnêtement.
