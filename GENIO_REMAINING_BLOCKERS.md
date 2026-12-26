GENIO V5 - تقرير العوائق المتبقية (Remaining Blockers Report)
المستودع: HiTechLabTN/genio
الفرع: repair/genio-v5-stabilization
التاريخ: Sat Dec 12 2026

1. العوائق الخارجية (External Blockers - لا يمكن حلها في الكود)
=============================================================

EXT-01: Docker DNS failure
---------------------------
الخطورة: متوسط
المكون: Dockerfile.web (بناء صورة Docker)
الوصف: بناء Docker يفشل لأن الحاوية لا تستطيع حل نطاق deb.debian.org لتثبيت ffmpeg و curl.
الدليل: رسالة الخطأ "Temporary failure resolving 'deb.debian.org'" و "Unable to locate package ffmpeg".
السبب: مشكلة بنائية في شبكة البناء (DNS)، ليست مشكلة في كود Dockerfile.
الحل المطلوب: إصلاح DNS في بيئة البناء أو استخدام صورة أساسية (base image) تحتوي على ffmpeg و curl مسبقاً، أو تجاوز تثبيت هذه الحزم إذا كانت غير ضرورية للبناء.
حالة الحل: معلق - يحتاج تدخل من responsable البنية التحتية أو مسؤول النظام.

EXT-02: GHCR permission_denied: read_package
--------------------------------------------
الخطورة: عالي
المكون: .github/workflows/docker-publish.yml (نشر صورة Docker إلى GHCR)
الوصف: وظيفة النشر إلى GHCR تفشل بخطأ "denied: permission_denied: read_package".
الدليل: خطأ من Docker build-push-action عند محاولة push إلى ghcr.io/hitechlabtn/genio.
السبب: حزمة GHCR غير موجودة أو لا يملك مستودع HiTechLabTN/genio صلاحية الوصول إليها.
الحل المطلوب (تدخل مسؤول GitHub Organization):
  1. إنشاء الحزمة على: https://github.com/orgs/HiTechLabTN/packages/container/genio
  2. في إعدادات الحزمة (Package settings → Access control)، منح مستودع HiTechLabTN/genio صلاحية قراءة (أو كتابة)
  3. التأكد من أن رؤية الحزمة Public أو Internal (ليست Private ما لم يكن للتوكن صلاحية منظمة)
  4. التأكد من أن سر GITHUB_TOKEN يحتوي على نطاق packages: write
  5. إعادة تشغيل وظيفة docker-publish.yml بعد التكوين
حالة الحل: معلق - يحتاج تدخل من مسؤول منظمة GitHub.
توثيق: مضاف فيdocker-publish.yml ككتلة تعليق في بداية الملف.

EXT-03: React Router vulnerabilities (2剩余)
---------------------------------------------
الخطورة: متوسط
المكون: genio_client/package-lock.json (تبعيات الواجهة الأمامية)
الوصف: ثغرتان 남은 في react-router@6.30.6 (واحدة عالية، واحدة معتدلة):
- GHSA-wrjc-x8rr-h8h6 (CVE-2025-68470 bypass): Open redirect via backslash في <Link> و useNavigate
- GHSA-337j-9hxr-rhxg: Arbitrary Constructor Injection via deserializeErrors() في SSR Hydration
الدليل: نتيجة npm audit --omit=dev --audit-level=high تظهر 2 ثغرات متبقية.
السبب:fix متوفر فقط عبر npm audit fix --force، والذي سيقوم بتثبيت react-router-dom@7.18.7 (تغيير جذري/breaking change).
الحل المطلوب: قرار من فريق التطوير حول ما إذا كان التغيير الجذري مقبولاً. إذا تم الموافقة، تشغيل npm audit fix --force واختبار الواجهة الأمامية بشكل كامل. إذا لم يتم الموافقة، توثيق الثغرات كخطر مقبول مؤقتاً مع تطبيق تخفيف على مستوى التطبيق (التحقق من أهداف إعادة التوجيه، رفض الأهداف التي تحتوي على شرطات مائلة أو علامات تبويب).
حالة الحل: معلق - يحتاج قرار من فريق التطوير.
توثيق: مضاف في GENIO_REPAIR_EXECUTION_REPORT.md و GENIO_FINAL_VERIFICATION_REPORT.md.

