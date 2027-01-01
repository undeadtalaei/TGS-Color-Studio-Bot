# Bale Adapter Branch (`feat/bale-adapter`)

این شاخه برای پورت مرحله‌به‌مرحلهٔ هستهٔ `TGS-Color-Studio-Bot` به بله بدون تغییر در شاخهٔ اصلی `main` ساخته شده است.

## فایل‌ها
- `src/bale-adapter.ts`: کلاینت حداقلی Bot API بله (`sendMessage`, `getFile`, `downloadFile`)، بررسی سکرت Webhook و هندلر اولیهٔ `/start` و دریافت فایل.
- `src/bale-webhook.ts`: هندلر درخواست Webhook بله برای اتصال به سرور Hono/Vercel.
- `src/bale-publish-bridge.ts`: اتصال آداپتور بله به قوانین تم‌ها (۲۰۰ تم، ۴ رایگان، تم هوشمند پک باز)، قفل رنگ‌آمیزی آزادِ سطح ۵ و پیام‌های وضعیت صف انتشار `.tgs`.
- `tests/bale-adapter.test.ts`: تست‌های واحد برای قفل سطح ۵، دسترسی تم‌ها و تشخیص فایل `.tgs`.

## قدم‌های بعدی
1. تنظیم `BALE_BOT_TOKEN` و `BALE_WEBHOOK_SECRET` (و در صورت نیاز `BALE_API_BASE_URL`) در محیط اجرا.
2. تست واقعیِ ارسال و متحرک‌سازی `.tgs` در بله.
3. اتصال کامل به `PublishJobManager` و اجرای `tsc` + `npm test`.
