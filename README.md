# Snapbite (سناب بايت)

تطبيق تتبع سعرات بالذكاء الاصطناعي: صوّر الوجبة، وتتحسب السعرات والماكروز. React Native (Expo) + Cloudflare Workers + D1 + RevenueCat.

> **حالة الكود:** اختبارات المنطق (`npm test`) ناجحة، وفحص الأنواع نظيف في التطبيق والسيرفر، وحزمة Android بتتبني (`npx expo export`)، والـ API اتجرّب كامل على D1 محلي (`server/scripts/smoke.mjs`). لكن **التطبيق نفسه لسه ما اتشغّلش على جهاز**، فتوقّع تصلّح شوية أخطاء أول تشغيل.

## الأجزاء
- `app/` شاشات expo-router: `(auth)` دخول + إعداد أولي، `(tabs)` رئيسية/مجتمع/تقدم/حساب، `scan`، `search`، `result`، `paywall`.
- `src/lib/` عميل الـ API (`api.ts`)، حساب الأهداف، الوجبات، RevenueCat.
- `server/` الـ API على Cloudflare Workers:
  - `src/index.ts` كل الـ endpoints: حسابات، وجبات، وزن، بحث أكلات، مسح الصور، مجتمع، اشتراكات، حذف الحساب.
  - `src/auth.ts` تشفير كلمات السر (PBKDF2) والـ tokens.
  - `src/logic.ts` منطق نقي متختبر: تحليل رد النموذج، مطابقة الأكلات، الاشتراكات، توقيت القاهرة.
  - `migrations/0001_init.sql` جداول D1 + 16 أكلة مصرية (قيم تقديرية، راجعها).
  - `src/google.ts` التأكد من توكنز الدخول بـ Google.
  - `migrations/0002_google.sql` ربط الحسابات بـ Google.
  - `scripts/smoke.mjs` و`scripts/google-smoke.mjs` اختبار شامل للـ API على سيرفر شغّال.

## السيرفر (Cloudflare)
محتاج حساب Cloudflare مجاني. كل الأوامر من فولدر `server/`:

```bash
cd server
npm install
npx wrangler login                      # بيفتح المتصفح لتسجيل الدخول في Cloudflare
npx wrangler d1 create snapbite         # انسخ database_id اللي بيطلع وحطه في wrangler.toml
npm run db:migrate:remote               # ينشئ الجداول ويضيف الأكلات
npx wrangler secret put VISION_API_KEY  # مفتاح Anthropic من console.anthropic.com
npm run deploy                          # بيطبع عنوان السيرفر: https://snapbite-api.<اسمك>.workers.dev
```

حط العنوان اللي طلع في `.env` بتاع التطبيق كـ `EXPO_PUBLIC_API_URL`.

**الإعدادات في `wrangler.toml`:**
- `VISION_MODEL`: الافتراضي `claude-opus-5-5`. لو عايز تكلفة أقل لكل مسحة جرّب `claude-sonnet-5-5` أو `claude-haiku-5-5`، وقارن الدقة على صور أكل حقيقية قبل ما تثبّت الاختيار.
- `RESEND_FROM`: لاسترجاع كلمة السر بالإيميل (اختياري، تحت).

**التحليل:** بيستخدم Anthropic SDK مع structured outputs (رد JSON مضمون الشكل)، ومفعّل فيه server-side fallback: لو النموذج رفض الطلب، الـ API يعيده على نموذج بديل تلقائياً.

**التشغيل محلياً:**
```bash
cd server
npm run db:migrate:local
echo 'VISION_API_KEY=sk-ant-...' > .dev.vars   # الملف ده مش بيترفع على git
npm run dev                                     # http://127.0.0.1:8787
node scripts/smoke.mjs                          # في terminal تاني
```

### الحدود المجانية في Cloudflare
- Workers: 100 ألف طلب في اليوم.
- D1: 5 جيجا، ومفيش حد على عدد المشاريع زي Supabase، ومش بيتوقف لو مفيش نشاط.
- كل طلب ليه 10 ms من وقت المعالج في الباقة المجانية. تشفير كلمة السر عند الدخول والتسجيل بياخد حوالي 8 ms، فمظبوط عليها. لو ظهر خطأ 1102 في الدخول، الباقة المدفوعة (5 دولار في الشهر) بتحلها، وتقدر وقتها ترفع `PBKDF2_ITERATIONS` في `server/src/auth.ts` والحسابات القديمة هتتحدّث لوحدها مع أول دخول.

### صور الوجبات
بتتحفظ **على الموبايل بس** (مش بتترفع)، فمش محتاجين تخزين على السيرفر. لو المستخدم غيّر الموبايل، الوجبات بتفضل بس من غير صورها.

