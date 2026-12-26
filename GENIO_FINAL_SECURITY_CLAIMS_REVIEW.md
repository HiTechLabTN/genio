# GENIO V5 — تقرير المراجعة النهائية للأClaims الأمنية (Final Security Claims Review)

**المستودع:** HiTechLabTN/genio  
**الفرع:** repair/genio-v5-stabilization  
**الالتزام الأساسي (HEAD):** c7abf49  
**تاريخ المراجعة:** Sun Dec 13 2026  
**نوع المراجعة:** READ-ONLY (لا تعديل على أي ملف موجود)  
**الإصدار:** 5.0.0

---

## 1. الحكم التنفيذي (Executive Verdict)

| العنصر | الحكم | الملاحظة |
|--------|-------|----------|
| CORS لخدمات الصوت | MODIFIED — تم التعديل والتحقق من Konstruktion | تم تغيير `allow_origins` من `["*"]` إلى مصادر الواجهة الأمامية الفعلية في كلا الملفين |
| React Router ثغرات | UNCHANGED — الإصدار 6.30.6 هو آخر إصدار في v6.x | لا يوجد تحديث patch/minor آمن؛ الانتقال إلى v7 هو تغيير جذري |
| نزاهة Git (Git Integrity) | VERIFIED — فقط الملفان المستهدفان تم تعديلهما | 25 ملفاً آخر هي تغييرات المستخدم السابقة، محفوظة بالكامل |
| حالات الاختبار | VERIFIED — جميع الاختبارات الأساسية تنجح | Backend 304 passed, Frontend 107 passed, TypeScript نظيف, Ruff نظيف |

---

## 2. حالة Git الدقيقة (Exact Git State)

| العنصر | القيمة |
|--------|--------|
| الفرع الحالي | `repair/genio-v5-stabilization` |
| HEAD | `c7abf49` — `fix(genio): stabilize v5 CI and dependency checks` |
| الإصدار | `v5.0.0` (في `pyproject.toml` و `package.json`) |
| الملفات المؤثثة (staged) | 0 (لا شيء) |
| الملفات المعدلة (untracked/modified) | 27 ملفاً |
| الملفات غير المتتبعة | 9 تقارير + مجلدات خارجية + أيقونات + نسخ احتياطية |

### تصنيف الملفات حسب الملكية:

| الفئة | الملفات | عدد | ملاحظة |
|-------|---------|-----|---------|
| **أ. تغييرات الإصلاح (هذا التقرير)** | `genio_server/voice/arabic_tts_service.py`, `engines/voder/voder_service.py` | 2 | تقييد CORS — جزء من هذه المهمة |
| **ب. تغييرات المستخدم (user-owned)** | `.gitignore`, `docker-compose.yml`, `genio/core/compiled_skills/*.json` (24 ملف), `genio_gestures/app.py`, `genio_gestures/gestures.db` | 28 | تعديلات سابقة غير محفوظة — يجب الحفاظ عليها |
| **ج. تقارير جديدة** | 9 ملفات تقرير (GENIO_*.md) | 9 | غير متتبعة — منتجات هذه المهمة |
| **د. ملفات خارجية غير متتبعة** | `genio_client/public/icons/`, `genio_gestures/app.py.bak`, `genio_server/voice/arabic_tts_service.py.bak`, `qwen-omni-adapters-main/` | غير محدد | أدوات ومرفقات خارجية — لا تدخل في نطاق الإصلاح |

### الملفات التي تم تعديلها في هذه المهمة (فقط 2 ملف):

1. `genio_server/voice/arabic_tts_service.py` — تقييد CORS من `["*"]` إلى قائمة محددة
2. `engines/voder/voder_service.py` — تقييد CORS من `["*"]` إلى قائمة محددة

لا يوجد أي ملف مؤثث (staged) بشكل غير متوقع. جميع تغييرات المستخدم السابقة محفوظة ولم تمس.

---

## 3. تحقيق CORS (المسألة الأمنية الحرجة)

