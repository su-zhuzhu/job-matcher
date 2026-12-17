import { errorMessage } from "../shared/boss";
import type {
  BackgroundRequest,
  BackgroundResponse,
  SirenSound,
} from "../shared/messages";
import {
  ApiError,
  checkJobs,
  createScanSession,
  generateGreeting,
  getFilteredEvaluations,
  getResumeCurrent,
  markEvaluationReviewed,
  matchJob,
  stopScan,
  submitFeedback,
  uploadResume,
} from "./api-client";

/* ---------------- 提示音（offscreen document） ---------------- */

let sirenQueue: Promise<void> = Promise.resolve();
let offscreenFallbackExists = false;

function enqueueSiren(task: () => Promise<void>): Promise<void> {
  sirenQueue = sirenQueue.then(task, task);
  return sirenQueue;
}

async function hasOffscreenDocument(): Promise<boolean> {
  const runtime = chrome.runtime as unknown as {
    getContexts?: (filter: {
      contextTypes?: string[];
      documentUrls?: string[];
    }) => Promise<Array<{ contextType?: string; documentUrl?: string }>>;
  };
  if (typeof runtime.getContexts === "function") {
    try {
      const contexts = await runtime.getContexts({
        contextTypes: ["OFFSCREEN_DOCUMENT"],
      });
      return contexts.length > 0;
    } catch {
      return offscreenFallbackExists;
    }
  }
  return offscreenFallbackExists;
}

let offscreenCreating: Promise<void> | null = null;

async function ensureOffscreenDocument(): Promise<void> {
  if (await hasOffscreenDocument()) return;
  if (!offscreenCreating) {
    offscreenCreating = chrome.offscreen
      .createDocument({
        url: "offscreen.html",
        reasons: [chrome.offscreen.Reason.AUDIO_PLAYBACK],
        justification: "在高匹配职位提醒时循环播放提示音",
      })
      .then(() => {
        offscreenFallbackExists = true;
      })
      .catch((err: unknown) => {
        if (!errorMessage(err).includes("Only a single offscreen document")) {
          throw err;
        }
        offscreenFallbackExists = true;
      })
      .finally(() => {
        offscreenCreating = null;
      });
  }
  await offscreenCreating;
}

function startSiren(maxDurationMs?: number, sound?: SirenSound): Promise<void> {
  return enqueueSiren(async () => {
    await ensureOffscreenDocument();
    try {
      await chrome.runtime.sendMessage({
        target: "offscreen",
        type: "SIREN_PLAY",
        ...(typeof maxDurationMs === "number" && maxDurationMs > 0
          ? { maxDurationMs }
          : {}),
        ...(sound ? { sound } : {}),
      });
    } catch (err) {
      throw new Error(`提示音播放失败：${errorMessage(err)}`);
    }
  });
}

function stopSiren(): Promise<void> {
  return enqueueSiren(async () => {
    if (!(await hasOffscreenDocument())) return;
    try {
      await chrome.runtime.sendMessage({
        target: "offscreen",
        type: "SIREN_STOP",
      });
    } catch {
      // 忽略：offscreen 可能已关闭
    }
    try {
      await chrome.offscreen.closeDocument();
    } catch {
      // 忽略
    }
    offscreenFallbackExists = false;
  });
}

/* ---------------- 消息路由 ---------------- */

async function handleRequest(message: BackgroundRequest): Promise<unknown> {
  switch (message.type) {
    case "API_GET_RESUME_CURRENT":
      return getResumeCurrent();
    case "API_UPLOAD_RESUME":
      return uploadResume({
        fileName: message.fileName,
        mimeType: message.mimeType,
        base64: message.base64,
      });
    case "API_CREATE_SCAN_SESSION":
      return createScanSession(message.source);
    case "API_CHECK_JOBS":
      return checkJobs(message.source, message.sourceJobIds);
    case "API_MATCH_JOB":
      return matchJob(message.sessionId, message.job, message.thinking);
    case "API_SUBMIT_FEEDBACK":
      return submitFeedback(message.evaluationId, message.feedback);
    case "API_GENERATE_GREETING":
      return generateGreeting(message.evaluationId);
    case "API_GET_FILTERED_EVALUATIONS":
      return getFilteredEvaluations();
    case "API_MARK_EVALUATION_REVIEWED":
      return markEvaluationReviewed(message.evaluationId);
    case "API_STOP_SCAN":
      return stopScan(message.sessionId, message.reason);
    case "SIREN_START":
      await startSiren(message.maxDurationMs, message.sound);
      return null;
    case "SIREN_STOP":
      await stopSiren();
      return null;
    default: {
      const unknownType = (message as { type?: string })?.type || "unknown";
      throw new ApiError(`未知的消息类型：${unknownType}`);
    }
  }
}

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  // 发往 offscreen document 的消息由 offscreen 自己处理，后台不响应
  if (message && (message as { target?: string }).target === "offscreen") {
    return;
  }
  void handleRequest(message as BackgroundRequest)
    .then((data) => {
      const res: BackgroundResponse = { ok: true, data };
      sendResponse(res);
    })
    .catch((err: unknown) => {
      const res: BackgroundResponse = {
        ok: false,
        error: errorMessage(err),
        status: err instanceof ApiError ? err.status : undefined,
      };
      sendResponse(res);
    });
  return true;
});
