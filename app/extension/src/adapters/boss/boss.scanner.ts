import type { MatchDialogHandle, MatchDialogPayload } from "../../content/overlay";
import { errorMessage } from "../../shared/boss";
import { COMPLETION_SIREN_MAX_MS, PACING } from "../../shared/constants";
import { normalizeKeywords } from "../../shared/keywords";
import type {
  FeedbackRequest,
  MatchResponse,
  RawJob,
  ScanState,
} from "../../shared/types";
import { createIdleScanState } from "../../shared/types";
import {
  createAbortError,
  isAbortError,
  randInt,
  sleep,
  throwIfAborted,
  withAbort,
} from "../../shared/utils";
import type { JobCard, JobSourceAdapter } from "../adapter.interface";

export interface BossScannerDeps {
  adapter: JobSourceAdapter;
  sessionId: string;
  pagesPerGroup: number;
  /** 模拟点击间隔范围（毫秒），由插件设置传入 */
  clickMinDelayMs: number;
  clickMaxDelayMs: number;
  /** 自定义关键词（最多 5 个），在求职意向分组全部扫描完后依次搜索 */
  keywords: string[];
  checkJobs(sourceJobIds: string[]): Promise<string[]>;
  matchJob(job: RawJob): Promise<MatchResponse>;
  submitFeedback(evaluationId: string, feedback: FeedbackRequest): Promise<void>;
  generateGreeting(evaluationId: string): Promise<string>;
  stopScan(reason: string): Promise<void>;
  openMatchDialog(
    payload: MatchDialogPayload,
    onSubmit: (feedback: FeedbackRequest) => Promise<void>,
    onFirstInteraction: (() => void) | undefined,
    requestGreeting: () => Promise<string>,
  ): MatchDialogHandle;
  startSiren(maxDurationMs?: number): void;
  stopSiren(): void;
  onStateChange(state: ScanState): void;
}

