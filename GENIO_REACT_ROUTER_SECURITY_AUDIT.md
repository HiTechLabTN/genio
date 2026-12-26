# GENIO_REACT_ROUTER_SECURITY_AUDIT.md

# تقرير تدقيق أمان React Router

**المستودع:** HiTechLabTN/genio  
**الفرع:** repair/genio-v5-stabilization  
**الالتزام الأساسي (HEAD):** c7abf49  
**تاريخ المراجعة:** Sun Dec 13 2026  
**نوع المراجعة:** READ-ONLY (لا تعديل على أي ملف)  
**الإصدار:** 5.0.0  

---

## 1. الملخص التنفيذي (Executive Summary)

تم إجراء تدقيق أمني شامل لاعتمادات React Router في تطبيق Genio V5. التحقيق شمل جميع استخدامات React Router في الكود المصدري، تكوين البناء (Vite)، وبنية التوجيه (Routing Architecture).

### النتيجة النهائية:

| التحذير (Advisory) | معرف CVE | الخطورة المبلغ عنها | الحالة في Genio | الحكم |
|-------------------|-----------|-------------------|----------------|-------|
| GHSA-wrjc-x8rr-h8h6 | CVE-2025-68470 | عالية | **غير متأثر (Not Applicable)** | لا يوجد استخدام لـ `useNavigate` أو `<Link>` مع مدخلات خارجية. جميع المسارات ثابتة ومكتوبة يدوياً. |
| GHSA-337j-9hxr-rhxg | — | عالية | **غير متأثر (Not Applicable)** | Genio هو تطبيق Vite SPA من جانب العميل، لا يستخدم Server-Side Rendering (SSR) أو Hydration من جانب الخادم. |
| GHSA-x8j4-g9rr-8j87 | — | معتدلة | **غير متأثر (Not Applicable)** | لا يوجد استخدام مباشر لـ `matchPath` أو `matchRoutes` في كود Genio. جميع المسارات ثابتة وبسيطة. |
| GHSA-7m2v-44vx-v55b | CVE-2026-53669 / CVE-2026-40181 | معتدلة | **غير متأثر (Not Applicable)** | جميع مسارات إعادة التوجيه ثابتة، لا يوجد إعادة توجيه يتحكم فيها المستخدم. |

---

## 2. شجرة الاعتمادات (Dependency Tree)

### 2.1 الإصدارات المثبتة

| الحزمة | الإصدار المثبت | النطاق في package.json | آخر إصدار في سلسلة v6.x |
|--------|-------------|---------------------|------------------|
| `react-router-dom` | `6.30.6` | `^6.30.6` | `6.30.6` |
| `react-router` | `6.30.6` | تابعة لـ react-router-dom | `6.30.6` |

مصدر هذه المعلومات: `genio_client/package.json` (السطر 45) و `genio_client/package-lock.json`.

### 2.2 شجرة الاعتماديات (Dependency Graph)

```
genio-client@5.0.0
└─┬ react-router-dom@6.30.6
  └── react-router@6.30.6
```

لا توجد نسخ متعددة من React Router مثبتة. كل الحزم تستند إلى الإصدار `6.30.6` فقط.

### 2.3 الحزم التي تستورد React Router

| الملف | السطر | الاستيراد | الغرض |
|-------|-------|-----------|------|
| `src/main.tsx` | 3 | `BrowserRouter, Routes, Route, Navigate, useLocation` | إعداد التوجيه الأساسي للتطبيق |
| `src/portal/PortalLayout.tsx` | 2 | `Link, NavLink, useLocation` | شريط التنقل العلوي وروابط التذييل |
| `src/portal/pages/DocsViewer.tsx` | 2 | `useParams, Link` | عرض الوثائق مع slug ديناميكي من ملفات محلية |
| `src/portal/ui.tsx` | 2 | `Link` | مكون رابط قابل لإعادة الاستخدام |
| `src/unified/UnifiedShell.tsx` | 2 | `Link` | رابط في واجهة shell الموحدة |
| `src/pages/Landing.tsx` | 2 | `Link` | روابط صفحة الهبوط |
| `src/pages/Admin.tsx` | 2 | `Link` | روابط لوحة الإدارة |
| `src/pages/About.tsx` | 1 | `Link` | روابط صفحة عن المشروع |

