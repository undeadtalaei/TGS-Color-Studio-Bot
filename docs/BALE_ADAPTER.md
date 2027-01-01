# Bale Adapter Branch (`feat/bale-adapter`)

این شاخه برای پورت مرحله‌به‌مرحلهٔ هستهٔ `TGS-Color-Studio-Bot` به بله بدون تغییر در شاخهٔ اصلی `main` ساخته شده است.

## فایل‌های اضافه شده
- `src/bale-adapter.ts`: کلاینت حداقلی Bot API بله (`sendMessage`, `getFile`, `downloadFile`)، بررسی سکرت Webhook و هندلر اولیهٔ `/start` و دریافت فایل.
- `src/bale-webhook.ts`: هندلر درخواست Webhook بله برای اتصال به سرور Hono/Vercel.

## قدم‌های بعدی
1. تنظیم `BALE_BOT_TOKEN` و `BALE_WEBHOOK_SECRET` (و در صورت نیاز `BALE_API_BASE_URL`) در محیط اجرا.
2. تست واقعیِ ارسال و متحرک‌سازی `.tgs` در بله.
3. اتصال هستهٔ رنگ‌آمیزی (`tgs-analyzer.ts`) و صف پس‌زمینه (`publish-job-store.ts`).
