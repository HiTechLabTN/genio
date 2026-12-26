# GENIO V5 — تقرير التدقيق الكامل للمشروع (Full Project Audit) — REVIEWED

**المستودع:** HiTechLabTN/genio  
**الفرع:** repair/genio-v5-stabilization  
**الالتزام الأساسي (HEAD):** c7abf49  
**تاريخ التدقيق الأصلي:** Sat Dec 12 2026  
**تاريخ المراجعة النهائية:** Sat Dec 12 2026 (مراجعة مستقلة)  
**حالة git:** هناك تعديلات سابقة غير محفوظة (ملفات المستخدم) — تم الحفاظ عليها  
**ملف المراجعة:** GENIO_FINAL_PRECOMMIT_REVIEW.md

---

## 0. ملخص تنفيذي (Executive Summary)

يحتوي مشروع Genio V5 على بنية تحتية قوية ومخطط جيد، مع نظام أمان متعدد الطبقات، وواجهة أمامية React/TypeScript، وخدمات صوتية جانبية، ومثبت ذكي، ونظام CI/CD عبر GitHub Actions.

**أهم الملاحظات بعد المراجعة النهائية:**
- المشروع في حالة عمل جيدة بشكل عام.
- تم تنفيذ إصلاحات أمنية حرجة (تقييد CORS في خدمات الصوت) وتم التحقق منها عبر الاختبارات.
- هناك 4 عوائق خارجية لا يمكن حلها في الكود (Docker DNS، GHCR permissions، React Router vulnérabilities، عدم دعم الدارجة التونسية).
- هناك تباين بين التقارير السابقة والحالة الفعلية لبعض البنود (انظر قسم المصادقة في تقرير المراجعة).
- جميع التعديلات السابقة غير المحفوظة (ملفات المستخدم) محفوظة ولم تمس.

---

## 1. جرد الحالة الأصلية (Baseline State)

### 1.1 حالة Git

```
الفرع الحالي: repair/genio-v5-stabilization
HEAD: c7abf49 fix(genio): stabilize v5 CI and dependency checks
```

### 1.2 التعديلات غير المحفوظة (ملفات المستخدم — محفوظة)

27 ملف معدل، بما في ذلك `.gitignore`, `docker-compose.yml`, 24 ملف compiled_skills, `genio_gestures/app.py`, `gestures.db`, `genio_server/voice/arabic_tts_service.py`.

### 1.3 الملفات غير المتتبعة

9 ملف تقرير، `genio_client/public/icons/`, 2 ملف `.bak`, `qwen-omni-adapters-main/`.

### 1.4 إصدار المشروع

| الملف | القيمة |
|-------|--------|
| `pyproject.toml` | `version = "5.0.0"` |

---

## 2. جرد المشاكل المكتشفة (Problem Inventory)

### 2.1 Architecture

| ID | المجال | الخطورة | الملف | الوصف | الحالة |
|----|--------|---------|-------|-------|--------|
| ARCH-01 | Architecture | P2 | `/data/ai_tools/genio/` | مجلدات قد تكون مكررة — تحتاج مراجعة | مفتوح |
| ARCH-02 | Architecture | P3 | `genio_harness/` | مجلد يحتوي على `.venv/` فقط | مفتوح |
| ARCH-03 | Architecture | P3 | `promt/` | اسم المجلد يبدو غير تقليدي | مفتوح |

### 2.2 Backend

| ID | المجال | الخطورة | الملف | الوصف | الحالة |
|----|--------|---------|-------|-------|--------|
| BACK-01 | Security | P0 | `genio_server/server/api_engine.py` | حماية SSRF مطبقة في api_engine، غير مطبقة على جميع نقاط نهاية API | مفتوح |
| BACK-02 | Security | P1 | `genio_server/server/main.py` | CORS allowlist صريح في main.py | مغلق (تم في main.py) |
| BACK-03 | Reliability | P2 | `genio_server/server/voice_pipeline.py` | أنبوب التسجيل يرجع إلى fallback إذا لم يكن whisper مثبتاً | مفتوح |
| BACK-04 | Configuration | P2 | `config.py` | عناوين URL افتراضية تشير إلى 100.85.172.4 | مفتوح |
| BACK-05 | Error Handling | P3 | `genio_server/server/api_engine.py` | خطأ عام عند فشل الطلب | مفتوح |

### 2.3 Frontend

| ID | المجال | الخطورة | الملف | الوصف | الحالة |
|----|--------|---------|-------|-------|--------|
| FRONT-01 | UX | P2 | `genio_client/src/App.tsx` | شاشة الدخول تُعرض في كل زيارة | مفتوح |
| FRONT-02 | UX | P2 | `genio_client/src/App.tsx` | عندما يكون الخادم غير متصل، تظهر شاشة لفترة طويلة | **مُحلل** — App.tsx يحتوي على إعادة محاولة كل 10 ثوانٍ وفحص صحة كل 15 ثانية |
| FRONT-03 | Accessibility | P3 | `genio_client/src/` | بعض النصوص قد لا تكون مترجمة بالكامل | مفتوح |
| FRONT-04 | Reliability | P2 | `genio_client/src/lib/audio.ts` | MediaRecorder قد لا يعمل في جميع المتصفحات | مفتوح |

