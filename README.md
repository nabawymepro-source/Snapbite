# Snapbite (سناب بايت)

تطبيق تتبع سعرات بالذكاء الاصطناعي: صوّر الوجبة، وتتحسب السعرات والماكروز. React Native (Expo) + Supabase + RevenueCat.

> **حالة الكود:** اختبارات المنطق (`npm test`) ناجحة، و`npm run typecheck` نظيف، والـ Edge Functions بتعدّي `deno check`، والـ migrations اتجربت على Postgres 16. لكن **التطبيق نفسه لسه ما اتشغّلش على جهاز**، فتوقّع تصلّح شوية أخطاء أول تشغيل.

## الأجزاء
- `app/` شاشات expo-router: `(auth)` دخول + إعداد أولي، `(tabs)` رئيسية/مجتمع/تقدم/حساب، `scan`، `search`، `result`، `paywall`.
- `src/lib/` عميل Supabase، حساب الأهداف، الوجبات، RevenueCat.
- `supabase/migrations/0001_init.sql` الجداول + RLS + دالة الحد اليومي + bucket الصور + 16 أكلة مصرية (قيم تقديرية، راجعها).
- `supabase/migrations/0002_fixes.sql` اليوم بتوقيت مصر، بحث عربي (`search_foods`)، قفل إضافة الأكلات على المستخدمين، قفل المجتمع على غير المسجّلين.
- `supabase/functions/` `analyze-meal` (تحليل الصورة + الحد اليومي)، `revenuecat-webhook` (يكتب الاشتراك)، `sync-entitlement` (يحدّث الاشتراك فوراً بعد الشراء)، `delete-account`.

## التشغيل
```bash
npm install
npx expo install --fix        # يظبط نسخ الحزم على نسخة Expo
cp .env.example .env          # املا المفاتيح
npm test                      # اختبارات المنطق
npx expo prebuild && npx expo run:android   # الدفع يحتاج dev build، مش Expo Go
```

## Supabase
1. أنشئ مشروع. شغّل `0001_init.sql` وبعده `0002_fixes.sql` من `supabase/migrations/` (SQL editor أو `supabase db push`).
2. Auth → فعّل Email. (اختياري: أوقف تأكيد الإيميل أثناء التطوير.)
3. الأسرار ثم النشر:
```bash
supabase secrets set VISION_API_KEY=... REVENUECAT_WEBHOOK_SECRET=اختار_قيمة_طويلة REVENUECAT_API_KEY=sk_...
supabase functions deploy analyze-meal
supabase functions deploy delete-account
supabase functions deploy sync-entitlement
supabase functions deploy revenuecat-webhook --no-verify-jwt
```
- `VISION_API_KEY`: مفتاح Anthropic API من console.anthropic.com.
- `VISION_MODEL` (اختياري): الافتراضي `claude-opus-5-5`. لو عايز تكلفة أقل لكل مسحة جرّب `claude-sonnet-5-5` أو `claude-haiku-5-5`، وقارن الدقة على صور أكل حقيقية قبل ما تثبّت الاختيار.
- `REVENUECAT_API_KEY`: الـ **Secret API key (v1)** من RevenueCat → Project settings → API keys. ده سر، مكانه Supabase بس، مش `.env`.

`analyze-meal` بيستخدم Anthropic SDK مع structured outputs (رد JSON مضمون الشكل)، ومفعّل فيه server-side fallback: لو النموذج رفض الطلب، السيرفر يعيده على نموذج بديل تلقائياً.

## الدفع (RevenueCat)
1. أنشئ التطبيقين (iOS/Android) في RevenueCat، وضيف منتجين اشتراك (شهري + سنوي) في App Store Connect و Google Play.
2. أنشئ entitlement اسمه **`plus`** (لازم يطابق `ENTITLEMENT` في `src/lib/purchases.ts`) واربط المنتجين، وحطهم في offering الـ `current` كـ Monthly و Annual.
3. Integrations → Webhooks: URL = `https://<project>.supabase.co/functions/v1/revenuecat-webhook`، و Authorization header = `Bearer <REVENUECAT_WEBHOOK_SECRET>`.
4. حط مفاتيح SDK في `.env`. الأسعار بتتعرض من المتجر (مش مكتوبة في الكود). التطبيق بيعمل `logIn(supabaseUserId)` عشان الـ webhook يربط الاشتراك بالمستخدم.
5. بعد الشراء أو استرجاع المشتريات، التطبيق بينادي `sync-entitlement` اللي بيسأل RevenueCat مباشرة، فالاشتراك بيتفعّل فوراً من غير ما يستنى الـ webhook. وحدث `TRANSFER` (استرجاع على حساب جديد) بيتزامن بنفس الطريقة.
6. اختبر بـ sandbox/license testers قبل النشر.

## الحد المجاني
3 مسحات/يوم بتوقيت القاهرة، يتحقق منه السيرفر في `consume_scan` (ذرّي) حسب جدول `entitlements`، مش من التطبيق. لو فشل التحليل بيتم رد المسحة.

## قاعدة الأكلات
الأصناف اللي ليها تطابق في جدول `foods` بتاخد قيمه. اللي مالهاش تطابق بتاخد تقدير النموذج من الصورة وبتتعلّم "تقديري" عشان المستخدم يراجعها. المستخدمين مش بيقدروا يضيفوا أكلات؛ الإضافة من لوحة Supabase.

## لسه ناقص / قرارات عليك
- لينكات الخصوصية والشروط في `account.tsx` placeholder (`example.com`)؛ المتاجر بتطلبها.
- الباركود، التعليقات في المجتمع، الإشعارات، الأوفلاين: مش متنفّذة.
- جودة تحليل الصور وأحجام الحصص محتاجة اختبار حقيقي على أكل مصري؛ قاعدة الأكلات صغيرة (16 صنف) وكل ما تكبر كل ما الأرقام تبقى أدق.
- أيقونة التطبيق والـ splash مش موجودين.
- الأرقام تقديرية وليست نصيحة طبية.

## بناء APK
```bash
npm i -g eas-cli && eas login
eas build -p android --profile preview   # يطلع APK (مظبوط في eas.json)
```
