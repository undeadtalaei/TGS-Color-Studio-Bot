# Group Publish Readiness

ماژول `src/group-publish-readiness.ts` و تست‌های `tests/group-publish-readiness.test.ts` برای آماده‌سازی انتشار در گروه‌ها اضافه شده‌اند:

- تشخیص چت گروهی (`isGroupChatId`)
- بررسی مجوز ادمین گروه/ربات و قفل سطح ۵ برای حالت `hex` در گروه‌ها (`evaluateGroupPublishRequest`)
- قالب‌بندی پیام کوتاه وضعیت/تکمیل/خطای صف برای گروه و پی‌وی (`formatGroupJobStatusMessage`)