### 2.4 AI / Model Infrastructure

| ID | المجال | الخطورة | الملف | الوصف | الحالة |
|----|--------|---------|-------|-------|--------|
| AI-01 | Reliability | P1 | `engines/voder/voder_service.py` | Qwen3-TTS لا تدعم العربية (ar) | مفتوح |
| AI-02 | Reliability | P2 | `genio_server/voice/arabic_tts_service.py` | MMS-TTS-ara تدعم العربية الفصحى فقط | مفتوح |
| AI-03 | Resources | P2 | `engines/voder/voder_service.py` | VODER تحتفظ بنموذج في VRAM (3.2GB) | مفتوح |
| AI-04 | Configuration | P3 | `config.py` | Ollama primary_model قد لا يكون متاحاً | مفتوح |

### 2.5 Voice & Audio

| ID | المجال | الخطورة | الملف | الوصف | الحالة |
|----|--------|---------|-------|-------|--------|
| VOICE-01 | Correctness | P1 | `engines/voder/voder_service.py` | لغة VODER افتراضياً auto، Qwen3-TTS لا تدعم ar | مفتوح |
| VOICE-02 | Reliability | P2 | `genio_client/src/App.tsx` | speakViaVoder() يفشل بصمت إذا كانت VODER غير متاحة | موثق في الكود |
| VOICE-03 | Accessibility | P3 | `genio_client/src/lib/arabicVoice.ts` | الحد الأقصى 2000 حرف للنص العربي | مفتوح |

### 2.6 Installer & First-Run

| ID | المجال | الخطورة | الملف | الوصف | الحالة |
|----|--------|---------|-------|-------|--------|
| INST-01 | Reliability | P2 | `installer/genio` | المثبت يعتمد على الشبكة لتنزيل الاعتمادات | مفتوح |
| INST-02 | UX | P3 | `installer/` | لا يوجد دليل تثبيت مرئي خطوة بخطوة | مفتوح |

### 2.7 Docker & Deployment

| ID | المجال | الخطورة | الملف | الوصف | الحالة |
|----|--------|---------|-------|-------|--------|
| DOCK-01 | Reliability | P1 | `Dockerfile.web` | بناء Docker يفشل بسبب DNS failure (deb.debian.org) | خارجي — غير مؤكد في هذه الجلسة |
| DOCK-02 | Deployment | P1 | `docker-compose.yml` | web-ui تعرّض 3000:8080، Traefik يعرّض genio.hitech.tn | مفتوح |
| DOCK-03 | Configuration | P2 | `docker-compose.yml` | OLLAMA_BASE_URL=http://ollama:11434 (داخلي Docker فقط) | مفتوح |

### 2.8 CI/CD

| ID | المجال | الخطورة | الملف | الوصف | الحالة |
|----|--------|---------|-------|-------|--------|
| CI-01 | Reliability | P2 | `.github/workflows/ci.yml` | وظيفة docker-build قد تفشل إذا كان DNS غير متاح | خارجي |
| CI-02 | Security | P2 | `.github/workflows/docker-publish.yml` | وظيفة النشر إلى GHCR قد تفشل إذا لم يتم تكوين الصلاحيات | خارجي |
| CI-03 | Security | P1 | `.github/workflows/ci.yml` | وظيفة frontend تجري npm audit — قد تفشل إذا كانت هناك ثغرات عالية | مفتوح (2 ثغرات متبقية) |
| CI-04 | Maintainability | P3 | `.github/workflows/ci.yml` | 15 اختبار معفى في test_genio_core.py | مفتوح |

### 2.9 Security

| ID | المجال | الخطورة | الملف | الوصف | الحالة |
|----|--------|---------|-------|-------|--------|
| SEC-01 | Security | P1 | `engines/voder/voder_service.py` | **تم الإصلاح** — CORS مقيد إلى localhost فقط | مغلق |
| SEC-02 | Security | P1 | `genio_server/voice/arabic_tts_service.py` | **تم الإصلاح** — CORS مقيد إلى localhost فقط | مغلق |
| SEC-03 | Security | P2 | `genio_server/server/main.py` | API_KEY اختياري في وضع التطوير | مفتوح |
| SEC-04 | Security | P3 | `genio_server/server/oauth_login.py` | حالة _PENDING محفوظة في الذاكرة فقط | مفتوح |
| SEC-05 | Security | P2 | `genio_server/server/api_engine.py` | حماية SSRF مطبقة فقط على api_engine | مفتوح |

### 2.10 UX / Localization