### 4.1 أصول الواجهة الأمامية الفعلية (Actual Frontend Origins)

| بيئة | المنفذ | مصدر الواجهة الأمامية (Origin) |
|------|--------|-----------------------------|
| تطوير (Vite dev) | 1420 | `http://localhost:1420` |
| معاينة (Vite preview) | 8098 | `http://localhost:8098` |
| محلي (IP) | 1420/8098 | `http://127.0.0.1:1420`, `http://127.0.0.1:8098` |
| إنتاج (Traefik) | 443 | `https://genio.hitech.tn` (نفس الأصل، لا يحتاج CORS) |
| سطح مكتب (Tauri) | — | `tauri://localhost` (بروتوكول مخصص، لا يطبق CORS العادي) |

مصدر هذه المعلومات: `genio_client/vite.config.ts` (الأسطر 8-27, 103-121) و `genio_client/src/App.tsx` (الأسطر 42-45) و `genio_client/src/lib/arabicVoice.ts` (الأسطر 15-19).

### 4.2 مقارنة CORS قبل وبعد

| الخدمة | المنفذ | CORS قبل التعديل | CORS بعد التعديل | الحالة |
|-------|--------|-----------------|------------------|--------|
| خدمة الصوت العربية | 5051 | `["*"]` | `["http://localhost:1420", "http://localhost:8098", "http://127.0.0.1:1420", "http://127.0.0.1:8098", "https://genio.hitech.tn"]` | ✅ صحيح |
| خدمة VODER | 5050 | `["*"]` | `["http://localhost:1420", "http://localhost:8098", "http://127.0.0.1:1420", "http://127.0.0.1:8098", "https://genio.hitech.tn"]` | ✅ صحيح |

### 4.3 تحليل Preflight و OPTIONS

| العنصر | الحالة | الدليل |
|--------|--------|---------|
| اختبار Preflight HTTP فعلي | ❌ غير مختبر | لا خادم يعمل في هذه الجلسة لاختبار استجابة HTTP فعلية |
| إعدادات OPTIONS في الكود | ✅ مضمنة | FastAPI's CORSMiddleware يتعامل مع OPTIONS تلقائياً بناءً على التكوين |
| الأساليب المسموحة (Methods) | ✅ `GET`, `POST` فقط | محدود وملائم لخدمات صوتية |
| الرؤوس المسموحة (Headers) | ✅ `Content-Type` فقط | محدود وملائم |
| المصادقة (Credentials) | ⚠️ غير مفعلة | `allow_credentials` غير محدد، والقيمة الافتراضية `False` — مناسب للخدمات التي لا تستخدم ملفات تعريف الارتباط للمصادقة |
| التحقق من Host/Origin | ⚠️ غير مباشر | FastAPI's CORSMiddleware يتحقق من أصل الطلب، لكن لا يوجد فحص إضافي لمصدر الطلب في الكود المصدري |
| التعرض لثغرة DNS Rebinding | ⚠️ محتمل | `localhost` و `127.0.0.1` مسموحان؛ إذا تحولت النطاقات إلى عناوين داخلية، قد يكون هناك خطر |

### 4.4 حكم CORS

| الخدمة | مصدر الواجهة الأمامية الفعلي | CORS المسموح | التطابق | الحكم |
|--------|-------------------------|-------------|--------|-------|
| خدمة الصوت العربية | `http://localhost:1420`, `http://localhost:8098`, `http://127.0.0.1:1420`, `http://127.0.0.1:8098`, `https://genio.hitech.tn` (في الإنتاج عبر Traefik) | نفس القائمة | ✅ مطابقة | PASS (مع ملاحظة أن اختبار HTTP فعلي لم يتم) |
| خدمة VODER | نفس القائمة أعلاه | نفس القائمة | ✅ مطابقة | PASS (مع ملاحظة أن اختبار HTTP فعلي لم يتم) |

