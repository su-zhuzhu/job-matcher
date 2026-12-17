import type {
  FeedbackRequest,
  RawJob,
  ScanState,
} from "./types";

/** 提示音类型：alert=高匹配提醒（sound1.mp3），complete=任务完成/出错提醒（xm4221.mp3） */
export type SirenSound = "alert" | "complete";

/* ---------------- 发往 background 的请求 ---------------- */

export type BackgroundRequest =
  | { type: "API_GET_RESUME_CURRENT" }
  | {
      type: "API_UPLOAD_RESUME";
      fileName: string;
      mimeType: string;
      base64: string;
    }
  | { type: "API_CREATE_SCAN_SESSION"; source: string }
  | { type: "API_CHECK_JOBS"; source: string; sourceJobIds: string[] }
  | { type: "API_MATCH_JOB"; sessionId: string; job: RawJob; thinking: boolean }
  | {
      type: "API_SUBMIT_FEEDBACK";
      evaluationId: string;
      feedback: FeedbackRequest;
    }
  | { type: "API_GENERATE_GREETING"; evaluationId: string }
  | { type: "API_GET_FILTERED_EVALUATIONS" }
  | { type: "API_MARK_EVALUATION_REVIEWED"; evaluationId: string }
  | { type: "API_STOP_SCAN"; sessionId: string; reason?: string }
  | { type: "SIREN_START"; maxDurationMs?: number; sound?: SirenSound }
  | { type: "SIREN_STOP" };

export type BackgroundResponse<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: string; status?: number };

/* ---------------- popup <-> content script ---------------- */

export type ContentRequest =
  | { type: "CS_PING" }
  | { type: "CS_GET_STATE" }
  | {
      type: "CS_START_SCAN";
      sessionId: string;
      pagesPerGroup: number;
      clickMinDelayMs: number;
      clickMaxDelayMs: number;
      thinkingEnabled: boolean;
      keywords: string[];
    }
  | { type: "CS_STOP_SCAN" };

export type ContentResponse =
  | { ok: true; state?: ScanState; message?: string }
  | { ok: false; error: string };

/** background -> offscreen */
export type OffscreenRequest =
  | {
      target: "offscreen";
      type: "SIREN_PLAY";
      maxDurationMs?: number;
      sound?: SirenSound;
    }
  | { target: "offscreen"; type: "SIREN_STOP" };

export async function bgRequest<T>(
  message: BackgroundRequest,
): Promise<T> {
  let res: BackgroundResponse<T> | undefined;
  try {
    res = (await chrome.runtime.sendMessage(message)) as
      | BackgroundResponse<T>
      | undefined;
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    throw new Error(`无法与扩展后台通信：${msg}`);
  }
  if (!res) {
    throw new Error("扩展后台未返回响应（请重新加载扩展后重试）");
  }
  if (!res.ok) {
    const error = new Error(res.error || "请求失败") as Error & {
      status?: number;
    };
    error.status = res.status;
    throw error;
  }
  return res.data;
}
