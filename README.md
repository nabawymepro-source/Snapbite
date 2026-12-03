# Snapbite (سناب بايت)

تطبيق تتبع سعرات بالذكاء الاصطناعي: صوّر الوجبة، وتتحسب السعرات والماكروز. React Native (Expo) + Supabase + RevenueCat.

> **حالة الكود:** اتكتب بدون تشغيل (بيئة الكتابة ما كانش فيها نت لتثبيت الحزم). اختبارات المنطق النقي (`npm test`) نجحت، وفحص syntax نظيف، لكن **التطبيق نفسه ما اتشغّلش على جهاز**. توقّع تصلّح شوية أخطاء أول تشغيل.

## الأجزاء
- `app/` شاشات expo-router: `(auth)` دخول + إعداد أولي، `(tabs)` رئيسية/مجتمع/تقدم/حساب، `scan`، `search`، `result`، `paywall`.
- `src/lib/` عميل Supabase، حساب الأهداف، الوجبات، RevenueCat.
- `supabase/migrations/0001_init.sql` الجداول + RLS + دالة الحد اليومي + bucket الصور + 16 أكلة مصرية (قيم تقديرية، راجعها).
- `supabase/functions/` `analyze-meal` (تحليل الصورة + الحد اليومي)، `revenuecat-webhook` (يكتب الاشتراك)، `delete-account`.

## التشغيل
```bash
npm install
npx expo install --fix        # يظبط نسخ الحزم على نسخة Expo
cp .env.example .env          # املا المفاتيح
npm test                      # اختبارات المنطق
npx expo prebuild && npx expo run:android   # الدفع يحتاج dev build، مش Expo Go
```

## Supabase
1. أنشئ مشروع. شغّل `supabase/migrations/0001_init.sql` (SQL editor أو `supabase db push`).
2. Auth → فعّل Email. (اختياري: أوقف تأكيد الإيميل أثناء التطوير.)
3. الأسرار ثم النشر:
```bash
supabase secrets set VISION_API_KEY=... VISION_MODEL=claude-sonnet-4-5 REVENUECAT_WEBHOOK_SECRET=اختار_قيمة_طويلة
supabase functions deploy analyze-meal
supabase functions deploy delete-account
supabase functions deploy revenuecat-webhook --no-verify-jwt
```
`analyze-meal` يستدعي Anthropic Messages API؛ لو هتستخدم مزوّد تاني عدّل الـ fetch في `index.ts`.

## الدفع (RevenueCat)
1. أنشئ التطبيقين (iOS/Android) في RevenueCat، وضيف منتجين اشتراك (شهري + سنوي) في App Store Connect و Google Play.
2. أنشئ entitlement اسمه **`plus`** (لازم يطابق `ENTITLEMENT` في `src/lib/purchases.ts`) واربط المنتجين، وحطهم في offering الـ `current` كـ Monthly و Annual.
3. Integrations → Webhooks: URL = `https://<project>.supabase.co/functions/v1/revenuecat-webhook`، و Authorization header = `Bearer <REVENUECAT_WEBHOOK_SECRET>`.
4. حط مفاتيح SDK في `.env`. الأسعار بتتعرض من المتجر (مش مكتوبة في الكود). التطبيق بيعمل `logIn(supabaseUserId)` عشان الـ webhook يربط الاشتراك بالمستخدم.
5. اختبر بـ sandbox/license testers قبل النشر.

## الحد المجاني
3 مسحات/يوم، يتحقق منه السيرفر في `consume_scan` (ذرّي) حسب جدول `entitlements`، مش من التطبيق. لو فشل التحليل بيتم رد المسحة.

## لسه ناقص / قرارات عليك
- لينكات الخصوصية والشروط في `account.tsx` placeholder (`example.com`)؛ المتاجر بتطلبها.
- الباركود، التعليقات في المجتمع، الإشعارات، الأوفلاين: مش متنفّذة.
- جودة تحليل الصور وأحجام الحصص محتاجة اختبار حقيقي على أكل مصري؛ قاعدة الأكلات صغيرة وتحتاج توسيع.
- أيقونة التطبيق والـ splash مش موجودين.
- الأرقام تقديرية وليست نصيحة طبية.

## بناء APK
```bash
npm i -g eas-cli && eas login
eas build -p android --profile preview   # يطلع APK (مظبوط في eas.json)
```
