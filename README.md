<div dir="rtl" align="right">

# جينيو 🇹🇳 <span dir="ltr">Genio</span>

**مساعد ذكي تونسي — يفهم الدارجة، يخطّط، وينفّذ على السيرفر… ومن تليفونك.**

[![CI](https://github.com/HiTechLabTN/genio/actions/workflows/ci.yml/badge.svg)](https://github.com/HiTechLabTN/genio/actions/workflows/ci.yml)
[![Version](https://img.shields.io/badge/version-5.1.0-22d3ee)](https://github.com/HiTechLabTN/genio/releases)
[![License](https://img.shields.io/badge/license-Apache--2.0-34d399)](LICENSE)
[![Modèle](https://img.shields.io/badge/LLM-openfrognano--4b%3A32k-818cf8)](docs/MODEL_ROUTING.md)

🌐 **جرّبو توّة:** https://genio.hitech.tn/app · 🎬 **[شوف الديمو (35 ثانية)](docs/demo/genio-demo.mp4)** · 📚 [التوثيق](#التوثيق)

---

## 🎬 الديمو — 35 ثانية

<a href="docs/demo/genio-demo.mp4"><img src="docs/demo/poster.jpg" alt="Genio — فيديو الديمو" width="860" /></a>

▶️ **[شوف الفيديو كامل (MP4 — 35.2s · 1280×720 · 30fps · H.264/AAC)](docs/demo/genio-demo.mp4)**

<img src="docs/demo/demo-highlight.gif" alt="Genio — Command Center: طلب بالدارجة والجواب" width="720" />

> 🧪 **الأرقام الكل حقيقية** (25 ديسمبر 2026): طلب بالدارجة عبر `https://genio.hitech.tn/app`، جواب كامل في **3.06 ثانية**، **90 tok/s**، `df -h /data` رجّع **2.9 To حرة** من 3.6 To، والموديل `openfrognano-4b:32k` (32K contexte · 4.07 Go VRAM).  
> 🎞️ الفيديو والـ GIF والـ posters مولّدين 100% محليًا من [scripts/demo/](scripts/demo) — التفاصيل والـ storyboard في [docs/demo/README.md](docs/demo/README.md).

---

## ✨ شنوّة الجديد في v5.1

- **Command Center** هو الواجهة الافتراضية توّة: mobile-first، RTL، دارجة، quick actions (فحص السيرفر · المساحة و RAM · الشبكة · الخدمات · آخر الأخطاء · الفايروول)، métriques حية (CPU/RAM/GPU/tok/s)، خطوات الأدوات تتفتح وتتسكّر، blocs de code قابلين للنسخ، وTTS للجواب.
- **KeyGate** قبل أي وضع: المستعمل يدخّل `GENIO_API_KEY`، تتأكّد عبر `/api/v1/status`، وتتخزّن كان في `localStorage` متاع المتصفح؛ ما تتكتبش في الـ URL.
- **الأمان في production**: `GENIO_ENV=prod` يرفض الإقلاع بلا `GENIO_API_KEY`؛ API/WS متاع الـ agent محميين بـ `X-API-Key` ولا Bearer قصير العمر (`gsk_…` · 15 دقيقة)؛ rate-limit وحد أقصى 10 Mo للـ body؛ sandbox fail-closed؛ موافقة قبل العمليات الحسّاسة؛ Kill switch.
- **موديل جديد**: `openfrognano-4b:32k` (OpenFrogNano-4B Q4_K_M) بـ 32K contexte و`think=false` → ~90 tok/s؛ failover تلقائي لـ `qwen2.5-coder:7b`، `gemma4:12b-32k`، `qwen2.5-coder:14b-32k`؛ الرد الفارغ = فشل ويعدّي للـ backup.
- **ديمو motion design** كامل + pipeline reproductible (`node scripts/demo/render_video.mjs`) + captures Playwright حقيقية.
- **الجودة**: `323 passed / 7 skipped` (pytest) · `114 passed` (vitest، 14 ملف) · `ruff` نظيف · budgets الـ frontend خضراء.

---

## 📱 الواجهة الجديدة

<table>
<tr>
<td align="center"><img src="docs/demo/screenshots/keygate-mobile.png" width="190" alt="KeyGate" /><br/>🔐 <b>KeyGate</b></td>
<td align="center"><img src="docs/demo/screenshots/command-mobile.png" width="190" alt="Command Center" /><br/>📱 <b>Command Center</b></td>
<td align="center"><img src="docs/demo/screenshots/answer-mobile.png" width="190" alt="جواب بالدارجة" /><br/>💬 <b>جواب بالدارجة</b></td>
<td align="center"><img src="docs/demo/screenshots/activity-mobile.png" width="190" alt="تفاصيل الأدوات" /><br/>🧰 <b>تفاصيل الأدوات</b></td>
</tr>
</table>

<img src="docs/demo/screenshots/desktop-answer.png" alt="Genio — desktop" width="860" />

---

## شنوّة هو Genio؟

**Genio** هو agent ذكي تونسي (ReAct loop: `thought → tool_call → tool_result → answer`) يخدم **محليًا** على السيرفر متاعك (Ollama + GPU) وتتحكّم فيه من التليفون ولا الحاسوب عبر PWA خفيفة. يفهم الدارجة ويكتبها **RTL**، ويفهم زادة الفرنسية والإنجليزية — والمصطلحات التقنية تبقى كيف ما هي: `API`, `Docker`, `WebSocket`, `systemd`, `GPU`…

- **يحكي بالدارجة** — اكتب ولا احكي: «نظّملي السيرفر»، «شوف قداش فما مساحة حرة»، «شكون طايح من الخدمات؟».
- **يخطّط وينفّذ** — يحلّل الطلب، يستعمل الأدوات، ويوريك كل خطوة (tool calls قابلة للتفتيش) قبل ما يجاوب.
- **يعاين السيرفر والشبكة** — CPU/RAM/GPU، القرص، الخدمات، `journalctl`، المنافذ، الفايروول UFW.
- **يحترم خصوصيتك** — الافتراضي **محلي 100%**؛ السحاب (OpenRouter/Gemini) مسكّر إلا إذا فعّلتو صراحةً بـ `GENIO_ALLOW_CLOUD=1`.
- **ما يعملش حاجة خطيرة وحدو** — كل عملية حسّاسة تعدّي على policy + موافقتك، والـ Kill switch حاضر.

---

## شنوّة ينجّم يعمل؟

| المجال | كيفاش |
|---|---|
| دردشة وتخطيط | ReAct loop (≤ 5 iterations)، دارجة/فرنسي/إنجليزي، صوت TTS وإدخال صوتي (pipeline صوتي محلي) |
| تشخيص السيرفر | CPU/RAM/GPU، `df`/`free`، الخدمات (`systemd`)، اللوغات، المنافذ، الفايروول، الشبكة |
| برمجة وأتمتة | bash، ملفات، سكربتات، Docker، صيانة infra |
| ملفات وصور | upload آمن (magic bytes، quota 50 Mo/session، TTL ساعة)، قراءة وتلخيص |
| متصفح وتحكّم الحاسوب | browser مع anti-SSRF وcontext معزول؛ computer-use مع موافقة |
| أمان | sandbox fail-closed، سياسات ALLOW/DENY/ESCALATE، موافقة قبل الخطر، Kill switch |
| من أي شبكة | Cloudflare Tunnel (`genio.hitech.tn`) + Tailscale + PWA قابلة للتنصيب |

---

## كيفاش تبدأ؟

1. ادخل لـ **https://genio.hitech.tn/app** (الصفحة الرئيسية `/` عامة، والتطبيق في `/app`).
2. حط المفتاح في **KeyGate**. وين تلقاه؟ على السيرفر في `/data/ai_tools/genio/.genio_api_key` (صلاحيات `600`، صاحب الملف `hitech` فقط) — ولا اطلبو من مسؤول السيرفر. **ما تنشرش المفتاح** ولا تصيفطو في URL ولا في groupe.
3. اكتب طلبك بالدارجة ولا اضغط quick action: جرّب **«المساحة و RAM»** ولا **«فحص السيرفر»**.
4. إذا طلب Genio خطوة حسّاسة، يوقف ويستنّى موافقتك — اقرا الأمر قبل ما توافق.

> 🔑 المفتاح يتخزّن كان في المتصفح متاعك (`localStorage["genio.apiKey"]`)، ويتصيفط في هيدر `X-API-Key`. الـ WebSocket يستعمل **Bearer قصير العمر** (`gsk_…`, 15 دقيقة) يتولّد من `/api/v1/auth/token`، والمفتاح الطويل ما يمشيش في الـ URL.

---

## التنصيب

**Linux (AppImage / DEB) — متوفر ✅**

<div dir="ltr" align="left">

```bash
# AppImage + تحقق SHA-256
curl -fsSL -o genio.AppImage https://github.com/HiTechLabTN/genio/releases/download/v5.1.0/genio-client_5.1.0_amd64.AppImage
curl -fsSL -o genio.AppImage.sha256 https://github.com/HiTechLabTN/genio/releases/download/v5.1.0/genio-client_5.1.0_amd64.AppImage.sha256
sha256sum -c genio.AppImage.sha256
```

</div>

**Docker — متوفر ✅**

<div dir="ltr" align="left">

```bash
docker pull ghcr.io/hitechlabtn/genio:5.1.0
docker run -p 8080:8080 ghcr.io/hitechlabtn/genio:5.1.0
```

</div>

**مثبّت CLI (أي Linux)**

<div dir="ltr" align="left">

```bash
curl -fsSL https://raw.githubusercontent.com/HiTechLabTN/genio/main/installer/bootstrap/install.sh | GENIO_REF=v5.1.0 bash
```

</div>

`GENIO_REF` يقبل branch (`main`) ولا tag (`v5.1.0`) ولا commit SHA — المثبّت يفرّق بينهم ويتحقّق من الـ SHA. للتحقّق من ref بلا تنصيب:

<div dir="ltr" align="left">

```bash
GENIO_REF=<ref> GENIO_RESOLVE_ONLY=1 bash installer/bootstrap/install.sh
```

</div>

**مساعد التنصيب (بالدارجة):** يفحص جهازك، يفسّر الناقص، يطلب إذنك قبل أي تغيير، يصلّح ويتحقّق ويعاود:

<div dir="ltr" align="left">

```bash
curl -fsSL https://raw.githubusercontent.com/HiTechLabTN/genio/main/installer/bootstrap/install.sh | GENIO_REF=v5.1.0 GENIO_ASSISTANT=1 bash
```

</div>

بعد التنصيب:

<div dir="ltr" align="left">

```bash
genio doctor    # → HEALTHY (0 FAIL)
```

</div>

**Windows / macOS / Android / iOS** — ❌ ما فماش نسخ موقّعة منشورة توّة (ما نعرضوش أزرار وهمية).

مساعد التنصيب التفاعلي: https://genio.hitech.tn/install · مركز التحميل: https://genio.hitech.tn/download

---

## التشغيل المحلي (للمطوّرين)

<div dir="ltr" align="left">

```bash
# 1) الباكند (FastAPI :8000)
cd /data/ai_tools/genio
export GENIO_API_KEY="$(cat .genio_api_key)"   # dev مع مصادقة
python3 genio_server.py                         # أو: uvicorn genio_server.server.main:app --host 0.0.0.0 --port 8000

# 2) الواجهة (Vite + PWA)
cd genio_client
npm install
npm run dev        # dev مع proxy /api + /ws → 127.0.0.1:8000
npm run build      # tsc + vite build → dist/
npm run preview    # preview على :8098 (يخدم dist/ + proxy → :8000)
```

</div>

> ⚠️ في **dev فقط**، إذا `GENIO_API_KEY` فارغة الخدمة تخدم بلا مصادقة (mode مفتوح). في production استعمل ديما `GENIO_ENV=prod` + المفتاح.

**إعداد production (systemd drop-in) — مثال بلا المفتاح الحقيقي:**

<div dir="ltr" align="left">

```bash
sudo install -d -m 755 /etc/systemd/system/genio.service.d
sudo tee /etc/systemd/system/genio.service.d/api-auth.conf >/dev/null <<'EOF'
[Service]
Environment=GENIO_ENV=prod
Environment=GENIO_API_KEY=<STRONG_API_KEY>
EOF
sudo chmod 600 /etc/systemd/system/genio.service.d/api-auth.conf
sudo systemctl daemon-reload
sudo systemctl restart genio.service
```

</div>

الطوبولوجيا على السيرفر: `cloudflared` يوجّه `genio.hitech.tn` → PWA على `:8098` (Vite preview، proxy same-origin) و`/api` + `/ws` → FastAPI على `:8000`، والـ Ollama على `:11434`.

---

## الأمان

| الخطر | الإجراء المطبّق |
|---|---|
| وصول بلا مصادقة | `X-API-Key` ولا Bearer على `/api/v1/status`, `/safety`, `/telemetry` (SSE), `/sessions`, `/executions`, `/auth/token`؛ وWS `/ws/agent` يرفض بلا مفتاح (كود 4401) |
| حسابات الأعضاء والاشتراكات | المفتاح الرئيسي = أدمين بلا حدود؛ التسجيل بالإيميل يصنع مفتاح `gk_…` يتخزّن SHA-256 فقط ويتبعث مرة واحدة (SMTP ولا outbox محلي 0600)؛ العضو: دردشة + إنشاء محتوى + 10 رسائل/اليوم (توقيت تونس)؛ `/api/v1/admin/*` و`POST /api/v1/safety` وإجراءات WS (`exec`, `screenshot`, `kill`, `rearm`, `screen_stream`) ممنوعة عليه (403 / `forbidden`)؛ Bearer مربوط بالمفتاح (ما ينجّمش يولي أدمين)؛ الجلسات معزولة حسب الحساب؛ throttle تسجيل IP + cooldown إيميل |
| مفتاح في URL / logs | WebSocket يستعمل Bearer قصير العمر `gsk_<exp>_<hmac>` (TTL 900s، HMAC-SHA256، constant-time) عبر `?token=` أو الهيدر؛ المفتاح الطويل يبقى في `localStorage` + هيدر `X-API-Key` |
| أوامر خطيرة | PolicyEngine (ALLOW/DENY/ESCALATE) + موافقة صريحة (approval + nonce) + Kill switch (`/kill`, `POST /api/v1/safety`) |
| تنفيذ بلا عزل | Sandbox fail-closed (Docker)؛ في strict بلا sandbox → `SANDBOX_UNAVAILABLE` |
| تسريب أسرار | تنظيف التليميتري واللوغات، أخطاء JSON بلا stack traces ولا مسارات host |
| إساءة استعمال | rate-limit لكل IP على `/api/*` + حد أقصى 10 Mo للـ body (HTTP 413) |
| إقلاع مفتوح في prod | `GENIO_ENV=prod` (ولا `GENIO_SECURITY_MODE=strict`) يرفض الإقلاع بلا `GENIO_API_KEY` |

**عام بالتصميم:** `/health`, `/health/liveness`, `/health/readiness`, `/health/metrics`, `/` (info الخدمة)، الملفات الساكنة متاع PWA (KeyGate يبان قبل أي حاجة)، و`/api/v1/system/telemetry` (نِسب CPU/RAM/GPU/شبكة فقط، بلا اسم host ولا ماركة GPU)، وreceiveres no-op (`/api/v1/analytics`, `/api/v1/motion/*`).

**ما ندّعيوش «آمن 100%»** — كل ادعاء مربوط باختبار: شوف [docs/SECURITY.md](docs/SECURITY.md) و [مركز الأمان](https://genio.hitech.tn/security).

---

## المعمارية

<div dir="ltr" align="left">

```text
Téléphone / Web PWA (Command Center RTL · KeyGate → localStorage key)
        │  HTTPS — Cloudflare Tunnel (genio.hitech.tn) · Tailscale
        ▼
   Vite :8098 (dist statique + proxy /api, /ws)
        ▼
   FastAPI :8000 ── /api/v1/* (X-API-Key || Bearer gsk_ 15 min) + /ws/agent
        │
        ├─ AgentLoop (ReAct ≤ 5 itérations, synthèse derja si quota)
        ├─ PolicyEngine · capability registry · Safety gate / approval / kill switch
        ├─ Tools: bash · files · browser · computer · screenshot · TTS
        ├─ SessionStore (SQLite) · Telemetry SSE · exécutions auditables
        ▼
   ModelRouter ──▶ Ollama :11434 (GPU)
        │            1. openfrognano-4b:32k    (32K ctx · think=false · ~90 tok/s)
        │            2. qwen2.5-coder:7b       ┐
        │            3. gemma4:12b-32k         ├─ backups (8K ctx, think=false)
        │            4. qwen2.5-coder:14b-32k  ┘
        └─ Cloud (OpenRouter / Gemini): désactivé par défaut (GENIO_ALLOW_CLOUD=1)
```

</div>

---

## الموديلات والـ routing

| الدور | الموديل | Contexte | ملاحظات |
|---|---|---|---|
| **أساسي** | `openfrognano-4b:32k` | 32 768 | OpenFrogNano-4B Q4_K_M · `think=false` · `keep_alive=10m` · ~90 tok/s (92–96 على توليد بسيط) · 4.07 Go VRAM على 32K · tool calling JSON ثابت |
| Backup 1 | `qwen2.5-coder:7b` | 8 192 | `think=false` · `keep_alive=5m` |
| Backup 2 | `gemma4:12b-32k` | 8 192 | `think=false` · `keep_alive=5m` |
| Backup 3 | `qwen2.5-coder:14b-32k` | 8 192 | `think=false` · `keep_alive=5m` |

- **Failover تلقائي**: timeout للدورة (`GENIO_MODEL_TURN_TIMEOUT`, default 120s)، رد فارغ = فشل (يعدّي للذي بعدو)، cooldown متزايد (5s → 300s)، والـ router state يبان في `/api/v1/status`.
- **السحاب مسكّر افتراضيًا**: OpenRouter/Gemini ما يتستعملوش إلا بـ `GENIO_ALLOW_CLOUD=1` (وحتى وقتها Gemini يحتاج `GENIO_GEMINI_API_KEY`).
- **متغيرات البيئة**: `GENIO_OLLAMA_MODEL`, `GENIO_OLLAMA_BACKUP_MODELS`, `GENIO_OLLAMA_NUM_CTX`, `GENIO_OLLAMA_BACKUP_NUM_CTX`, `OLLAMA_BASE_URL` (ولا `GENIO_OLLAMA_URL`), `GENIO_MODEL_TURN_TIMEOUT`.
- **Sanitizer**: يحافظ على blocs الكود ```` ``` ```` كيف ما هي، ويحيّد أسطر الـ reasoning اللاتينية قبل ما توصل للمتصفح.

التفاصيل الكاملة: [docs/MODEL_ROUTING.md](docs/MODEL_ROUTING.md) و [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## الحسابات، المفاتيح والاشتراكات

- **KeyGate بتبويبين**: «دخول بالمفتاح» (مفتاحك الحالي) و«إنشاء مفتاح جديد» (إيميل → `POST /api/v1/auth/register` → مفتاح `gk_…` يتبعث **مرة واحدة**). المفتاح الخام ما يرجعش أبدًا في HTTP.
- **الأدمين**: `azmi.hitech@gmail.com` و `azmi@hitech.tn` (قابلين للتغيير في `GENIO_ADMIN_EMAILS`) → كل الصلاحيات، بلا حدود.
- **العضو**: دردشة + إنشاء محتوى (allowlist أدوات الـ agent)، **10 رسائل مجانية في اليوم** (توقيت `Africa/Tunis`). فوقهم: اشتراك **يومي 1 د.ت / 24 ساعة** ولا **شهري 20 د.ت / 30 يوم**.
- **الاشتراك**: من زر «الحساب» في Command Center → تبويب «الاشتراك» → طلب (`pending`) → الأدمين يأكّد الدفع (D17 / تحويل بنكي / نقدًا) ولا يرفض من تبويب «الأدمين». ما فمّاش دفع إلكتروني آلي توّة.
- **لوحة الأدمين**: الطلبات المعلّقة (تأكيد/رفض)، الحسابات (تبديل الخطة، بلوكي مع إبطال المفاتيح، إصدار مفتاح جديد).
- **الإيميل**: إذا `GENIO_SMTP_*` موش مضبوط، المفاتيح والإشعارات تتصبّ في `state/mail_outbox/` (0600) والـ UI يقولها بصراحة؛ الأدمين يسلّم المفتاح يدويًا.
- **الاختبارات**: `tests/test_accounts_auth.py` (19 اختبارًا: تسجيل/تخزين hash/أدوار/حصة/خطط/عزل جلسات/ربط Bearer).
- **دليل production**: SMTP + SPF/DKIM/DMARC، الدفع والتحقق اليدوي، محرّك الميديا، signature Android/Tauri، Docker/GHCR، النسخ الاحتياطي وتدوير المفاتيح: [docs/PRODUCTION_SETUP.md](docs/PRODUCTION_SETUP.md).

## API

| Endpoint | الطريقة | المصادقة | الوظيفة |
|---|---|---|---|
| `/api/v1/status` | `GET` | مفتاح / Bearer | Snapshot: CPU/RAM/GPU، الموديل، router health، tok/s |
| `/api/v1/auth/token` | `POST` | مفتاح | يولّد Bearer قصير العمر `gsk_…` (900s) |
| `/api/v1/safety` | `GET` / `POST` | مفتاح / Bearer (GET) · أدمين فقط (POST) | حالة الأمان · `{"action":"kill"\|"arm"}` |
| `/api/v1/auth/register` | `POST` | عامة | تسجيل بالإيميل → حساب + مفتاح `gk_…` يتبعث مرة واحدة |
| `/api/v1/billing/plans` | `GET` | عامة | أسعار الاشتراك (يومي 1 د.ت، شهري 20 د.ت) |
| `/api/v1/account/me` | `GET` | مفتاح / Bearer | الحساب، الدور، الحصة اليومية، الخطة |
| `/api/v1/billing/orders` | `GET` / `POST` | مفتاح / Bearer | طلباتي / طلب اشتراك جديد (تأكيد يدوي من الأدمين) |
| `/api/v1/admin/accounts` | `GET` | أدمين | قائمة الحسابات · `POST .../{id}/plan\|block\|keys` |
| `/api/v1/admin/orders` | `GET` | أدمين | الطلبات · `POST .../{ref}/approve\|reject` |
| `/api/v1/telemetry` | `GET` (SSE) | مفتاح / Bearer | Stream حي للتليميتري (event كل ثانية) |
| `/api/v1/sessions/{sid}` | `GET` | مفتاح / Bearer | Checkpoint جلسة (آخر الأدوار + résumé) |
| `/api/v1/executions/{sid}` | `GET` | مفتاح / Bearer | أثر تنفيذ قابل للتدقيق |
| `/ws/agent` | `WS` | `X-API-Key` / Bearer (`?token=`) | قناة الـ agent: `prompt`, `approve`, `resume`, `attach_file`, `attach_image`, `voice_wav`, `ping` للجميع (العضو محدود بـ 10 رسائل/اليوم + أدوات إنشاء المحتوى)؛ `exec`, `screenshot`, `screen_stream`, `kill`, `rearm` أدمين فقط |
| `/health`, `/health/liveness`, `/health/readiness`, `/health/metrics` | `GET` | عامة | Sondes الخدمة |
| `/api/v1/system/telemetry` | `GET` | عامة | نِسب فقط للـ Telemetry Bar |
| `/api/v1/analytics`, `/api/v1/motion/*` | `GET`/`POST` | عامة (no-op) | receivers خفاف بلا بيانات |

**أمثلة:**

<div dir="ltr" align="left">

```bash
export GENIO_API_KEY="$(cat /data/ai_tools/genio/.genio_api_key)"
BASE=https://genio.hitech.tn        # ولا http://127.0.0.1:8000 محليًا

curl -s "$BASE/health"
curl -s -H "X-API-Key: $GENIO_API_KEY" "$BASE/api/v1/status"

# Bearer قصير العمر (للـ WebSocket من المتصفح مثلًا)
TOKEN=$(curl -s -X POST -H "X-API-Key: $GENIO_API_KEY" "$BASE/api/v1/auth/token" \
  | python3 -c 'import sys,json; print(json.load(sys.stdin)["token"])')
curl -s -H "Authorization: Bearer $TOKEN" "$BASE/api/v1/status"
```

</div>

- WebSocket: `wss://genio.hitech.tn/ws/agent?token=<gsk_…>` (أو هيدر `X-API-Key` للعملاء غير المتصفح).
- الـ API explorer للقراءة فقط: https://genio.hitech.tn/api · المعمارية التفاعلية: https://genio.hitech.tn/explore
- مرجع كامل: [docs/API.md](docs/API.md).

---

## التطوير والاختبارات

<div dir="ltr" align="left">

```bash
# Backend
cd /data/ai_tools/genio
PYTHONPATH=. pytest tests/ -q          # 323 passed, 7 skipped
PYTHONPATH=. ruff check --select E4,E7,E9,F genio_server/ core/ config.py tests/test_*.py test_*.py installer/ genio/

# Frontend
cd genio_client
npx tsc --noEmit
npx vitest run                         # 14 fichiers, 114 tests
npm run build
node scripts/check-budgets.mjs         # budgets green
node scripts/gen-product-data.mjs --check

# Vidéo démo (Playwright + Chromium + ffmpeg + numpy)
cd /data/ai_tools/genio
node scripts/demo/render_video.mjs
```

</div>

- CI GitHub Actions: `.github/workflows/ci.yml` (Ruff pinné `0.15.16`, tests backend, build/tests frontend).
- الديمو: [docs/demo/README.md](docs/demo/README.md) · السكربتات: [scripts/demo/](scripts/demo) (motion HTML/CSS + audio numpy + rendu Playwright).
- اختبار الـ harness الحي: `tests/test_desktop_harness.py` يقرا المفتاح من `GENIO_TEST_API_KEY` ولا `GENIO_API_KEY` ولا `.genio_api_key` (بلا ما يكتبو في الكود).

---

## التوثيق

- [docs/SECURITY.md](docs/SECURITY.md) — الضمانات والاختبارات الأمنية
- [docs/API.md](docs/API.md) — HTTP/WS API
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — المعمارية والـ runtime
- [docs/MODEL_ROUTING.md](docs/MODEL_ROUTING.md) — الموديلات والـ failover
- [docs/CAPABILITIES.md](docs/CAPABILITIES.md) — الأدوات والصلاحيات
- [docs/OPERATIONS.md](docs/OPERATIONS.md) — التشغيل والصيانة
- [docs/TESTING.md](docs/TESTING.md) — الاختبارات
- [docs/install/INSTALLATION.md](docs/install/INSTALLATION.md) — التنصيب
- [docs/demo/README.md](docs/demo/README.md) — الديمو motion design
- [CHANGELOG.md](CHANGELOG.md) — تاريخ التغييرات

روابط عامة: [التنصيب التفاعلي](https://genio.hitech.tn/install) · [مركز التحميل](https://genio.hitech.tn/download) · [مركز الأمان](https://genio.hitech.tn/security) · [مستكشف API](https://genio.hitech.tn/api)

---

## المساهمة

1. ابنِ الميزة + اختبارها (`vitest` / `pytest` خضر).
2. البرهن من متصفح حقيقي (Playwright + captures)، موش من قراءة الكود فقط.
3. commit واضح وPR — بلا tag ولا bump version بلا مسار release.
4. ما تزيدش مفاتيح ولا أسرار ولا `.genio_api_key` ولا ملفات وسائط كبيرة بلا داعي.

## الترخيص

[Apache License 2.0](LICENSE) — الكود مفتوح، المصدر: https://github.com/HiTechLabTN/genio

## اللغات

- **التونسية (الدارجة)** — اللغة الأولى والافتراضية، RTL.
- **الفرنسية** — ثانوية، LTR.
- **الإنجليزية** — ثانوية، LTR.
- المصطلحات التقنية (`API`, `Docker`, `WebSocket`, `GPU`, `VRAM`, `failover`…) تبقى كيف ما هي، والشرح داير بيها بالدارجة.

</div>

---

## Résumé français (LTR)

**Genio v5.1** — agent IA tunisien (darija RTL par défaut, FR/EN), exécuté localement sur Ollama/GPU et piloté depuis téléphone ou navigateur via une PWA.

- **Démo 35 s** : [`docs/demo/genio-demo.mp4`](docs/demo/genio-demo.mp4) (1280×720, 30 i/s, H.264/AAC, captures réelles + mesures réelles : réponse publique en 3,06 s, ~90 tok/s, 32K contexte).
- **UI** : Command Center mobile-first + KeyGate (`GENIO_API_KEY` en `localStorage`, Bearer éphémères `gsk_…` 15 min, clé maître jamais dans l'URL).
- **Modèle** : `openfrognano-4b:32k` (32K ctx, `think=false`, ~90 tok/s, 4,07 Go VRAM) + failover `qwen2.5-coder:7b` → `gemma4:12b-32k` → `qwen2.5-coder:14b-32k` ; cloud désactivé par défaut.
- **Sécurité** : API/WS agent protégés (401/4401 sans clé), approbations, kill switch, sandbox fail-closed ; en prod `GENIO_ENV=prod` impose `GENIO_API_KEY`.
- **Comptes** : clé maîtresse = admin illimité ; inscription par email → clé `gk_…` hachée SHA-256 envoyée une fois (SMTP ou outbox locale 0600) ; membre = chat + création de contenu, 10 messages/jour ; abonnements 1 TND/jour ou 20 TND/mois validés manuellement par un admin ; emails admin par défaut `azmi.hitech@gmail.com` / `azmi@hitech.tn`.
- **Qualité** : 323 passed / 7 skipped (pytest), 114 passed (vitest), Ruff propre, budgets frontend verts.
- **Essayer** : https://genio.hitech.tn/app · Apache-2.0.
- **Mise en production** : prérequis SMTP, paiement, signature mobile/Windows, Docker/GHCR et sauvegardes dans [`docs/PRODUCTION_SETUP.md`](docs/PRODUCTION_SETUP.md).

## English summary (LTR)

**Genio v5.1** — Tunisian AI agent (darija RTL by default, FR/EN) running locally on Ollama/GPU and controlled from phone or desktop through a lightweight PWA.

- **35 s demo** : [`docs/demo/genio-demo.mp4`](docs/demo/genio-demo.mp4) (1280×720, 30 fps, H.264/AAC; real UI captures and real metrics: 3.06 s public response, ~90 tok/s, 32K context).
- **UI** : mobile-first Command Center + KeyGate (`GENIO_API_KEY` stored in browser `localStorage`, short-lived `gsk_…` Bearer tokens, master key never in URLs).
- **Model** : `openfrognano-4b:32k` primary (32K ctx, `think=false`, ~90 tok/s) with automatic failover; cloud disabled by default (`GENIO_ALLOW_CLOUD=1` opt-in).
- **Security** : agent HTTP/WS endpoints require auth; approvals, kill switch, fail-closed sandbox; production refuses to boot without `GENIO_API_KEY`.
- **Accounts** : master key = unlimited admin; email signup → SHA-256-hashed `gk_…` key emailed once (SMTP or 0600 local outbox); member = chat + content creation, 10 messages/day; 1 TND/day or 20 TND/month plans activated by manual admin approval; default admin emails `azmi.hitech@gmail.com` / `azmi@hitech.tn`.
- **Quality** : 323 passed / 7 skipped (pytest), 114 passed (vitest), clean Ruff, frontend budgets green.
- **Try it** : https://genio.hitech.tn/app · Apache-2.0 · https://github.com/HiTechLabTN/genio
- **Production setup** : SMTP, payments, mobile/Windows signing, Docker/GHCR and backups in [`docs/PRODUCTION_SETUP.md`](docs/PRODUCTION_SETUP.md).
