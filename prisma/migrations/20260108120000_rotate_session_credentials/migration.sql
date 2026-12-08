BEGIN;

-- The legacy bcrypt values cannot be converted to digests without the raw tokens.
-- Preserve the historical rows and invalidate all sessions issued by the old code.
UPDATE "RefreshToken" SET "revokedAt" = CURRENT_TIMESTAMP WHERE "revokedAt" IS NULL;

ALTER TABLE "RefreshToken" RENAME COLUMN "token" TO "tokenDigest";
ALTER INDEX "RefreshToken_token_key" RENAME TO "RefreshToken_tokenDigest_key";
DROP INDEX "RefreshToken_token_idx";

COMMIT;
