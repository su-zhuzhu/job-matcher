import { BossAdapter } from "../adapters/boss/boss.adapter";
import { BossScanner } from "../adapters/boss/boss.scanner";
import type { JobSourceAdapter } from "../adapters/adapter.interface";
import { LiepinAdapter } from "../adapters/liepin/liepin.adapter";
import { ZhaopinAdapter } from "../adapters/zhaopin/zhaopin.adapter";
import {
  errorMessage,
  isSupportedBossJobsUrl,
  isSupportedLiepinJobsUrl,
  isSupportedZhaopinJobsUrl,
} from "../shared/boss";
import { normalizeKeywords } from "../shared/keywords";
import { bgRequest } from "../shared/messages";
import type { ContentRequest, ContentResponse } from "../shared/messages";
import type {
  FeedbackRequest,
  GreetingResponse,
  MatchResponse,
  RawJob,
  ScanState,
} from "../shared/types";
import { createIdleScanState } from "../shared/types";
import { openMatchDialog } from "./overlay";

function bootstrap(): void {
  const win = window as unknown as Record<string, unknown>;
  if (win.__jobMatcherContentLoaded__) return;
  win.__jobMatcherContentLoaded__ = true;

  let currentState: ScanState = createIdleScanState();
  let currentScanner: BossScanner | null = null;
  let currentAbort: AbortController | null = null;

  async function apiCheckJobs(source: string, sourceJobIds: string[]): Promise<string[]> {
    const data = await bgRequest<{ processed?: string[] }>({
      type: "API_CHECK_JOBS",
      source,
      sourceJobIds,
    });
    return Array.isArray(data?.processed) ? data.processed : [];
  }

  async function apiMatchJob(
    sessionId: string,
    job: RawJob,
    thinking: boolean,
  ): Promise<MatchResponse> {
    return bgRequest<MatchResponse>({
      type: "API_MATCH_JOB",
      sessionId,
      job,
      thinking,
    });
  }

  async function apiSubmitFeedback(
    evaluationId: string,
    feedback: FeedbackRequest,
  ): Promise<void> {
    await bgRequest<unknown>({
      type: "API_SUBMIT_FEEDBACK",
      evaluationId,
      feedback,
    });
  }

  async function apiGenerateGreeting(evaluationId: string): Promise<string> {
    const data = await bgRequest<GreetingResponse>({
      type: "API_GENERATE_GREETING",
      evaluationId,
    });
    return String(data?.greeting || "");
  }

  async function apiStopScan(sessionId: string, reason: string): Promise<void> {
    await bgRequest<unknown>({ type: "API_STOP_SCAN", sessionId, reason });
  }

  const SIREN_ACTIVITY_EVENTS = [
    "pointermove",
    "mousedown",
    "touchstart",
    "keydown",
    "wheel",
    "scroll",
  ] as const;
  let sirenActivityCleanup: (() => void) | null = null;
  let sirenMaxDurationTimer: number | null = null;

  function clearSirenMaxDurationTimer(): void {
    if (sirenMaxDurationTimer !== null) {
      window.clearTimeout(sirenMaxDurationTimer);
      sirenMaxDurationTimer = null;
    }
  }

  function clearSirenActivityWatch(): void {
    if (sirenActivityCleanup) {
      sirenActivityCleanup();
      sirenActivityCleanup = null;
    }
  }

  function stopSiren(): void {
    clearSirenActivityWatch();
    clearSirenMaxDurationTimer();
    chrome.runtime.sendMessage({ type: "SIREN_STOP" }).catch(() => undefined);
  }

  function startSiren(maxDurationMs?: number): void {
    clearSirenActivityWatch();
    clearSirenMaxDurationTimer();
    const boundedDuration =
      typeof maxDurationMs === "number" && maxDurationMs > 0
        ? maxDurationMs
        : undefined;
    chrome.runtime
      .sendMessage({
        type: "SIREN_START",
        ...(boundedDuration ? { maxDurationMs: boundedDuration } : {}),
        // 带时限的是任务完成/出错提醒，使用 xm4221.mp3；高匹配提醒仍使用 sound1.mp3
        sound: boundedDuration ? "complete" : "alert",
      })
      .catch(() => undefined);

    // 用户挂机时循环播放圣诞铃声；一旦用户在页面上有真实操作（移动鼠标、点击、键盘、滚动等），
    // 说明用户已注意到提醒，立即停止循环播放，避免在查看职位信息时被打扰。
    const onUserActivity = (ev: Event): void => {
      if (!ev.isTrusted) return;
      stopSiren();
    };
    for (const name of SIREN_ACTIVITY_EVENTS) {
      document.addEventListener(name, onUserActivity, {
        capture: true,
        passive: true,
      });
    }
    sirenActivityCleanup = () => {
      for (const name of SIREN_ACTIVITY_EVENTS) {
        document.removeEventListener(name, onUserActivity, { capture: true });
      }
    };
    // 兜底：即使 offscreen 定时器受后台节流影响，内容脚本侧也保证不超过设定时长
    if (boundedDuration) {
      sirenMaxDurationTimer = window.setTimeout(() => {
        sirenMaxDurationTimer = null;
        stopSiren();
      }, boundedDuration);
    }
  }

  function isScanActive(state: ScanState): boolean {
    return state.status === "scanning" || state.status === "paused_for_feedback";
  }

  function createAdapterForCurrentPage(): JobSourceAdapter | null {
    if (isSupportedBossJobsUrl(location.href)) return new BossAdapter();
    if (isSupportedZhaopinJobsUrl(location.href)) return new ZhaopinAdapter();
    if (isSupportedLiepinJobsUrl(location.href)) return new LiepinAdapter();
    return null;
  }

  function handleStartScan(
    message: Extract<ContentRequest, { type: "CS_START_SCAN" }>,
  ): ContentResponse {
    if (isScanActive(currentState)) {
      return { ok: false, error: "扫描正在进行中" };
    }
    const adapter = createAdapterForCurrentPage();
    if (!adapter || !adapter.isSupportedPage()) {
      return {
        ok: false,
        error: "当前页面不是受支持的招聘页面（BOSS直聘 / 智联招聘 / 猎聘）",
      };
    }
    const pagesPerGroup = Math.max(1, Math.min(10, Math.round(Number(message.pagesPerGroup) || 2)));
    const clickMinDelayMs = Math.max(
      0,
      Math.min(300000, Math.round(Number(message.clickMinDelayMs) || 4000)),
    );
    const clickMaxDelayMs = Math.max(
      clickMinDelayMs,
      Math.min(300000, Math.round(Number(message.clickMaxDelayMs) || 8000)),
    );
    const thinkingEnabled = message.thinkingEnabled !== false;
    const keywords = normalizeKeywords(message.keywords);
    stopSiren();
    const abort = new AbortController();
    currentAbort = abort;

    const scanner = new BossScanner({
      adapter,
      sessionId: message.sessionId,
      pagesPerGroup,
      clickMinDelayMs,
      clickMaxDelayMs,
      keywords,
      checkJobs: (sourceJobIds) => apiCheckJobs(adapter.source, sourceJobIds),
      matchJob: (job) => apiMatchJob(message.sessionId, job, thinkingEnabled),
      submitFeedback: apiSubmitFeedback,
      generateGreeting: (evaluationId) => apiGenerateGreeting(evaluationId),
      stopScan: (reason) => apiStopScan(message.sessionId, reason),
      openMatchDialog,
      startSiren,
      stopSiren,
      onStateChange: (state) => {
        currentState = state;
      },
    });
    currentScanner = scanner;
    currentState = scanner.getState();

    void scanner
      .run(abort.signal)
      .catch((err: unknown) => {
        // run() 内部已处理错误，这里仅兜底
        const msg = errorMessage(err);
        currentState = {
          ...currentState,
          status: "error",
          error: msg,
          message: `扫描出错：${msg}`,
          finishedAt: Date.now(),
        };
      })
      .finally(() => {
        if (currentScanner === scanner) {
          currentScanner = null;
          currentAbort = null;
        }
      });

    return { ok: true, state: { ...currentState } };
  }

  function handleStopScan(): void {
    stopSiren();
    currentScanner?.closeActiveDialog();
    currentAbort?.abort();
  }

  chrome.runtime.onMessage.addListener(
    (message: ContentRequest, _sender, sendResponse) => {
      const type = message && typeof message === "object" ? message.type : undefined;
      if (!type || !String(type).startsWith("CS_")) return;

      try {
        switch (type) {
          case "CS_PING":
          case "CS_GET_STATE":
            sendResponse({
              ok: true,
              state: { ...currentState },
            } satisfies ContentResponse);
            break;
          case "CS_START_SCAN":
            sendResponse(
              handleStartScan(
                message as Extract<ContentRequest, { type: "CS_START_SCAN" }>,
              ),
            );
            break;
          case "CS_STOP_SCAN":
            handleStopScan();
            sendResponse({
              ok: true,
              state: { ...currentState },
            } satisfies ContentResponse);
            break;
          default:
            sendResponse({
              ok: false,
              error: `未知消息类型：${String(type)}`,
            } satisfies ContentResponse);
        }
      } catch (err) {
        sendResponse({
          ok: false,
          error: errorMessage(err),
        } satisfies ContentResponse);
      }
    },
  );
}

bootstrap();