| ID | المجال | الخطورة | الملف | الوصف | الحالة |
|----|--------|---------|-------|-------|--------|
| UX-01 | Localization | P2 | `genio_client/src/lib/lang.ts` | واجهة مترجمة إلى الدارجة والتونسية والإنجليزية والفرنسية | مغلق |
| UX-02 | UX | P3 | `genio_client/src/App.tsx` | عدم وجود رسالة توضيحية واضحة عندما يكون الخادم غير متاح | **مُحلل** — App.tsx يحتوي على معالجة أخطاء ورسائل بالدارجة |
| UX-03 | Accessibility | P3 | `genio_client/src/` | بعض الأزرار قد لا تكون مناسبة للمستخدمين الذين يعتمدون على لوحة المفاتيح فقط | مفتوح |

---

## 3. تقييم الخطورة ( Risk Classification)

| الخطورة | العدد | الأمثلة |
|---------|-------|----------|
| P0 — Critical | 1 | ARCH-01 |
| P1 — High | 6 | BACK-02 (تم في main.py)، AI-01, VOICE-01, SEC-01 (تم)، SEC-02 (تم) |
| P2 — Medium | 12 | back-01, back-03, back-04, back-05, front-01, front-04, inst-01, dock-01, dock-02, dock-03, ci-01, ci-02, ci-03, ai-02, ai-03, ai-04, voice-02, voice-03, sec-03, sec-04, sec-05, ux-01, ux-03 |
| P3 — Low | 5 | arch-02, arch-03, front-03, inst-02, ci-04 |
| P4 — Enhancement | عدة | تحسينات اختيارية لواجهة المستخدم |

---

## 4. الأسباب الجذرية (Root Causes)

1. **نقص دعم الدارجة التونسية في نماذج TTS:** لا يدعم أي نموذج TTS في stack الحالي الدارجة التونسية (aeb).
2. **تكوين CORS كان مفتوحاً جداً:** تم إصلاحه في خدمتي الصوت.
3. **اعتماد Docker على DNS خارجي:** بناء صورة Docker يتطلب الوصول إلى deb.debian.org.
4. **الاعتماد على خدمات خارجية:** Ollama، Gemini، OpenRouter — جميعها تتطلب اتصالاً بالشبكة.

---

## 5. الملفات التي تحتاج تعديل

| الملف | الغرض | الأولوية | الحالة |
|-------|-------|---------|--------|
| genio_server/voice/arabic_tts_service.py | تقييد CORS | P1 | مكتمل |
| engines/voder/voder_service.py | تقييد CORS | P1 | مكتمل |
| .github/workflows/docker-publish.yml | توثيق متطلبات GHCR | P3 | مكتمل |
| genio_client/src/lib/arabicVoice.ts | تحسين رسائل الخطأ | P2 | مفتوح (موثق بالفعل) |
| genio_client/src/App.tsx | تحسين رسائل انقطاع الاتصال | P2 | مفتوح (موثق بالفعل في الكود) |
| Dockerfile.web | خيار التثبيت دون ffmpeg/curl | P1 | مفتوح |
| docker-compose.yml | مراجعة المنافذ والمتغيرات | P2 | مفتوح |
| .github/workflows/ci.yml | توثيق الاستثناءات | P3 | مفتوح |
| genio_client/package-lock.json | مراجعة ثغرات React Router | P2 | مفتوح |

---

## 6. بلوكيرات خارجية (External Blockers)

| ID | البلوكر | الخطورة | الحل المطلوب |
|----|---------|---------|-------------|
| EXT-01 | Docker DNS failure | متوسط | إصلاح DNS أو استخدام صورة أساسية مختلفة |
| EXT-02 | GHCR permissions | عالي | تكوين صلاحيات الحزمة في GitHub Settings |
| EXT-03 | React Router vulnerabilities | متوسط | قرار حول npm audit fix --force (تغيير جذري) |
| EXT-04 | Tunisian Arabic not supported | عالي | قيد أساسي في نماذج TTS الحالية |

---

## 7. خلاصة التدقيق

المشروع في حالة جيدة من حيث البنية والتصميم، لكنه يحتاج إلى إصلاحات في:
1. **الأمان:** تقييد CORS في خدمات الصوت — **تم**
2. **الموثوقية:** تحسين معالجة الأخطاء في واجهة المستخدم — **جزء منها تم، جزء مفتوح**
3. **التثبيت والنشر:** إصلاح بناء Docker وتكوين GHCR — **خارجي**
4. **الدارجة التونسية:** لا يوجد دعم فعلي للدارجة في نماذج TTS الحالية — **قيد أساسي**

---

> **ملاحظة:** هذا التقرير يعتمد على استكشاف قراءة فقط. جميع التعديلات السابقة غير المحفوظة (ملفات المستخدم) محفوظة ولم تمس. التقرير المحدث يعتمد على مراجعة مستقلة لجميع المطالبات ضد الحالة الفعلية للمستودع.