EXT-04: Tunisian Arabic (aeb) not supported by TTS models
---------------------------------------------------------
الخطورة: عالي
المكون: genio_server/voice/arabic_tts_service.py، engines/voder/voder_service.py
الوصف: لا يوجد دعم للدارجة التونسية (aeb) في أي من نماذج TTS المستخدمة في Genio أو Mimvox.
الدليل:
- Qwen3-TTS (VODER) يدعم: auto, chinese, english, french, german, italian, japanese, korean, portuguese, russian, spanish - لا يدعم ar (العربية)
- MMS-TTS-ara (الجانب العربي): يدعم العربية الفصحى (arb) فقط، الدارجة التونسية مكتوبة بحروف عربية تكون "مفهومة لكنها ليست أصيلة باللهجة التونسية" (توثيق محدود في الكود)
- Mimvox OmniVoice: يدعم ar → arb (MSA) فقط، لا يدعم aeb
السبب: لا يوجد نموذج TTS في stack الحالي يدعم الدارجة التونسية تحديداً.
الحل المطلوب:
  1. البحث عن نموذج TTS يدعم الدارجة التونسية (aeb) أو لهجات تونسية أخرى
  2. أو تدريب نموذج TTS مخصص على بيانات دارجة تونسية
  3. أو قبول الحد الحالي (MSA فقط) وتوثيقه بوضوح للمستخدمين
حالة الحل: معلق - قيد أساسي لا يمكن حله بدون نموذج TTS يدعم الدارجة التونسية.

2. العوائق التقنية الداخلية (Internal Technical Blockers)
=========================================================

INT-01: GPU contention بين Ollama و VODER
-----------------------------------------
الخطورة: متوسط
المكون: engines/voder/voder_service.py و genio_server/core/agent_loop.py (Ollama)
الوصف: خدمة VODER تحتفظ بنموذج TTS في VRAM (سقف 3.2GB)، مما قد يتعارض مع Ollama/Qwen على بطاقات الرسومات الصغيرة (4-8GB).
الحل المقترح: تطبيق آلية مشاركة GPU أو تحميل/تفريغ النماذج بناءً على الطلب (lazy loading مع eviction).
حالة الحل: معلق - يحتاج دراسة تأثير الأداء وقياس الاستهلاك الفعلي.

INT-02: عدم وجود معالجة أخطاء واضحة عند انقطاع الخادم
-------------------------------------------------------
الخطورة: متوسط
المكون: genio_client/src/App.tsx
الوصف: عندما يكون الخادم غير متاح، تظهر شاشة "Connecting to Genio Cloud…" لفترة طويلة دون خيار واضح للتبديل إلى وضع محلي.
الحل المقترح: إضافة رسالة توضيحية واضحة وزر "إعادة المحاولة" أو "التبديل إلى وضع محلي" عندما يكون الخادم غير متاح لفترة طويلة.
حالة الحل: معلق - يحتاج تحسين في واجهة المستخدم (Batch 3 أو 4).

INT-03: عدم وجود اختبار لنموذج TTS العربي فعلياً
--------------------------------------------------
الخطورة: منخفض
المكون: tests/test_arabic_tts.py
الوصف: 6 من 8 اختبارات يتم تخطّيها (skipped) لأن خدمة TTS العربية (المنفذ 5051) غير شغالة في بيئة الاختبار.
الحل المقترح: تشغيل خدمة TTS العربية في بيئة الاختبار أو توفير محاكاة (mock) للاختبار.
حالة الحل: معلق - يحتاج تشغيل خدمة TTS العربية في CI أو توفير mock.

3. ملخص العوائق حسب الأولوية
=============================

عالي (2):
- EXT-02: GHCR permissions - يحتاج تكوين صلاحيات في GitHub Settings
- EXT-04: Tunisian Arabic not supported - قيد أساسي في نماذج TTS

متوسط (3):
- EXT-01: Docker DNS failure - مشكلة شبكة بناء
- EXT-03: React Router vulnerabilities - تحتاج قرار حول --force
- INT-01: GPU contention - يحتاج دراسة تأثير الأداء

منخفض (1):
- INT-02: UI error handling - يحتاج تحسين واجهة المستخدم
- INT-03: TTS test coverage - يحتاج تشغيل خدمة TTS في CI

4. توصية نهائية
================
يمكن دمج الفرع repair/genio-v5-stabilization إلى main بعد:
1. معالجة العوائق الخارجية (EXT-01, EXT-02) أو توثيقها كقيود معروفة
2. اتخاذ قرار حول EXT-03 (تغيير جذري أم خطر مقبول)
3. توثيق EXT-04 كقيود معروفة في وثائق المشروع

لا يجب دمج الفرع قبل حل العوائق عالية الخطورة (EXT-02, EXT-04) أو الحصول على موافقة صريحة على تجاوزها.