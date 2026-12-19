# علمني — من Webix

منصة مدرسين مصرية: المدرس يرفع المنهج (PDF/صور) أو يكتب الدرس أو يلصق النص، والـAI يطلع أسئلة متدرجة، لينك امتحان للطلبة، تصحيح آلي + تعديل المدرس، وتقرير فصل.

## التشغيل محليًا

```bash
npm install
npm run build
MONGODB_URI="..." AUTH_SECRET="..." GEMINI_API_KEY="..." npm start
```

## النشر على Render (خطة مجانية)

1. Repo: https://github.com/webixDev/alimni — Render يقرأ `render.yaml` ويعمل web service + Postgres مجاني.
2. حط `GEMINI_API_KEY` في Environment (والباقي متولّد تلقائيًا).
3. الاتصال الداخلي بـ Postgres مش محتاج SSL، فـ`PGSSL=disable`.

## الاختبارات

`npm test` بيشغّل قاعدة Postgres حقيقية محليًا (mongodb-memory-server) ويختبر المسار كامل:
تسجيل مدرسين، عزل بين المدرسين، توليد أسئلة بالـAI، تسليم طالب، تصحيح AI، تعديل مدرس، تقرير، وعدم تسريب أي مفتاح في ملفات المتصفح.

## الأمان

- كل استعلامات المدرس مربوطة بـ `teacherId` من التوكن (HMAC موقّع بـ `AUTH_SECRET`).
- لينك الطالب العام (`/api/public/exam/:token`) بيرجع الأسئلة بدون `correctIndex` أو `modelAnswer`، ومفيش أي endpoint بيرجع تسليمات طالب تاني.
- المفاتيح (`GEMINI_API_KEY`, `MONGODB_URI`, `AUTH_SECRET`) على السيرفر فقط.
