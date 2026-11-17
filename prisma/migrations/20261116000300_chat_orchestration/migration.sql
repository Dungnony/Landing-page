-- Chat thật: ngữ cảnh phiên, idempotency và theo dõi sử dụng của lượt chat.
-- Phần 1 do Prisma sinh (scripts/db/migration-diff.mjs). Cột mới kế thừa quyền và RLS của bảng.

-- AlterTable
ALTER TABLE "app"."ChatSession" ADD COLUMN     "memory" JSONB NOT NULL DEFAULT '{}';

-- AlterTable
ALTER TABLE "app"."ChatTurn" ADD COLUMN     "inputTokens" INTEGER,
ADD COLUMN     "latencyMs" INTEGER,
ADD COLUMN     "model" TEXT,
ADD COLUMN     "modelCalls" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "outputTokens" INTEGER,
ADD COLUMN     "requestHash" CHAR(64),
ADD COLUMN     "response" JSONB,
ADD COLUMN     "toolCalls" INTEGER NOT NULL DEFAULT 0;

-- ---------- Phần 2 (viết tay) ----------
ALTER TABLE app."ChatSession"
  ADD CONSTRAINT "ChatSession_memory_check" CHECK (jsonb_typeof(memory) = 'object');
ALTER TABLE app."ChatTurn"
  ADD CONSTRAINT "ChatTurn_usage_check" CHECK (
    "modelCalls" >= 0 AND "toolCalls" >= 0
    AND ("inputTokens" IS NULL OR "inputTokens" >= 0)
    AND ("outputTokens" IS NULL OR "outputTokens" >= 0)
    AND ("latencyMs" IS NULL OR "latencyMs" >= 0)
  ),
  ADD CONSTRAINT "ChatTurn_response_check" CHECK (status <> 'COMPLETED' OR response IS NOT NULL);