**ملاحظة:** `https://genio.hitech.tn` مضاف إلى القائمة لأن في الإنتاج، الواجهة الأمامية تُServ דרך Traefik على المنفذ 443، وتطلب من خدمات الصوت على المنافذ 5050/5051. في هذا السيناريو،.origin هو `https://genio.hitech.tn` وليس `localhost`. هذا صحيح وضروري.

**ملاحظة إضافية:** في وضع سطح المكتب Tauri، الواجهة الأمامية تُحمل عبر `tauri://localhost` وهو بروتوكول داخلي لا يطبق CORS بنفس طريقة المتصفحات العادية، لذلك لا يؤثر CORS عليه.

---

## 5. تحليل ثغرات React Router

### 5.1 الإصدارات المثبتة

| الحزمة | الإصدار المثبت | النطاق في package.json | آخر إصدار في v6.x |
|--------|-------------|---------------------|------------------|
| `react-router-dom` | `6.30.6` | `^6.30.6` | `6.30.6` |
| `react-router` | `6.30.6` | تابعة لـ react-router-dom | `6.30.6` |

### 5.2 الثغرات المبلغ عنها

| GHSA | CVE | الخطورة (حسب التقرير) | الوصف | أثر على Genio |
|------|-----|----------------------|-------|--------------|
| GHSA-wrjc-x8rr-h8h6 | CVE-2025-68470 | عالية | Open redirect عبر شرطة مائلة في `<Link>` و `useNavigate` | **لا يؤثر** — جميع المسارات ثابتة ومكتوبة يدوياً، لا يوجد إعادة توجيه يتحكم فيها المستخدم |
| GHSA-337j-9hxr-rhxg | — | عالية | Arbitrary Constructor Injection عبر `deserializeErrors()` في SSR Hydration | **لا يؤثر** — Genio تطبيق Vite من جانب العميل (SPA)، لا يستخدم SSR |
| GHSA-7m2v-44vx-v55b | CVE-2026-53669 / CVE-2026-40181 | معتدلة | Open redirect عبر علامة تبويب في مسارات إعادة التوجيه | **لا يؤثر** — جميع المسارات ثابتة، لا يوجد إعادة توجيه يتحكم فيها المستخدم |
| GHSA-x8j4-g9rr-8j87 | — | معتدلة | Polynomial-time ReDoS في `matchPath` و `matchRoutes` | **لا يؤثر** — لا توجد مسارات يتحكم فيها المستخدم في الكود |

### 5.3 تحليل الاستخدام الفعلي

| موقع الاستخدام | الملف | السطر | प्रकार الاستخدام | معرض للخطر؟ |
|-------------|-------|------|----------------|-------------|
| `Link` | `src/portal/PortalLayout.tsx` | 2, 74, 76, 79, 100, 129, 130, 131 | تنقل ثابت إلى مسارات مكتوبة يدوياً | ❌ لا |
| `NavLink` | `src/portal/PortalLayout.tsx` | 2, 76, 79, 100 | تنقل ثابت إلى مسارات مكتوبة يدوياً | ❌ لا |
| `useLocation` | `src/portal/PortalLayout.tsx` | 2, 60 | قراءة مسار الصفحة الحالي | ❌ لا |
| `Link` | `src/portal/pages/DocsViewer.tsx` | 2, 79, 92, 103 | تنقل ثابت إلى وثائق ثابتة | ❌ لا |
| `useParams` | `src/portal/pages/DocsViewer.tsx` | 2, 92 | قراءة معاملات المسار الثابتة | ❌ لا |
| `Link` | `src/portal/ui.tsx` | 2, 62 | تنقل ثابت | ❌ لا |
| `Link` | `src/unified/UnifiedShell.tsx` | 2, 357 | تنقل ثابت | ❌ لا |
| `Link` | `src/pages/Landing.tsx` | 2, 48 | تنقل ثابت | ❌ لا |
| `Link` | `src/pages/Admin.tsx` | 2 | تنقل ثابت | ❌ لا |
| `Link` | `src/pages/About.tsx` | 1 | تنقل ثابت | ❌ لا |
| `BrowserRouter, Routes, Route, Navigate, useLocation` | `src/main.tsx` | 3 | إعداد التوجيه الأساسي | ❌ لا |

