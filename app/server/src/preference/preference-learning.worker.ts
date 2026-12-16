import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
} from "@nestjs/common";
import { errorMessage } from "../common/json.util";
import { PrismaService } from "../prisma/prisma.service";
import { PreferenceService } from "./preference.service";

const MAX_ATTEMPTS = 5;
const BATCH_SIZE = 20;
const RETRY_DELAY_MS = 15_000;
const SWEEP_INTERVAL_MS = 60_000;

/**
 * 不满意反馈的异步偏好学习队列（持久化在 MatchFeedback.aiProcessStatus 上）：
 * - 反馈接口先把反馈写入数据库并立即返回；后台按顺序批量学习偏好；
 * - 学习失败会记录错误并延迟重试，超过最大次数标记 FAILED；
 * - 服务重启时会把上次中断的 PROCESSING 重置为 PENDING 并继续处理。
 */
@Injectable()
export class PreferenceLearningWorker implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PreferenceLearningWorker.name);
  private chain: Promise<void> = Promise.resolve();
  private retryTimer: NodeJS.Timeout | null = null;
  private sweepTimer: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly preferenceService: PreferenceService,
  ) {}

  async onModuleInit(): Promise<void> {
    try {
      const recovered = await this.prisma.matchFeedback.updateMany({
        where: { aiProcessStatus: "PROCESSING" },
        data: { aiProcessStatus: "PENDING" },
      });
      if (recovered.count > 0) {
        this.logger.warn(
          `恢复上次中断的偏好学习任务：${recovered.count} 条反馈重置为 PENDING`,
        );
      }
    } catch (err) {
      this.logger.error(`恢复异步偏好学习任务失败：${errorMessage(err)}`);
    }
    this.enqueue();
    this.sweepTimer = setInterval(() => this.enqueue(), SWEEP_INTERVAL_MS);
    this.sweepTimer.unref?.();
  }

  onModuleDestroy(): void {
    this.stopped = true;
    if (this.retryTimer) {
      clearTimeout(this.retryTimer);
      this.retryTimer = null;
    }
    if (this.sweepTimer) {
      clearInterval(this.sweepTimer);
      this.sweepTimer = null;
    }
  }

  /** 将一次待处理检查追加到串行队列（不阻塞调用方） */
  enqueue(): void {
    if (this.stopped) return;
    this.chain = this.chain
      .then(() => this.processPending())
      .catch((err) => {
        this.logger.error(`异步偏好学习队列异常：${errorMessage(err)}`);
      });
  }

  private scheduleRetry(delayMs: number): void {
    if (this.stopped) return;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      this.enqueue();
    }, delayMs);
    this.retryTimer.unref?.();
  }

  private async processPending(): Promise<void> {
    if (this.stopped) return;
    while (!this.stopped) {
      const pending = await this.prisma.matchFeedback.findMany({
        where: {
          aiProcessStatus: "PENDING",
          satisfied: false,
          aiAttempts: { lt: MAX_ATTEMPTS },
        },
        orderBy: { createdAt: "asc" },
        take: BATCH_SIZE,
      });
      if (!pending.length) return;

      const ids = pending.map((row) => row.id);
      const claimed = await this.prisma.matchFeedback.updateMany({
        where: { id: { in: ids }, aiProcessStatus: "PENDING" },
        data: { aiProcessStatus: "PROCESSING" },
      });
      if (claimed.count === 0) return;

      this.logger.log(`开始后台偏好学习：本批 ${pending.length} 条不满意反馈`);
      try {
        const preference = await this.preferenceService.learnFromFeedback();
        await this.prisma.matchFeedback.updateMany({
          where: { id: { in: ids }, aiProcessStatus: "PROCESSING" },
          data: {
            aiProcessStatus: "DONE",
            aiError: null,
            aiProcessedAt: new Date(),
            learnedPreferenceVersion: preference.version,
          },
        });
        this.logger.log(
          `后台偏好学习完成：偏好 V${preference.version}（本批反馈 ${pending.length} 条）`,
        );
      } catch (err) {
        const message = errorMessage(err).slice(0, 1000);
        this.logger.error(
          `后台偏好学习失败：${message}（${pending.length} 条反馈将延迟重试）`,
        );
        let hasRetryable = false;
        for (const row of pending) {
          const attempts = row.aiAttempts + 1;
          const status = attempts >= MAX_ATTEMPTS ? "FAILED" : "PENDING";
          if (status === "PENDING") hasRetryable = true;
          try {
            await this.prisma.matchFeedback.update({
              where: { id: row.id },
              data: {
                aiAttempts: attempts,
                aiError: message,
                aiProcessStatus: status,
              },
            });
          } catch (updateErr) {
            this.logger.error(
              `更新反馈 ${row.id} 的偏好学习状态失败：${errorMessage(updateErr)}`,
            );
          }
        }
        if (hasRetryable) this.scheduleRetry(RETRY_DELAY_MS);
        return;
      }
    }
  }
}