function toNonNegativeNumber(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

function normalizeProcessedIds(ids: string[]): Set<string> {
  const set = new Set<string>();
  for (const id of ids) {
    const trimmed = (id || "").trim();
    if (!trimmed) continue;
    set.add(trimmed);
    if (trimmed.startsWith("boss:")) set.add(trimmed.slice(5));
    else set.add(`boss:${trimmed}`);
  }
  return set;
}

export class BossScanner {
  private readonly deps: BossScannerDeps;
  private state: ScanState;
  private activeDialog: MatchDialogHandle | null = null;
  private readonly clickedIds = new Set<string>();
  private totalClicked = 0;
  private clicksSincePause = 0;
  private clickMinDelayMs = 0;
  private clickMaxDelayMs = 0;

  constructor(deps: BossScannerDeps) {
    this.deps = deps;
    this.state = {
      ...createIdleScanState(),
      sessionId: deps.sessionId,
      status: "scanning",
      startedAt: Date.now(),
      message: "正在准备扫描…",
    };
  }

  getState(): ScanState {
    return { ...this.state };
  }

  closeActiveDialog(): void {
    try {
      this.activeDialog?.close();
    } catch {
      // 忽略
    }
  }

  private emit(): void {
    this.deps.onStateChange(this.getState());
  }

  private update(patch: Partial<ScanState>): void {
    this.state = { ...this.state, ...patch };
    this.emit();
  }

  private assertNotBlocked(): void {
    const reason = this.deps.adapter.getBlockedReason();
    if (reason) {
      throw new Error(`检测到页面安全验证/风控：${reason}`);
    }
  }

  private async waitForFeedback(
    match: MatchResponse,
    job: RawJob,
    signal: AbortSignal,
  ): Promise<FeedbackRequest | null> {
    const evaluationId = String(match.evaluationId || "");
    return new Promise<FeedbackRequest | null>((resolve) => {
      let settled = false;
      const finish = (value: FeedbackRequest | null) => {
        if (settled) return;
        settled = true;
        this.activeDialog = null;
        signal.removeEventListener("abort", onAbort);
        resolve(value);
      };
      const onAbort = () => {
        this.closeActiveDialog();
        finish(null);
      };
      if (signal.aborted) {
        finish(null);
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });

      const handle = this.deps.openMatchDialog(
        { job, match },
        async (feedback) => {
          await this.deps.submitFeedback(evaluationId, feedback);
        },
        () => {
          this.deps.stopSiren();
        },
        () => this.deps.generateGreeting(evaluationId),
      );
      this.activeDialog = handle;
      handle.result.then(
        (feedback) => finish(feedback),
        () => finish(null),
      );
    });
  }

  /** 处理当前列表（某个求职意向分组或某个关键词的搜索结果）中的职位 */
  private async processCurrentList(
    target: { display: string; kindLabel: string },
    signal: AbortSignal,
  ): Promise<void> {
    const cards = this.deps.adapter.getCards();
    const seen = new Set<string>();
    const freshCards: JobCard[] = [];
    for (const card of cards) {
      if (!card.sourceJobId) continue;
      if (seen.has(card.sourceJobId)) continue;
      if (this.clickedIds.has(card.sourceJobId)) continue;
      seen.add(card.sourceJobId);
      freshCards.push(card);
    }
    if (!freshCards.length) {
      this.update({
        message: `${target.display}没有新的职位，继续下一个${target.kindLabel}`,
      });
      return;
    }

    this.update({
      message: `检查${target.display}中 ${freshCards.length} 个职位是否已处理…`,
    });
    const processedList = await withAbort(
      this.deps.checkJobs(freshCards.map((c) => c.sourceJobId)),
      signal,
    );
    throwIfAborted(signal);
    const processedSet = normalizeProcessedIds(processedList);
    const todo = freshCards.filter((c) => !processedSet.has(c.sourceJobId));
    const alreadyCount = freshCards.length - todo.length;
    if (alreadyCount > 0) {
      this.update({
        skippedCount: this.state.skippedCount + alreadyCount,
        message: `${target.display}跳过 ${alreadyCount} 个已处理职位`,
      });
    }

    for (const card of todo) {
      throwIfAborted(signal);
      this.assertNotBlocked();
      if (this.clickedIds.has(card.sourceJobId)) continue;

      if (this.totalClicked > 0) {
        if (this.clicksSincePause >= PACING.longPauseEvery) {
          const pauseMs = randInt(
            PACING.longPauseMinMs,
            PACING.longPauseMaxMs,
          );
          this.update({
            message: `已连续查看 ${this.clicksSincePause} 个职位，休息 ${Math.round(pauseMs / 1000)} 秒后继续…`,
          });
          await sleep(pauseMs, signal);
          this.clicksSincePause = 0;
        }
        const delayMs = randInt(this.clickMinDelayMs, this.clickMaxDelayMs);
        this.update({
          message: `模拟浏览停顿 ${(delayMs / 1000).toFixed(1)} 秒后查看下一个职位…`,
        });
        await sleep(delayMs, signal);
      }

      throwIfAborted(signal);
      this.assertNotBlocked();

      this.update({
        currentJobTitle: card.title,
        message: `点击职位：${card.title || card.sourceJobId}`,
      });
      const previousSignature = this.deps.adapter.getDetailSignature();
      await this.deps.adapter.clickCard(card.sourceJobId, signal);
      this.clickedIds.add(card.sourceJobId);
      this.totalClicked++;
      this.clicksSincePause++;

      await this.deps.adapter.waitForDetail(
        card.sourceJobId,
        previousSignature,
        signal,
      );
      this.assertNotBlocked();

      const job = this.deps.adapter.extractJob(card);
      if (!job.title && !job.description) {
        this.update({
          skippedCount: this.state.skippedCount + 1,
          message: `未能提取职位详情，跳过：${card.title || card.sourceJobId}`,
        });
        continue;
      }

      this.update({ message: `AI 正在分析：${job.title}` });
      const match = await withAbort(this.deps.matchJob(job), signal);
      throwIfAborted(signal);

      if (match.skipped) {
        this.update({
          skippedCount: this.state.skippedCount + 1,
          message: `服务端标记为已处理，跳过：${job.title}`,
        });
        continue;
      }

      this.update({
        processedCount: this.state.processedCount + 1,
        totalTokens: this.state.totalTokens + toNonNegativeNumber(match.usage?.totalTokens),
        estimatedCost: this.state.estimatedCost + toNonNegativeNumber(match.estimatedCost),
      });

      if (match.shouldNotify) {
        if (!match.evaluationId) {
          throw new Error("服务端返回高匹配但缺少 evaluationId，无法提交反馈");
        }
        this.update({
          matchedCount: this.state.matchedCount + 1,
          status: "paused_for_feedback",
          message: "发现高匹配职位，等待你的反馈…",
        });
        try {
          this.deps.startSiren();
        } catch {
          // 提示音失败不影响弹窗与反馈
        }

        const feedback = await this.waitForFeedback(match, job, signal);
        try {
          this.deps.stopSiren();
        } catch {
          // 忽略
        }
        if (!feedback) throw createAbortError("已停止");
        throwIfAborted(signal);

        this.update({
          status: "scanning",
          message: "已记录反馈，继续筛选下一个职位…",
        });
        await sleep(
          randInt(
            PACING.feedbackResumeDelayMinMs,
            PACING.feedbackResumeDelayMaxMs,
          ),
          signal,
        );
      } else {
        this.update({ message: `AI 判定未达高匹配，继续下一个职位…` });
      }
    }
  }

  async run(signal: AbortSignal): Promise<void> {
    this.emit();
    let finalReason: string | null = null;

    try {
      if (!this.deps.adapter.isSupportedPage()) {
        throw new Error(`当前页面不是受支持的 ${this.deps.adapter.siteName} 招聘页面`);
      }
      const groups = this.deps.adapter.getGroups();
      const keywords = normalizeKeywords(this.deps.keywords);
      if (!groups.length && !keywords.length) {
        throw new Error(
          `找不到求职意向分组，请确认当前位于 ${this.deps.adapter.siteName} 职位页且页面已加载完成`,
        );
      }

      // 先处理非当前激活的分组，最后回到当前激活分组，尽量保持页面最终状态不变
      const orderedGroups = [
        ...groups.filter((g) => !g.active),
        ...groups.filter((g) => g.active),
      ];
      const targetSummary = [
        orderedGroups.length ? `${orderedGroups.length} 个求职分组` : "",
        keywords.length ? `${keywords.length} 个自定义关键词` : "",
      ]
        .filter(Boolean)
        .join("、");
      const clickMin = Math.max(
        0,
        Math.min(this.deps.clickMinDelayMs, this.deps.clickMaxDelayMs),
      );
      const clickMax = Math.max(
        this.deps.clickMinDelayMs,
        this.deps.clickMaxDelayMs,
      );
      this.clickMinDelayMs = clickMin;
      this.clickMaxDelayMs = clickMax;
      this.update({
        phase: "intentions",
        groupIndex: 0,
        groupCount: orderedGroups.length,
        keywordIndex: 0,
        keywordCount: keywords.length,
        currentKeyword: "",
        message: `共 ${targetSummary}，准备开始筛选…`,
      });

      // 1. 先扫描所有求职意向分组
      for (let gi = 0; gi < orderedGroups.length; gi++) {
        const group = orderedGroups[gi];
        throwIfAborted(signal);
        this.assertNotBlocked();

        this.update({
          phase: "intentions",
          groupIndex: gi + 1,
          currentGroup: group.name,
          currentJobTitle: "",
          message: `切换到求职分组「${group.name}」…`,
        });
        await this.deps.adapter.activateGroup(group, signal);
        this.assertNotBlocked();
        throwIfAborted(signal);

        this.update({
          message: `加载「${group.name}」列表（最多 ${this.deps.pagesPerGroup} 页）…`,
        });
        const loadedPages = await this.deps.adapter.loadPages(
          this.deps.pagesPerGroup,
          signal,
          (loaded, cardCount) => {
            this.update({
              message: `「${group.name}」已加载 ${loaded} 页，当前 ${cardCount} 个职位`,
            });
          },
        );
        if (loadedPages < 1) {
          this.update({ message: `「${group.name}」未加载到职位，跳过该分组` });
          continue;
        }

        await this.processCurrentList(
          { display: `「${group.name}」`, kindLabel: "分组" },
          signal,
        );

        await sleep(randInt(800, 1600), signal);
      }

      // 2. 再按配置顺序依次搜索自定义关键词（最多 5 个）
      for (let ki = 0; ki < keywords.length; ki++) {
        const keyword = keywords[ki];
        throwIfAborted(signal);
        this.assertNotBlocked();

        this.update({
          phase: "keywords",
          keywordIndex: ki + 1,
          keywordCount: keywords.length,
          currentKeyword: keyword,
          currentJobTitle: "",
          message: `搜索自定义关键词「${keyword}」…`,
        });
        await this.deps.adapter.searchKeyword(keyword, signal);
        this.assertNotBlocked();
        throwIfAborted(signal);

        this.update({
          message: `加载关键词「${keyword}」的搜索结果（最多 ${this.deps.pagesPerGroup} 页）…`,
        });
        const loadedPages = await this.deps.adapter.loadPages(
          this.deps.pagesPerGroup,
          signal,
          (loaded, cardCount) => {
            this.update({
              message: `关键词「${keyword}」已加载 ${loaded} 页，当前 ${cardCount} 个职位`,
            });
          },
        );
        if (loadedPages < 1) {
          this.update({
            message: `关键词「${keyword}」未加载到职位，跳过该关键词`,
          });
          continue;
        }

        await this.processCurrentList(
          { display: `关键词「${keyword}」`, kindLabel: "关键词" },
          signal,
        );

        await sleep(randInt(800, 1600), signal);
      }

      finalReason = "completed";
      this.update({
        status: "completed",
        currentJobTitle: "",
        message: `全部 ${targetSummary}筛选完成`,
        finishedAt: Date.now(),
      });
      // 本轮筛选完成也鸣笛提醒，最多播放 15 秒（用户操作页面或开始新扫描会提前停止）
      try {
        this.deps.startSiren(COMPLETION_SIREN_MAX_MS);
      } catch {
        // 提示音失败不影响完成状态
      }
    } catch (err) {
      try {
        this.deps.stopSiren();
      } catch {
        // 忽略
      }
      this.closeActiveDialog();

      const aborted = isAbortError(err) || signal.aborted;
      if (aborted) {
        finalReason = "user_stopped";
        this.update({
          status: "stopped",
          message: "已停止筛选",
          finishedAt: Date.now(),
        });
      } else {
        finalReason = "error";
        const msg = errorMessage(err);
        this.update({
          status: "error",
          error: msg,
          message: `扫描出错：${msg}`,
          finishedAt: Date.now(),
        });
        // 出错时同样鸣笛提醒，最多播放 15 秒（与完成时策略一致）
        try {
          this.deps.startSiren(COMPLETION_SIREN_MAX_MS);
        } catch {
          // 提示音失败不影响错误状态
        }
      }
    } finally {
      // 正常完成或出错时保留提示音（由内容脚本/offscreen 在 15 秒内或用户操作时停止）
      if (finalReason !== "completed" && finalReason !== "error") {
        try {
          this.deps.stopSiren();
        } catch {
          // 忽略
        }
      }
      if (finalReason) {
        try {
          await this.deps.stopScan(finalReason);
        } catch {
          // 尽力通知服务端，失败不阻塞本地状态
        }
      }
    }
  }
}