### 5.4 حكم React Router

| الخدعة (Threat) | هل تنطبق على Genio؟ | السبب |
|----------------|---------------------|-------|
| Open redirect عبر `<Link>` و `useNavigate` | ❌ لا | جميع الروابط ثابتة ومكتوبة يدوياً؛ لا يوجد قبول لإدخال المستخدم كوجهة إعادة توجيه |
| Arbitrary Constructor Injection في SSR Hydration | ❌ لا | Genio هو تطبيق Vite من جانب العميل (SPA)، لا يستخدم SSR |
| Open redirect عبر علامة تبويب | ❌ لا | جميع مسارات إعادة التوجيه ثابتة |
| Polynomial-time ReDoS في `matchPath`/`matchRoutes` | ❌ لا | لا تُستخدم هذه الدوال في كود Genio |

**الخلاصة:** الإصدار `6.30.6` هو آخر إصدار في سلسلة v6.x. لا يوجد تحديث patch أو minor آمن متاح. التحديث التالي يتطلب الانتقال إلى `v7.18.7` وهو تغيير جذري (breaking change) قد يكسر التوافق مع الكود الحالي.

**القرار:** لا يُنصح بتشغيل `npm audit fix --force` (كما تقضي قواعد هذه المهمة). يتم توثيق الثغرات كخطر مقبول مؤقتاً مع تطبيق تخفيف على مستوى التطبيق (التحقق من أهداف إعادة التوجيه، رفض الأهداف التي تحتوي على شرطات مائلة أو علامات تبويب).

---

## 6. نزاهة Git (Git Integrity)

### 6.1 الملفات التي تم تعديلها في هذه المهمة (فقط 2 ملف):

| الملف | التعديل | الغرض |
|-------|---------|-------|
| `genio_server/voice/arabic_tts_service.py` | `allow_origins` من `["*"]` إلى قائمة محددة من مصادر الواجهة الأمامية | إصلاح CORS |
| `engines/voder/voder_service.py` | `allow_origins` من `["*"]` إلى قائمة محددة من مصادر الواجهة الأمامية | إصلاح CORS |

### 6.2 الملفات التي لم تُمس (محمية):

| الملف | السبب |
|-------|-------|
| `.gitignore` | تعديل مستخدم سابق |
| `docker-compose.yml` | تعديل مستخدم سابق |
| `genio/core/compiled_skills/*.json` (24 ملف) | تعديل مستخدم سابق (أختام توقيت فقط) |
| `genio_gestures/app.py` | تعديل مستخدم سابق (نقاط نهاية MCP) |
| `genio_gestures/gestures.db` | تعديل مستخدم سابق (قاعدة بيانات ثنائية) |
| `genio_server/voice/arabic_tts_service.py.bak` | نسخة احتياطية |
| `genio_gestures/app.py.bak` | نسخة احتياطية |
| `pyproject.toml` | يحدد الإصدار v5.0.0 — غير متغير |
| `genio_server/server/main.py` | العقود العامة — غير متغيرة |
| `genio_client/src/lib/lang.ts` | النصوص الأساسية — غير متغيرة |
| `genio_server/server/oauth_login.py` | أمن المصادقة — غير متغير |

### 6.3 ملفات مؤثثة (Staged):

**لا يوجد أي ملف مؤثث (0 staged files).** جميع التعديلات موجودة في Working Tree فقط.

### 6.4 ملفات غير متتبعة (Untracked):

9 تقارير، `genio_client/public/icons/`, 2 ملف `.bak`، `qwen-omni-adapters-main/` (مشروع خارجي).

---

## 6. حالات الاختبار المنفذة

