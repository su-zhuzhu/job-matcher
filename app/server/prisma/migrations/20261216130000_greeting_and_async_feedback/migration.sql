-- AlterTable: 满意度反馈的打招呼文本缓存
ALTER TABLE "MatchEvaluation" ADD COLUMN "greetingText" TEXT;
ALTER TABLE "MatchEvaluation" ADD COLUMN "greetingModel" TEXT;
ALTER TABLE "MatchEvaluation" ADD COLUMN "greetingPromptVersion" TEXT;
ALTER TABLE "MatchEvaluation" ADD COLUMN "greetingCreatedAt" DATETIME;

-- AlterTable: 不满意反馈的异步偏好学习状态
ALTER TABLE "MatchFeedback" ADD COLUMN "aiProcessStatus" TEXT NOT NULL DEFAULT 'NONE';
ALTER TABLE "MatchFeedback" ADD COLUMN "aiAttempts" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "MatchFeedback" ADD COLUMN "aiError" TEXT;
ALTER TABLE "MatchFeedback" ADD COLUMN "aiProcessedAt" DATETIME;
ALTER TABLE "MatchFeedback" ADD COLUMN "learnedPreferenceVersion" INTEGER;
