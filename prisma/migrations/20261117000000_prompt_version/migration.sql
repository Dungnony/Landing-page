-- Ghi phiên bản system prompt cho mỗi lượt chat (truy vết hành vi theo phiên bản prompt). Do Prisma sinh.

-- AlterTable
ALTER TABLE "app"."ChatTurn" ADD COLUMN     "promptVersion" TEXT;