### استرجاع كلمة السر (اختياري)
مقفول لحد ما تظبطه. بيبعت كود 6 أرقام بالإيميل عن طريق [Resend](https://resend.com) (مجاني لحد 100 إيميل في اليوم):
1. اعمل حساب في Resend وأكّد الدومين بتاعك.
2. `npx wrangler secret put RESEND_API_KEY`
3. حط في `wrangler.toml`: `RESEND_FROM = "Snapbite <no-reply@yourdomain.com>"` واعمل `npm run deploy`.

### الدخول بحساب Google (اختياري)
زرار "المتابعة بحساب Google" بيظهر جنب الإيميل وكلمة السر لما تظبط الخطوات دي. من غيرها الزرار مخفي والتطبيق شغّال عادي بالإيميل.

من [Google Cloud Console](https://console.cloud.google.com) (مجاني):
1. اعمل مشروع، وبعدين **APIs & Services ← OAuth consent screen**: اسم التطبيق، إيميل الدعم، ولينك سياسة الخصوصية. اختار External واعمل Publish.
2. **Credentials ← Create credentials ← OAuth client ID ← Web application**. انسخ الـ Client ID وحطه في المكانين:
   - `.env` في التطبيق: `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID=...` (ولـ EAS: `eas env:create`)
   - `server/wrangler.toml`: `GOOGLE_CLIENT_IDS = "..."` وبعدين `npm run deploy`
3. **Create credentials ← OAuth client ID ← Android**: الـ package `com.snapbite.app`، والـ SHA-1 بتاع المفتاح اللي الـ APK متوقّع بيه:
   - بناء EAS: `eas credentials -p android` بيعرض الـ SHA-1.
   - بناء محلي (`npx expo run:android`): `cd android && ./gradlew signingReport`.
   - لما تنشر على Google Play: ضيف كمان SHA-1 بتاع App signing key من Play Console ← Setup ← App signing.

   اعمل Android client لكل SHA-1. لو الـ SHA-1 ناقص، الدخول بيفشل بـ `DEVELOPER_ERROR`.

**إزاي بيشتغل:** التطبيق بياخد ID token من Google ويبعته لـ `/auth/google`. السيرفر بيتأكد من توقيع Google (بالمفاتيح العامة بتاعتها) ومن إن التوكن معمول لتطبيقنا وما انتهاش وإن الإيميل متأكَّد منه، وبعدين يدخّل المستخدم أو يعمله حساب.

**لو الإيميل عليه حساب بكلمة سر:** الحسابين بيتربطوا، وكلمة السر القديمة وكل جلسات الدخول القديمة بتتلغي. ده مقصود: التسجيل بالإيميل مش بيتأكد من الإيميل، فاللي عمل كلمة السر ممكن ما يكونش صاحب الإيميل، لكن Google أكّدت إن اللي داخل دلوقتي هو صاحبه. التطبيق بيقول للمستخدم يعمل كلمة سر جديدة من "نسيت كلمة السر" لو عايز.

**iPhone (بعدين):** محتاج iOS OAuth client، وإضافة الـ plugin في `app.json`: `["@react-native-google-signin/google-signin", { "iosUrlScheme": "com.googleusercontent.apps.<...>" }]`. وقواعد App Store بتطلب "Sign in with Apple" لو فيه دخول بـ Google، والسيرفر جاهز له (جدول `identities`).

**تجربته محلياً من غير Google:** `server/scripts/google-smoke.mjs` بيلعب دور Google (بيعمل مفتاح ويوقّع بيه توكنز)، والتعليمات في أول الملف.

### إضافة أكلات
المستخدمين مش بيقدروا يضيفوا أكلات للقاعدة العامة. الإضافة من لوحة Cloudflare (D1 ← snapbite ← Console) أو:
```bash
npx wrangler d1 execute snapbite --remote --command "INSERT INTO foods (name_ar, name_en, kcal_100, protein_100, carbs_100, fat_100, default_grams) VALUES ('مسقعة', 'Moussaka', 120, 3, 9, 8, 200)"
```
الأصناف اللي ليها تطابق في القاعدة بتاخد قيمها. اللي مالهاش تطابق بتاخد تقدير النموذج من الصورة وبتتعلّم "تقديري" عشان المستخدم يراجعها.

## التطبيق
```bash
npm install
cp .env.example .env          # حط EXPO_PUBLIC_API_URL ومفاتيح RevenueCat
npm test                      # اختبارات المنطق
npm run typecheck
npx expo prebuild && npx expo run:android   # الدفع يحتاج dev build، مش Expo Go
```
`package-lock.json` متثبّت عشان النسخ تفضل ثابتة. نسخ React Navigation متثبّتة في `overrides` في `package.json` لأن expo-router 4 بيعتمد على نسخها القديمة.

## الدفع (RevenueCat)
1. أنشئ التطبيقين (iOS/Android) في RevenueCat، وضيف منتجين اشتراك (شهري + سنوي) في App Store Connect و Google Play.
2. أنشئ entitlement اسمه **`plus`** (لازم يطابق `ENTITLEMENT` في `src/lib/purchases.ts` و`ENTITLEMENT_ID` في `server/src/index.ts`) واربط المنتجين، وحطهم في offering الـ `current` كـ Monthly و Annual.
3. أسرار السيرفر:
   ```bash
   npx wrangler secret put REVENUECAT_WEBHOOK_SECRET   # أي نص طويل عشوائي
   npx wrangler secret put REVENUECAT_API_KEY          # Secret API key (v1) من RevenueCat ← Project settings ← API keys
   ```
4. Integrations ← Webhooks: URL = `https://snapbite-api.<اسمك>.workers.dev/billing/webhook`، و Authorization header = `Bearer <REVENUECAT_WEBHOOK_SECRET>`.
5. حط مفاتيح SDK العامة في `.env`. الأسعار بتتعرض من المتجر. التطبيق بيعمل `logIn(userId)` عشان الـ webhook يعرف الاشتراك بتاع مين.
6. بعد الشراء أو الاسترجاع، التطبيق بينادي `/billing/sync` اللي بيسأل RevenueCat مباشرة، فالاشتراك بيتفعّل فوراً. وحدث `TRANSFER` (استرجاع على حساب جديد) بيتزامن بنفس الطريقة.
7. اختبر بـ sandbox/license testers قبل النشر.

## الحد المجاني
3 مسحات/يوم بتوقيت القاهرة. السيرفر هو اللي بيعدّ (بأمر واحد ذرّي في D1)، مش التطبيق. لو فشل التحليل بيتم رد المسحة.

## الأمان
- كلمات السر متشفرة بـ PBKDF2-SHA256 بملح عشوائي. الـ tokens عشوائية (256 bit) والسيرفر بيخزّن الـ hash بتاعها بس، وفي الموبايل محفوظة في SecureStore.
- الدخول بيتقفل ربع ساعة بعد 10 محاولات غلط لنفس الإيميل.
- كل endpoint بيفلتر بالـ user_id من الـ token، فمحدش يقدر يقرا أو يمسح بيانات حد تاني (متجرّب في `smoke.mjs`).
- مفيش تأكيد للإيميل عند التسجيل بالإيميل. الدخول بـ Google بيتأكد من الإيميل.

## لسه ناقص / قرارات عليك
- لينكات الخصوصية والشروط في `account.tsx` placeholder (`example.com`)؛ المتاجر بتطلبها.
- الباركود، التعليقات في المجتمع، الإشعارات، الأوفلاين: مش متنفّذة.
- جودة تحليل الصور وأحجام الحصص محتاجة اختبار حقيقي على أكل مصري؛ قاعدة الأكلات صغيرة (16 صنف) وكل ما تكبر كل ما الأرقام تبقى أدق.
- أيقونة التطبيق والـ splash مش موجودين.
- الأرقام تقديرية وليست نصيحة طبية.

## بناء APK
الطريقة الأسهل: EAS على سيرفرات Expo (مجاني، من غير ما تثبّت Android SDK). من جهازك، في فولدر المشروع:
```bash
npm install
npm i -g eas-cli
eas login                                  # حساب Expo
eas init                                   # بيربط المشروع بحسابك (مرة واحدة)
# عدّل eas.json ← build.preview.env.EXPO_PUBLIC_API_URL لعنوان السيرفر بتاعك (من نشر Cloudflare)
eas build -p android --profile preview     # يطلع لينك تحميل APK
```
- `EXPO_PUBLIC_API_URL` و`EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID` قيم عامة وبتتحط جوه التطبيق وقت البناء، فمكانها `eas.json` (مش أسرار).
- الـ keystore بيتولّد ويتخزّن عند Expo أول مرة. الـ SHA-1 بتاعه (لـ Google sign-in): `eas credentials -p android`.
- اتحذف `expo-image-picker` واتبدّل بـ `react-native-image-picker` لأن مكتبة القص بتاعة الأول (`Android-Image-Cropper`) بتتحمّل من JitPack. EAS ما عندوش المشكلة دي، بس التبديل شغّال في الحالتين.

بناء محلي (محتاج Android SDK وJDK 17): `npx expo prebuild -p android` وبعدين `cd android && ./gradlew assembleRelease`. لو ضبطت `SNAPBITE_KEYSTORE` و`SNAPBITE_KEYSTORE_PASSWORD` الـ plugin (`plugins/withReleaseSigning.js`) بيوقّع بمفتاحك، ولو لأ بيوقّع بمفتاح debug.
