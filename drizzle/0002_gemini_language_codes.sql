-- Gemini names the variants of Chinese and Portuguese separately.
UPDATE "pinned_language" SET "code" = 'zh-Hans' WHERE "code" = 'zh';--> statement-breakpoint
UPDATE "pinned_language" SET "code" = 'pt-PT' WHERE "code" = 'pt';