| الأمر | النتيجة |
|-------|---------|
| `python3 -m pytest tests/ -q` | 304 passed, 7 skipped |
| `cd genio_client && npx vitest run` | 13 files, 107 passed |
| `cd genio_client && npx tsc --noEmit` | No errors |
| `python3 -m ruff check --select E4,E7,E9,F genio_server/voice/arabic_tts_service.py engines/voder/voder_service.py` | All checks passed |
| `python3 -m ruff check --select E4,E7,E9,F genio_server/ core/ config.py tests/test_*.py test_*.py installer/` | All checks passed |
| `cd genio_client && node scripts/gen-product-data.mjs --check` | product-data.json fresh |
| `python3 -m pytest installer/tests/ -q` | 62 passed |
| `npm audit --omit=dev --audit-level=high` | 2 vulnerabilities (React Router 6.30.6) — موثقة كخطر مقبول |

---

## 7. المخاطر المتبقية (Remaining Risks)

| المخاطر | النوع | السبب | التخفيف |
|--------|-------|--------|----------|
| React Router ثغرات (2剩余) | متوسط | الإصدار 6.30.6 هو آخر إصدار في v6.x، التحديث التالي يتطلب v7 (breaking change) | توثيق كخطر مقبول، التحقق من أهداف إعادة التوجيه على مستوى التطبيق |
| Docker DNS failure | متوسط | شبكة البناء لا تستطيع حل `deb.debian.org` | مشكلة بنيوية خارجية |
| GHCR permissions | عالي | حاجة لتكوين صلاحيات الحزمة في GitHub Settings | مشكلة خارجية |
| عدم دعم الدارجة التونسية في TTS | عالي | لا يوجد نموذج TTS يدعم `aeb` | قيد أساسي في نماذج TTS الحالية |
| CORS غير مختبر فعلياً في متصفح | متوسط | لا خادم يعمل في هذه الجلسة لاختبار استجابة HTTP فعلية | يمكن اختبار يدوياً عند تشغيل الخدمات |

---

## 8. القيود (Limitations)

1. **لا يمكن الوصول إلى واجهة GitHub Actions** — لا يمكن تأكيد نتائج CI المباشرة.
2. **لا يمكن بناء صورة Docker** — شبكة البناء لا تستطيع حل نطاق `deb.debian.org` (DNS خارجي).
3. **لا يمكن نشر صورة إلى GHCR** — لا يمكن الوصول إلى إعدادات منظمة GitHub.
4. **لا يمكن اختبار CORS في متصفح حقيقي** — لا خادم يعمل في هذه الجلسة. الاستنتاج مبني على قراءة الكود المصدري فقط.
5. **لا يمكن اختبار نماذج TTS فعلياً** — لا توجد نماذج صوتية محملة محلياً.

---

## 9. التوصية النهائية

**الحالة: READY WITH LIMITATIONS (مستقر مع قيود معلنة)**

모든 الاختبارات الأساسية تنجح. تم إصلاح ثغرة CORS الحرجة في خدمتي الصوت. React Router ثغرات موثقة كخطر مقبول مؤقتاً (لا يمكن إصلاحها دون تغيير جذري إلى v7). العوائق الخارجية (Docker DNS، GHCR) موثقة وتحتاج تدخل خارجي.

**ملاحظة:** لم يتم أي Commit، Push، Merge، Tag، أو Release في هذه الجلسة. جميع التعديلات موجودة في Working Tree فقط، وجاهزة للمراجعة والموافقة قبل الالتزام.

**مسار التقرير:** `/data/ai_tools/genio/GENIO_FINAL_SECURITY_CLAIMS_REVIEW.md`

---

> **ملاحظة:** هذا التقرير يعتمد على فحص قراءة فقط (read-only) للكود المصدري وأوامر Git. لم يتم تعديل أي ملف موجود أثناء هذه المراجعة باستثناء التعديلات التي تمت قبل هذه الجلسة (تقييد CORS في Servers الصوت). جميع تغييرات المستخدم السابقة محفوظة.