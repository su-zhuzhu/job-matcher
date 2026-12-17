import { DEFAULT_API_BASE_URL, STORAGE_KEYS } from "../shared/constants";
import { errorMessage } from "../shared/boss";
import type {
  CreateScanSessionResponse,
  FeedbackRequest,
  FeedbackResponse,
  FilteredEvaluationItem,
  FilteredEvaluationListResponse,
  GreetingResponse,
  MatchResponse,
  ParseResumeResponse,
  RawJob,
  ResumeCurrentResponse,
} from "../shared/types";

export class ApiError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export async function getApiBaseUrl(): Promise<string> {
  let stored: string | undefined;
  try {
    const data = await chrome.storage.local.get(STORAGE_KEYS.apiBaseUrl);
    stored = typeof data[STORAGE_KEYS.apiBaseUrl] === "string" ? data[STORAGE_KEYS.apiBaseUrl] : undefined;
  } catch {
    stored = undefined;
  }
  const raw = (stored || DEFAULT_API_BASE_URL).trim();
  return raw.replace(/\/+$/, "");
}

interface RequestOptions {
  method?: string;
  json?: unknown;
  formData?: FormData;
  timeoutMs?: number;
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { method = "GET", json, formData, timeoutMs = 60000 } = options;
  const base = await getApiBaseUrl();
  const url = `${base}${path}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const init: RequestInit = { method, signal: controller.signal };
  if (formData) {
    init.body = formData;
  } else if (json !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(json);
  }

  let res: Response;
  try {
    res = await fetch(url, init);
  } catch (err) {
    const aborted = (err as { name?: string })?.name === "AbortError";
    if (aborted) {
      throw new ApiError(`请求服务端超时（${Math.round(timeoutMs / 1000)} 秒）：${url}`);
    }
    throw new ApiError(`无法连接服务端 ${base}：${errorMessage(err)}`);
  } finally {
    clearTimeout(timer);
  }

  let text = "";
  try {
    text = await res.text();
  } catch {
    text = "";
  }

  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const d = data as { message?: unknown; error?: unknown } | null;
    const serverMsg =
      (d && typeof d.message === "string" && d.message) ||
      (d && typeof d.error === "string" && d.error) ||
      text.slice(0, 200) ||
      res.statusText;
    throw new ApiError(`服务端返回错误（${res.status}）：${serverMsg}`, res.status);
  }

  if (text && data === null) {
    throw new ApiError("服务端响应不是合法的 JSON");
  }
  return data as T;
}

export async function getResumeCurrent(): Promise<ResumeCurrentResponse> {
  const data = await request<ResumeCurrentResponse>("/api/resumes/current", {
    timeoutMs: 15000,
  });
  if (!data || typeof data !== "object" || typeof data.exists !== "boolean") {
    throw new ApiError("服务端 /api/resumes/current 响应格式不正确");
  }
  return data;
}

function decodeBase64(base64: string): Uint8Array<ArrayBuffer> {
  let binary: string;
  try {
    binary = atob(base64);
  } catch {
    throw new ApiError("简历文件编码无效（base64 解析失败）");
  }
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function uploadResume(params: {
  fileName: string;
  mimeType: string;
  base64: string;
}): Promise<ParseResumeResponse> {
  const bytes = decodeBase64(params.base64);
  if (!bytes.length) {
    throw new ApiError("简历文件为空");
  }
  const blob = new Blob([bytes], {
    type: params.mimeType || "application/octet-stream",
  });
  const formData = new FormData();
  formData.append("file", blob, params.fileName);
  const data = await request<ParseResumeResponse>("/api/resumes/parse", {
    method: "POST",
    formData,
    timeoutMs: 180000,
  });
  return data || {};
}

export async function createScanSession(source: string): Promise<CreateScanSessionResponse> {
  const data = await request<CreateScanSessionResponse>("/api/scan-sessions", {
    method: "POST",
    json: { source },
    timeoutMs: 30000,
  });
  if (!data || typeof data.sessionId !== "string" || !data.sessionId) {
    throw new ApiError("服务端 /api/scan-sessions 未返回有效的 sessionId");
  }
  return data;
}

export async function checkJobs(
  source: string,
  sourceJobIds: string[],
): Promise<{ processed: string[] }> {
  if (!sourceJobIds.length) return { processed: [] };
  const data = await request<{ processed?: unknown } | string[]>("/api/jobs/check", {
    method: "POST",
    json: { source, sourceJobIds },
    timeoutMs: 30000,
  });
  const list = Array.isArray(data)
    ? data
    : data && Array.isArray(data.processed)
      ? data.processed
      : [];
  const processed = list.filter((x): x is string => typeof x === "string");
  return { processed };
}

export async function matchJob(
  sessionId: string,
  job: RawJob,
  thinking: boolean,
): Promise<MatchResponse> {
  const data = await request<MatchResponse>(
    `/api/scan-sessions/${encodeURIComponent(sessionId)}/match`,
    {
      method: "POST",
      json: { job, thinking },
      timeoutMs: 180000,
    },
  );
  if (!data || typeof data !== "object") {
    throw new ApiError("服务端职位匹配接口返回格式不正确");
  }
  return data;
}

export async function submitFeedback(
  evaluationId: string,
  feedback: FeedbackRequest,
): Promise<FeedbackResponse> {
  const data = await request<FeedbackResponse>(
    `/api/match-evaluations/${encodeURIComponent(evaluationId)}/feedback`,
    {
      method: "POST",
      json: feedback,
      timeoutMs: 120000,
    },
  );
  return data || {};
}

export async function generateGreeting(evaluationId: string): Promise<GreetingResponse> {
  const data = await request<GreetingResponse>(
    `/api/match-evaluations/${encodeURIComponent(evaluationId)}/greeting`,
    {
      method: "POST",
      json: {},
      timeoutMs: 120000,
    },
  );
  if (!data || typeof data.greeting !== "string" || !data.greeting.trim()) {
    throw new ApiError("服务端打招呼文本接口返回格式不正确");
  }
  return data;
}

export async function getFilteredEvaluations(): Promise<FilteredEvaluationListResponse> {
  const data = await request<{ items?: unknown }>("/api/review/filtered", {
    timeoutMs: 30000,
  });
  const items = Array.isArray(data?.items)
    ? (data.items as FilteredEvaluationItem[]).filter(
        (item) => item && typeof item === "object" && typeof item.evaluationId === "string",
      )
    : [];
  return { items };
}

export async function markEvaluationReviewed(evaluationId: string): Promise<unknown> {
  return request<unknown>(
    `/api/review/${encodeURIComponent(evaluationId)}/reviewed`,
    {
      method: "POST",
      json: {},
      timeoutMs: 15000,
    },
  );
}

export async function stopScan(sessionId: string, reason?: string): Promise<unknown> {
  return request<unknown>(
    `/api/scan-sessions/${encodeURIComponent(sessionId)}/stop`,
    {
      method: "POST",
      json: reason ? { reason } : {},
      timeoutMs: 15000,
    },
  );
}
