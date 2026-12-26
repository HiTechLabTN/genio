# Known limitations — 5.1.0

1. No SMTP credentials ship with the repository; until `GENIO_SMTP_*` is configured, keys and notifications stay in the local `state/mail_outbox/` fallback.
2. No automatic payment gateway yet: subscriptions are validated manually by an admin (`d17`, `bank_transfer`, `cash`, `other`).
3. No dedicated generative media engine: member content creation uses existing allowlisted tools (`USER_ALLOWED_TOOLS`, default `social_post`).
4. Android release signing requires external secrets (`ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`); debug signing is refused.
5. Windows EXE is built by GitHub Actions `windows-latest` and is unsigned unless a code-signing certificate is configured.
6. macOS and iOS builds are unavailable (toolchain and signing absent).
7. Tauri updater artifacts require `TAURI_SIGNING_PRIVATE_KEY*` secrets in GitHub and a published `latest.json`.
8. Docker image publication to GHCR requires package write access (`packages: write` and package settings).
9. Single-host SQLite state: no high-availability or multi-node clustering.
10. No installable Python package (CWD pinned per launch vector).
11. HiTech-OS daemon integration contract is ready, implementation pending OS-side.
12. Offline task execution is not supported (offline shell only for cached routes).
