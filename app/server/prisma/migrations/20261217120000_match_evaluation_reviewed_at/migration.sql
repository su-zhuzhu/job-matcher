-- AlterTable: 复核页点击“下一个”后标记已复核，不再出现在待复核列表
ALTER TABLE "MatchEvaluation" ADD COLUMN "reviewedAt" DATETIME;
