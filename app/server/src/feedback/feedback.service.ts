import { Injectable, Logger, NotFoundException } from "@nestjs/common";
import { PreferenceLearningWorker } from "../preference/preference-learning.worker";
import { PrismaService } from "../prisma/prisma.service";
import { feedbackSchema } from "./feedback.schema";
import { parseWithSchema } from "../common/zod.util";

@Injectable()
export class FeedbackService {
  private readonly logger = new Logger(FeedbackService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly learningWorker: PreferenceLearningWorker,
  ) {}

  async submitFeedback(evaluationId: string, body: unknown) {
    const dto = parseWithSchema(feedbackSchema, body, "反馈参数错误");

    const evaluation = await this.prisma.matchEvaluation.findUnique({
      where: { id: evaluationId },
      select: { id: true, sessionId: true, jobPosting: { select: { title: true } } },
    });
    if (!evaluation) {
      throw new NotFoundException("匹配记录不存在");
    }

    const reasons = dto.satisfied
      ? []
      : dto.reasons.map((r) => r.trim()).filter(Boolean);
    const note = dto.note?.trim() || null;
    const feedbackData = {
      satisfied: dto.satisfied,
      reasonsJson: JSON.stringify(reasons),
      note,
      preferenceStrength: dto.satisfied ? null : (dto.preferenceStrength ?? null),
    };

    // 1. 先落库：同一评估记录只保留一条反馈（upsert 语义），网络重试不会产生重复反馈
    const existing = await this.prisma.matchFeedback.findUnique({
      where: { evaluationId },
      select: { aiProcessStatus: true },
    });
    if (!existing) {
      await this.prisma.matchFeedback.create({
        data: {
          evaluationId,
          ...feedbackData,
          aiProcessStatus: dto.satisfied ? "NONE" : "PENDING",
        },
      });
    } else {
      // 重试/更新反馈时不重置已经完成或正在进行的异步学习状态
      const alreadyHandled = ["PENDING", "PROCESSING", "DONE"].includes(
        existing.aiProcessStatus,
      );
      const keepStatus = !dto.satisfied && alreadyHandled;
      await this.prisma.matchFeedback.update({
        where: { evaluationId },
        data: {
          ...feedbackData,
          aiProcessStatus: dto.satisfied
            ? existing.aiProcessStatus === "PENDING" ||
              existing.aiProcessStatus === "PROCESSING"
              ? existing.aiProcessStatus
              : "NONE"
            : keepStatus
              ? existing.aiProcessStatus
              : "PENDING",
          ...(keepStatus
            ? {}
            : {
                aiAttempts: 0,
                aiError: null,
                aiProcessedAt: null,
                learnedPreferenceVersion: null,
              }),
        },
      });
    }

    // 2. 立即恢复处于等待反馈状态的扫描会话，不等待任何 AI 处理
    await this.prisma.scanSession.updateMany({
      where: { id: evaluation.sessionId, status: "PAUSED_FOR_FEEDBACK" },
      data: { status: "SCANNING" },
    });

    if (dto.satisfied) {
      this.logger.log(
        `收到反馈：evaluation=${evaluationId}（${evaluation.jobPosting.title}）satisfied=true → 已落库`,
      );
      return {
        ok: true,
        evaluationId,
      };
    }

    // 3. 不满意反馈：偏好学习交给后台队列异步执行
    this.learningWorker.enqueue();
    this.logger.log(
      `收到反馈：evaluation=${evaluationId}（${evaluation.jobPosting.title}）satisfied=false → 已落库，偏好学习转入后台异步处理`,
    );
    return {
      ok: true,
      evaluationId,
      preferenceLearning: "queued" as const,
    };
  }
}