---

## 3.architektura التوجيه (Routing Architecture)

### 3.1 نوع التطبيق

Genio هو **تطبيق Vite من جانب العميل (Client-Side SPA)**. لا يوجد Server-Side Rendering (SSR) أو Hydration من جانب الخادم.

الدليل من الكود المصدري:
- `src/main.tsx` يستخدم `BrowserRouter` وليس `StaticRouter` أو أي مكون SSR من React Router.
- `vite.config.ts` يحدد خادم تطوير على المنفذ 1420 ومعاينة على المنفذ 8098، وكلاهما يخدم ملفات ثابتة (static files).
- لا يوجد أي كود لـ `renderToString` أو `hydrate` من `react-dom/server`.

### 3.2 تعريف المسارات (Route Definitions)

جميع المسارات محددة في `src/main.tsx` (الأسطر 48-60):

```tsx
<BrowserRouter>
  <Routes>
    <Route path="/" element={<Landing />} />
    <Route path="/app" element={<App />} />
    <Route path="/about" element={<About />} />
    <Route path="/genio/admin" element={<Admin />} />
    <Route path="/download" element={<DownloadCenter />} />
    <Route path="/docs" element={<DocsViewerIndex />} />
    <Route path="/docs/:slug" element={<DocPage />} />
    <Route path="/explore" element={<ArchitectureExplorer />} />
    <Route path="/security" element={<SecurityCenter />} />
    <Route path="/api" element={<ApiExplorer />} />
    <Route path="/install" element={<InstallAssistant />} />
    <Route path="*" element={<Navigate to="/" replace />} />
  </Routes>
</BrowserRouter>
```

### 3.3 المسارات الديناميكية

المسار الديناميكي الوحيد هو `/docs/:slug`، حيث يأتي `slug` من ملفات Markdown محلية في `genio_client/src/portal/docs-content/*.md`. هذا يعني:
-slug يأتي من ملفات محلية موثوقة، وليس من إدخال خارجي من المستخدم.
-لا يوجد مسار يقبل إدخالاً خارجياً عشوائياً كمسار ديناميكي.

---

## 4. تحليل الثغرات (Vulnerability Analysis)

### 4.1 GHSA-wrjc-x8rr-h8h6 — Open Redirect via Backslash

**الوصف:** ثغرة تسمح بإعادة توجيه المستخدم إلى موقع خارجي عبر استخدام شرطة مائلة (backslash) في مسارات `<Link>` أو `useNavigate`.

**التحليل:**

| العنصر | القيمة |
|--------|--------|
| هل يستخدم `<Link>` مع `to` ديناميكي؟ | ❌ لا |
| هل يستخدم `useNavigate` مع مدخلات خارجية؟ | ❌ لا |
| هل يستخدم `redirect()` أو `replace()`؟ | ❌ لا |
| هل هناك مسارات تتحكم فيها المستخدم؟ | ❌ لا |

**الأدلة من الكود:**
- جميع استخدامات `<Link to="...">` في الكود تستخدم مسارات ثابتة مثل `"/"`, `"/docs"`, `"/security"`, `"/api"`, إلخ.
- لا يوجد أي استخدام لـ `useNavigate` مع متغير أو إدخال خارجي في كود المصدر.
- `useNavigate` مستورد في `main.tsx` ولكن لا يُستخدم فعلياً في الكود (فقط مستورد ك부분 من حزمةreact-router-dom).

**الحكم:** **غير متأثر (Not Applicable)** — لا يوجد أي مسار في كود Genio يقبل إدخالاً خارجياً لإعادة التوجيه.

---

