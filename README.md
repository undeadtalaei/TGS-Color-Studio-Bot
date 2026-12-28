# TGS Color Studio Bot & Mini App API

بک‌اند فوق‌سبک TypeScript (بر پایه **Hono** و Web Standard APIs) برای اتصال [TGS Color Studio](https://undeadtalaei.github.io/TGS-Color-Studio/) به تلگرام — آماده دیپلوی همزمان روی **Cloudflare Workers** و **Vercel**.

## امکانات

* **وبهوک ربات تلگرام (`POST /webhook`):** دریافت استیکر متحرک (`.tgs`)، ایموجی کاستوم یا لینک پک (`t.me/addstickers/...` و `t.me/addemoji/...`) و ارسال دکمه `web_app` برای باز کردن مستقیم همان پک داخل استودیو.
* **احراز هویت امن `initData` (Web Crypto HMAC-SHA256):** اعتبارسنجی امضا و تازگی `auth_date` روی تمام مسیرهای `/api/*`.
* **پروکسی استریم باینری (`GET /api/pack/:name` و `GET /api/file/:file_id`):** ارسال فایل‌های `.tgs` مستقیم به مرورگر بدون اینکه `BOT_TOKEN` هرگز سمت کلاینت برود.
* **ساخت و انتشار خودکار پک (`POST /api/publish`):** پشتیبانی از ساخت پک جدید با `createNewStickerSet` و افزودن تکه‌تکه بقیه استیکرها با `addStickerToSet` (شامل بررسی هدر gzip، سقف ۶۴ کیلوبایت، کنترل مالکیت پک و مدیریت Flood Control تلگرام).

## متغیرهای محیطی (Environment Variables)

| متغیر | الزامی | توضیح |
| :--- | :---: | :--- |
| `BOT_TOKEN` | بله | توکن ربات از `@BotFather` |
| `WEBHOOK_SECRET` | پیشنهادی | رشته تصادفی برای محافظت از مسیر `/webhook` |
| `MINI_APP_URL` | خیر | آدرس مینی‌اپ (پیش‌فرض: `https://undeadtalaei.github.io/TGS-Color-Studio/`) |
| `PUBLIC_API_URL` | پیشنهادی | آدرس HTTPS همین سرور بعد از دیپلوی |
| `ALLOWED_ORIGINS` | خیر | دامنه‌های مجاز CORS (پیش‌فرض: `https://undeadtalaei.github.io`) |
| `BOT_USERNAME` | خیر | یوزرنیم ربات بدون `@` (در صورت خالی بودن خودکار از `getMe` خوانده می‌شود) |

## دیپلوی روی Cloudflare Workers (پیشنهادی)

```bash
npm install
npx wrangler secret put BOT_TOKEN
npx wrangler secret put WEBHOOK_SECRET
npm run deploy:cf
```

## دیپلوی روی Vercel

1. مخزن را در داشبورد Vercel ایمپورت کن (نیازی به تنظیم Build Command نیست؛ `vercel.json` و `api/index.ts` آماده هستند).
2. در بخش **Settings -> Environment Variables** مقادیر `BOT_TOKEN`، `WEBHOOK_SECRET` و `PUBLIC_API_URL` را ثبت کن و Deploy بزن.

## ثبت وبهوک و دکمه منوی مینی‌اپ در تلگرام

بعد از دیپلوی، فقط یک بار این دستور را اجرا کن:

```bash
BOT_TOKEN="توکن_ربات" \
PUBLIC_API_URL="https://آدرس-سرور-دیپلوی-شده" \
WEBHOOK_SECRET="رشته-محرمانه" \
npm run setup:webhook
```

## تست و توسعه محلی

```bash
npm install
npm run typecheck
npm test
```