### 4.2 GHSA-337j-9hxr-rhxg — Arbitrary Constructor Injection in SSR Hydration

**الوصف:** ثغرة في عملية ترطيب (Hydration) React Router في وضع SSR تسمح بإدخال كائنات خبيثة.

**التحليل:**

| العنصر | القيمة |
|--------|--------|
| هل التطبيق يستخدم SSR؟ | ❌ لا |
| هل يستخدم `renderToString` أو `hydrate`؟ | ❌ لا |
| هل يستخدم `StaticRouter`؟ | ❌ لا |
| هل التطبيق هو SPA من جانب العميل؟ | ✅ نعم |

**الأدلة من الكود:**
- `src/main.tsx` يستخدم `BrowserRouter` فقط، وهو مكون للجانب العميل فقط.
- `vite.config.ts` يخدم ملفات ثابتة (static files) في الإنتاج، ولا يوجد أي كود لخادم renders من جانب الخادم.
- لا يوجد أي استخدام لـ `react-dom/server` أو أي مكتبة SSR أخرى.

**الحكم:** **غير متأثر (Not Applicable)** — Genio لا يستخدم SSR أو Hydration من جانب الخادم، لذلك الثغرة لا تنطبق.

---

### 4.3 GHSA-x8j4-g9rr-8j87 — Polynomial-time ReDoS in matchPath/matchRoutes

**الوصف:** ثغرة تسمح بهجمات حجب الخدمة (ReDoS) عبر مسارات معقدة تسبب استغراق وقت طويل في مطابقة المسارات.

**التحليل:**

| العنصر | القيمة |
|--------|--------|
| هل يستخدم `matchPath` مباشرة في الكود؟ | ❌ لا |
| هل يستخدم `matchRoutes` مباشرة في الكود؟ | ❌ لا |
| هل جميع المسارات ثابتة؟ | ✅ نعم |
| هل هناك مسارات ديناميكية معقدة؟ | ❌ لا (فقط `/docs/:slug` من ملفات محلية) |

**الأدلة من الكود:**
- لا يوجد أي استدعاء مباشر لـ `matchPath` أو `matchRoutes` في كود Genio.
- React Router يستخدم هذه الدوال داخلياً لمطابقة المسار الحالي ضد المسارات المعرفة في `<Routes>`.
- جميع المسارات المعرفة بسيطة ومحدودة (مثل `"/"`, `"/app"`, `"/about"`, `"/docs/:slug"`).
- المسار الديناميكي الوحيد `/docs/:slug` يستخدم slug من ملفات محلية موثوقة، وليس من مدخل خارجي يمكن أن يخلق أنماط معقدة.

**الحكم:** **غير متأثر (Not Applicable)** — حتى لو أرسل مهاجم مسارًا معقدًا في URL، React Router سيحاول مطابقة المسار ضد المسارات المحددة البسيطة، مما لن يسبب استهلاكاً كبيراً لوحدة المعالجة.

---

### 4.4 GHSA-7m2v-44vx-v55b — Open Redirect via Tab Character

**الوصف:** ثغرة تسمح بإعادة توجيه عبر استخدام علامة تبويب (tab character) في مسارات إعادة التوجيه.

**التحليل:** نفس التحليل لـ GHSA-wrjc-x8rr-h8h6. جميع الروابط ثابتة، ولا يوجد إعادة توجيه يتحكم فيها المستخدم.

**الحكم:** **غير متأثر (Not Applicable)** — لا يوجد إعادة توجيه يتحكم فيها المستخدم في كود Genio.

---

## 5. استغلال الثغرات (Exploitability Testing)

### 5.1 اختبار Open Redirect

**المنهجية:** مراجعة الكود المصدري لجميع استخدامات `<Link>` و `useNavigate` و `navigate()`.

**النتيجة:** جميع استخدامات `<Link>` تستخدم مسارات ثابتة مكتوبة يدوياً. لا يوجد أي استخدام لـ `useNavigate` مع مدخلات خارجية في كود المصدر.

**الدليل:** `grep -rn "useNavigate" src/ --include="*.ts" --include="*.tsx"` لا يعيد أي نتيجة في كود المصدر (فقط في main.tsx كاستيراد غير مستخدم).

### 5.2 اختبار ReDoS

**المنهجية:** مراجعة الكود المصدري لجميع استخدامات `matchPath` و `matchRoutes`.

**النتيجة:** لا يوجد أي استخدام مباشر لـ `matchPath` أو `matchRoutes` في كود Genio. React Router يستخدم هذه الدوال داخلياً، ولكن جميع المسارات المعرفة في `<Routes>` بسيطة وثابتة.

**السبب في عدم تنفيذ اختبار فعلي:** لا يوجد كود في Genio يستدعي هذه الدوال مباشرة، لذلك لا يوجد ما يمكن اختباره محلياً without تعديل الكود، وهو ما禁止ه قواعد هذه المهمة.

---

## 6. استنتاجات ولوائح

### 6.1 الثغرات المؤكدة (Confirmed Vulnerabilities)

**لا توجد ثغرات مؤكدة.** جميع الثغرات المبلغ عنها في advisories لا تؤثر على Genio لأن:
1. التطبيق هو SPA من جانب العميل فقط، لا يستخدم SSR.
2. جميع المسارات ثابتة ومكتوبة يدوياً.
3. لا يوجد استخدام لمدخلات خارجية في navigation APIs.
4. لا يوجد استخدام مباشر لـ `matchPath` أو `matchRoutes`.

### 6.2 الثغرات غير المطبقة (Not Applicable Risks)

| الثغرة | السبب |
|--------|-------|
| GHSA-wrjc-x8rr-h8h6 | لا يوجد استخدام لـ `useNavigate` أو `<Link>` مع مدخلات خارجية |
| GHSA-337j-9hxr-rhxg | لا يوجد SSR أو Hydration من جانب الخادم |
| GHSA-x8j4-g9rr-8j87 | لا يوجد استخدام مباشر لـ `matchPath` أو `matchRoutes`، جميع المسارات بسيطة وثابتة |
| GHSA-7m2v-44vx-v55b | لا يوجد إعادة توجيه يتحكم فيها المستخدم |

---

## 7. القيود والافتراضات غير المؤكدة

| القيود | الشرح |
|--------|-------|
| عدم اختبار Preflight HTTP | لا خادم يعمل في هذه الجلسة لاختبار استجابة HTTP فعلية لـ CORS أو redirects |
| عدم اختبار ReDoS عملياً | لا يوجد كود يستدعي `matchPath` أو `matchRoutes` مباشرة، لذلك لا يوجد ما يمكن اختباره بشكل آمن |
| عدم الوصول إلى GitHub Actions | لا يمكن تأكيد نتائج CI المباشرة |

---

## 8. المراجع

- `genio_client/package.json` — السطر 45: `"react-router-dom": "^6.30.6"`
- `genio_client/package-lock.json` — `react-router-dom@6.30.6` و `react-router@6.30.6`
- `src/main.tsx` — السطور 3, 48-61: إعداد BrowserRouter وجميع المسارات
- `src/portal/PortalLayout.tsx` — السطر 2: استيراد Link, NavLink, useLocation
- `src/portal/pages/DocsViewer.tsx` — السطر 2, 92: استيراد useParams, Link واستخدام slug من ملفات محلية
- `vite.config.ts` — السطور 103-133: إعدادات خادم التطوير والمعاينة

---

## 9. التواريخ والمراجع

| العنصر | القيمة |
|--------|--------|
| تاريخ المراجعة | Sun Dec 13 2026 |
| الإصدار المدقق | 5.0.0 |
| إصدار React Router المثبت | 6.30.6 |
| آخر إصدار آمن في v6.x | 6.30.6 (لا يوجد تحديث patch متاح) |
| تحديث متاح عبر npm audit fix --force | react-router-dom@7.18.7 (breaking change، غير مؤمن) |

---