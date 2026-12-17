import "./popup.css";
import {
  detectSupportedSite,
  errorMessage,
  type SupportedSiteInfo,
} from "../shared/boss";
import {
  DEFAULT_API_BASE_URL,
  DEFAULT_CLICK_MAX_DELAY_SECONDS,
  DEFAULT_CLICK_MIN_DELAY_SECONDS,
  DEFAULT_PAGES_PER_GROUP,
  DEFAULT_THINKING_ENABLED,
  MAX_CLICK_DELAY_SECONDS,
  MAX_KEYWORDS,
  MAX_PAGES_PER_GROUP,
  MAX_RESUME_FILE_BYTES,
  MIN_CLICK_DELAY_SECONDS,
  MIN_PAGES_PER_GROUP,
  STORAGE_KEYS,
} from "../shared/constants";
import { normalizeKeywords, parseKeywordInput } from "../shared/keywords";
import { bgRequest } from "../shared/messages";
import type { ContentRequest, ContentResponse } from "../shared/messages";
import type {
  CreateScanSessionResponse,
  ExtensionSettings,
  ParseResumeResponse,
  ResumeCurrentResponse,
  ScanState,
} from "../shared/types";
import { createIdleScanState } from "../shared/types";

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`缺少页面元素 #${id}`);
  return node as T;
}

const unsupportedView = el<HTMLElement>("unsupportedView");
const unsupportedCurrent = el<HTMLParagraphElement>("unsupportedCurrent");
const supportedView = el<HTMLDivElement>("supportedView");
const siteName = el<HTMLSpanElement>("siteName");
const resumeStatusChip = el<HTMLSpanElement>("resumeStatus");
const resumeDetail = el<HTMLDivElement>("resumeDetail");
const errorBanner = el<HTMLDivElement>("errorBanner");
const noticeBanner = el<HTMLDivElement>("noticeBanner");
const syncResumeBtn = el<HTMLButtonElement>("syncResumeBtn");
const startScanBtn = el<HTMLButtonElement>("startScanBtn");
const reviewFilteredBtn = el<HTMLButtonElement>("reviewFilteredBtn");
const resumeFileInput = el<HTMLInputElement>("resumeFileInput");
const startHint = el<HTMLParagraphElement>("startHint");
const scanCard = el<HTMLElement>("scanCard");
const scanStatusChip = el<HTMLSpanElement>("scanStatusChip");
const scanMessage = el<HTMLDivElement>("scanMessage");
const scanGroup = el<HTMLDivElement>("scanGroup");
const scanJob = el<HTMLDivElement>("scanJob");
const statProcessed = el<HTMLSpanElement>("statProcessed");
const statSkipped = el<HTMLSpanElement>("statSkipped");
const statMatched = el<HTMLSpanElement>("statMatched");
const statTotalTokens = el<HTMLSpanElement>("statTotalTokens");
const statEstimatedCost = el<HTMLSpanElement>("statEstimatedCost");
const stopScanBtn = el<HTMLButtonElement>("stopScanBtn");
const apiBaseUrlInput = el<HTMLInputElement>("apiBaseUrlInput");
const pagesPerGroupInput = el<HTMLInputElement>("pagesPerGroupInput");
const clickMinSecondsInput = el<HTMLInputElement>("clickMinSecondsInput");
const clickMaxSecondsInput = el<HTMLInputElement>("clickMaxSecondsInput");
const thinkingEnabledInput = el<HTMLInputElement>("thinkingEnabledInput");
const keywordsInput = el<HTMLTextAreaElement>("keywordsInput");
const saveSettingsBtn = el<HTMLButtonElement>("saveSettingsBtn");
const settingsMsg = el<HTMLSpanElement>("settingsMsg");

let activeTab: chrome.tabs.Tab | null = null;
let currentSite: SupportedSiteInfo | null = null;
let settings: ExtensionSettings = {
  apiBaseUrl: DEFAULT_API_BASE_URL,
  pagesPerGroup: DEFAULT_PAGES_PER_GROUP,
  clickMinSeconds: DEFAULT_CLICK_MIN_DELAY_SECONDS,
  clickMaxSeconds: DEFAULT_CLICK_MAX_DELAY_SECONDS,
  thinkingEnabled: DEFAULT_THINKING_ENABLED,
  keywords: [],
};
let resumeStatus: ResumeCurrentResponse | null = null;
let resumeError = "";
let resumeReady = false;
let syncing = false;
let starting = false;
let scanState: ScanState | null = null;
let stopRequested = false;
let noticeTimer: number | null = null;

function isScanActive(state: ScanState | null): state is ScanState {
  return (
    !!state &&
    (state.status === "scanning" || state.status === "paused_for_feedback")
  );
}

async function loadSettings(): Promise<ExtensionSettings> {
  try {
    const data = await chrome.storage.local.get([
      STORAGE_KEYS.apiBaseUrl,
      STORAGE_KEYS.pagesPerGroup,
      STORAGE_KEYS.clickMinSeconds,
      STORAGE_KEYS.clickMaxSeconds,
      STORAGE_KEYS.thinkingEnabled,
      STORAGE_KEYS.keywords,
    ]);
    const rawUrl =
      typeof data[STORAGE_KEYS.apiBaseUrl] === "string" &&
      data[STORAGE_KEYS.apiBaseUrl].trim()
        ? data[STORAGE_KEYS.apiBaseUrl].trim().replace(/\/+$/, "")
        : DEFAULT_API_BASE_URL;
    const pagesRaw = Number(data[STORAGE_KEYS.pagesPerGroup]);
    const pages = Number.isFinite(pagesRaw)
      ? Math.max(
          MIN_PAGES_PER_GROUP,
          Math.min(MAX_PAGES_PER_GROUP, Math.round(pagesRaw)),
        )
      : DEFAULT_PAGES_PER_GROUP;
    const minRaw = Number(data[STORAGE_KEYS.clickMinSeconds]);
    const maxRaw = Number(data[STORAGE_KEYS.clickMaxSeconds]);
    const clickMinSeconds =
      Number.isFinite(minRaw) && minRaw > 0
        ? Math.max(MIN_CLICK_DELAY_SECONDS, Math.min(MAX_CLICK_DELAY_SECONDS, minRaw))
        : DEFAULT_CLICK_MIN_DELAY_SECONDS;
    let clickMaxSeconds =
      Number.isFinite(maxRaw) && maxRaw > 0
        ? Math.max(MIN_CLICK_DELAY_SECONDS, Math.min(MAX_CLICK_DELAY_SECONDS, maxRaw))
        : DEFAULT_CLICK_MAX_DELAY_SECONDS;
    if (clickMaxSeconds < clickMinSeconds) clickMaxSeconds = clickMinSeconds;
    const thinkingEnabled =
      typeof data[STORAGE_KEYS.thinkingEnabled] === "boolean"
        ? (data[STORAGE_KEYS.thinkingEnabled] as boolean)
        : DEFAULT_THINKING_ENABLED;
    const keywords = normalizeKeywords(data[STORAGE_KEYS.keywords]);
    return {
      apiBaseUrl: rawUrl,
      pagesPerGroup: pages,
      clickMinSeconds,
      clickMaxSeconds,
      thinkingEnabled,
      keywords,
    };
  } catch {
    return {
      apiBaseUrl: DEFAULT_API_BASE_URL,
      pagesPerGroup: DEFAULT_PAGES_PER_GROUP,
      clickMinSeconds: DEFAULT_CLICK_MIN_DELAY_SECONDS,
      clickMaxSeconds: DEFAULT_CLICK_MAX_DELAY_SECONDS,
      thinkingEnabled: DEFAULT_THINKING_ENABLED,
      keywords: [],
    };
  }
}

function showError(message: string): void {
  errorBanner.textContent = message;
  errorBanner.classList.remove("hidden");
  noticeBanner.classList.add("hidden");
  if (noticeTimer !== null) {
    window.clearTimeout(noticeTimer);
    noticeTimer = null;
  }
}

function clearError(): void {
  errorBanner.textContent = "";
  errorBanner.classList.add("hidden");
}

function showNotice(message: string): void {
  noticeBanner.textContent = message;
  noticeBanner.classList.remove("hidden");
  clearError();
  if (noticeTimer !== null) window.clearTimeout(noticeTimer);
  noticeTimer = window.setTimeout(() => {
    noticeBanner.classList.add("hidden");
    noticeTimer = null;
  }, 5000);
}

function clearNotice(): void {
  noticeBanner.textContent = "";
  noticeBanner.classList.add("hidden");
  if (noticeTimer !== null) {
    window.clearTimeout(noticeTimer);
    noticeTimer = null;
  }
}

function updateResumeUI(): void {
  resumeStatusChip.classList.remove("ok", "warn", "error", "info");

  if (resumeStatus) {
    const ready = resumeStatus.exists && resumeStatus.status === "READY";
    resumeReady = ready;
    if (ready) {
      resumeStatusChip.textContent = "已解析";
      resumeStatusChip.classList.add("ok");
      resumeDetail.textContent =
        typeof resumeStatus.resumeVersion === "number"
          ? `基础数据版本：V${resumeStatus.resumeVersion}`
          : "简历基础数据已就绪";
    } else if (resumeStatus.status === "PARSING") {
      resumeStatusChip.textContent = "解析中";
      resumeStatusChip.classList.add("info");
      resumeDetail.textContent = "服务端正在解析简历，请稍候…";
    } else {
      resumeStatusChip.textContent = "未解析";
      resumeStatusChip.classList.add("warn");
      resumeDetail.textContent =
        "尚未解析简历，请先点击“同步简历数据”上传简历文件（PDF / DOCX / TXT / JSON）";
    }
  } else if (resumeError) {
    resumeReady = false;
    resumeStatusChip.textContent = "服务端未连接";
    resumeStatusChip.classList.add("error");
    resumeDetail.textContent = resumeError;
  } else {
    resumeReady = false;
    resumeStatusChip.textContent = "检测中…";
    resumeDetail.textContent = "正在检查服务端简历解析状态…";
  }
  updateActionButtons();
}

function updateActionButtons(): void {
  const active = isScanActive(scanState);
  syncResumeBtn.disabled = syncing || starting || active;
  syncResumeBtn.textContent = syncing ? "正在上传并解析简历…" : "同步简历数据";

  startScanBtn.disabled = starting || active || !resumeReady || syncing;
  startScanBtn.textContent = starting
    ? "正在创建扫描会话…"
    : active
      ? "正在筛选职位…"
      : "开始筛选职位";

  const lockSettings = syncing || starting || active;
  saveSettingsBtn.disabled = lockSettings;
  apiBaseUrlInput.disabled = lockSettings;
  pagesPerGroupInput.disabled = lockSettings;
  clickMinSecondsInput.disabled = lockSettings;
  clickMaxSecondsInput.disabled = lockSettings;
  thinkingEnabledInput.disabled = lockSettings;
  keywordsInput.disabled = lockSettings;

  let hint = "";
  if (syncing) hint = "正在解析简历，请稍候…";
  else if (starting) hint = "正在创建扫描会话…";
  else if (active) hint = "";
  else if (!resumeReady) {
    hint = resumeError
      ? "无法连接服务端，请检查服务端是否已启动及服务端地址设置"
      : "需要先同步并解析简历后才能开始筛选";
  } else if (scanState?.status === "completed") {
    hint = "上次筛选已完成，可再次开始（已处理的职位会自动跳过）";
  } else if (scanState?.status === "stopped") {
    hint = "上次筛选已停止，可重新开始筛选";
  } else if (scanState?.status === "error") {
    hint = "上次筛选出错，请根据提示处理后可重新开始";
  }
  startHint.textContent = hint;
}

/** 累计 TOKEN 以 k 为最小单位展示，例如 1980 → 2.0k */
function formatTokensK(totalTokens: number): string {
  const safe = Number.isFinite(totalTokens) && totalTokens > 0 ? totalTokens : 0;
  if (safe <= 0) return "0k";
  const k = safe / 1000;
  return `${k >= 100 ? k.toFixed(0) : k.toFixed(1)}k`;
}

function formatEstimatedCost(cost: number): string {
  const safe = Number.isFinite(cost) && cost > 0 ? cost : 0;
  return `¥${safe.toFixed(4)}`;
}

function updateScanUI(): void {
  if (!scanState || scanState.status === "idle") {
    scanCard.classList.add("hidden");
    supportedView.classList.remove("scan-mode");
    updateActionButtons();
    return;
  }

  scanCard.classList.remove("hidden");
  supportedView.classList.add("scan-mode");
  scanStatusChip.classList.remove("ok", "warn", "error", "info");

  switch (scanState.status) {
    case "scanning":
      scanStatusChip.textContent = "扫描中";
      scanStatusChip.classList.add("info");
      break;
    case "paused_for_feedback":
      scanStatusChip.textContent = "等待你的反馈";
      scanStatusChip.classList.add("warn");
      break;
    case "completed":
      scanStatusChip.textContent = "已完成";
      scanStatusChip.classList.add("ok");
      break;
    case "stopped":
      scanStatusChip.textContent = "已停止";
      break;
    case "error":
      scanStatusChip.textContent = "出错";
      scanStatusChip.classList.add("error");
      break;
    default:
      scanStatusChip.textContent = scanState.status;
  }

  scanMessage.textContent = scanState.message;
  if (scanState.phase === "keywords" && scanState.keywordCount > 0) {
    scanGroup.textContent = `关键词 ${Math.max(1, scanState.keywordIndex)}/${scanState.keywordCount}：${scanState.currentKeyword}`;
  } else {
    scanGroup.textContent =
      scanState.groupCount > 0 && scanState.groupIndex > 0
        ? `分组 ${scanState.groupIndex}/${scanState.groupCount}：${scanState.currentGroup}`
        : "";
  }
  scanJob.textContent = scanState.currentJobTitle
    ? `${scanState.status === "paused_for_feedback" ? "等待反馈的职位" : "当前职位"}：${scanState.currentJobTitle}`
    : "";
  statProcessed.textContent = String(scanState.processedCount);
  statSkipped.textContent = String(scanState.skippedCount);
  statMatched.textContent = String(scanState.matchedCount);
  statTotalTokens.textContent = formatTokensK(scanState.totalTokens ?? 0);
  statEstimatedCost.textContent = formatEstimatedCost(scanState.estimatedCost ?? 0);

  const active = isScanActive(scanState);
  stopScanBtn.classList.toggle("hidden", !active);
  stopScanBtn.disabled = stopRequested;
  stopScanBtn.textContent = stopRequested ? "正在停止…" : "停止筛选";

  updateActionButtons();
}

async function refreshResume(): Promise<void> {
  resumeError = "";
  updateResumeUI();
  try {
    const data = await bgRequest<ResumeCurrentResponse>({
      type: "API_GET_RESUME_CURRENT",
    });
    resumeStatus = data;
    resumeError = "";
  } catch (err) {
    resumeStatus = null;
    resumeError = errorMessage(err);
  }
  updateResumeUI();
}

async function sendTabMessage<T>(
  tabId: number,
  message: ContentRequest,
): Promise<T | null> {
  try {
    return (await chrome.tabs.sendMessage(tabId, message)) as T;
  } catch {
    return null;
  }
}

async function ensureContentScript(tabId: number): Promise<void> {
  const ping = await sendTabMessage<ContentResponse>(tabId, { type: "CS_PING" });
  if (ping && ping.ok) return;
  await chrome.scripting.executeScript({ target: { tabId }, files: ["content.js"] });
  for (let i = 0; i < 12; i++) {
    await new Promise((resolve) => window.setTimeout(resolve, 120));
    const p = await sendTabMessage<ContentResponse>(tabId, { type: "CS_PING" });
    if (p && p.ok) return;
  }
  throw new Error("无法注入页面脚本，请刷新当前招聘页面后重试");
}

async function refreshScanState(): Promise<void> {
  if (!activeTab?.id) return;
  const tabId = activeTab.id;
  const res = await sendTabMessage<ContentResponse>(tabId, {
    type: "CS_GET_STATE",
  });
  if (res && res.ok && res.state) {
    const wasActive = isScanActive(scanState);
    const changed = JSON.stringify(res.state) !== JSON.stringify(scanState);
    scanState = res.state;
    if (!isScanActive(scanState)) stopRequested = false;
    if (changed || wasActive !== isScanActive(scanState)) updateScanUI();
  } else if (isScanActive(scanState)) {
    // 页面刷新/跳转导致内容脚本状态丢失
    scanState = null;
    stopRequested = false;
    updateScanUI();
    showError("页面已刷新或已离开受支持的招聘页面，筛选已中断");
  }
}

function guessMimeType(fileName: string, fileType: string): string {
  if (fileType) return fileType;
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".pdf")) return "application/pdf";
  if (lower.endsWith(".docx"))
    return "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  if (lower.endsWith(".json")) return "application/json";
  if (lower.endsWith(".txt")) return "text/plain";
  return "application/octet-stream";
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === "string" ? reader.result : "";
      const comma = result.indexOf(",");
      resolve(comma >= 0 ? result.slice(comma + 1) : result);
    };
    reader.onerror = () => reject(new Error("读取简历文件失败"));
    reader.readAsDataURL(file);
  });
}

async function handleFileSelected(file: File): Promise<void> {
  const lower = file.name.toLowerCase();
  const dot = lower.lastIndexOf(".");
  const ext = dot >= 0 ? lower.slice(dot) : "";
  if (![".pdf", ".docx", ".txt", ".json"].includes(ext)) {
    showError("仅支持 PDF、DOCX、TXT、JSON 格式的简历文件");
    return;
  }
  if (file.size <= 0) {
    showError("简历文件为空");
    return;
  }
  if (file.size > MAX_RESUME_FILE_BYTES) {
    showError(
      `简历文件过大（最大 ${Math.round(MAX_RESUME_FILE_BYTES / 1024 / 1024)}MB）`,
    );
    return;
  }

  syncing = true;
  clearError();
  clearNotice();
  updateActionButtons();
  resumeStatusChip.classList.remove("ok", "warn", "error", "info");
  resumeStatusChip.textContent = "解析中";
  resumeStatusChip.classList.add("info");
  resumeDetail.textContent = "正在上传简历并等待服务端 AI 解析…";

  try {
    const base64 = await fileToBase64(file);
    const result = await bgRequest<ParseResumeResponse>({
      type: "API_UPLOAD_RESUME",
      fileName: file.name,
      mimeType: guessMimeType(file.name, file.type),
      base64,
    });
    syncing = false;
    await refreshResume();
    if (!resumeReady && (result?.resumeVersion !== undefined || result?.status)) {
      resumeStatus = {
        exists: result.exists ?? true,
        status: result.status || "READY",
        resumeVersion: result.resumeVersion,
      };
      resumeError = "";
      updateResumeUI();
    }
    if (resumeReady) {
      showNotice(
        typeof resumeStatus?.resumeVersion === "number"
          ? `简历同步成功，基础数据版本 V${resumeStatus.resumeVersion}`
          : "简历同步成功，已解析为结构化基础数据",
      );
    }
  } catch (err) {
    syncing = false;
    updateResumeUI();
    showError(`简历同步失败：${errorMessage(err)}`);
  }
}

async function handleStartScan(): Promise<void> {
  if (starting || isScanActive(scanState) || !resumeReady || syncing) return;
  const tab = activeTab;
  if (!tab?.id) {
    showError("无法获取当前标签页");
    return;
  }
  if (!currentSite) {
    showError("当前页面不是受支持的招聘页面（BOSS直聘 / 智联招聘 / 猎聘）");
    return;
  }

  starting = true;
  clearError();
  clearNotice();
  stopRequested = false;
  updateActionButtons();

  let sessionId: string | null = null;
  try {
    await ensureContentScript(tab.id);
    const session = await bgRequest<CreateScanSessionResponse>({
      type: "API_CREATE_SCAN_SESSION",
      source: currentSite?.id || "boss",
    });
    sessionId = session.sessionId;
    const res = await sendTabMessage<ContentResponse>(tab.id, {
      type: "CS_START_SCAN",
      sessionId: session.sessionId,
      pagesPerGroup: settings.pagesPerGroup,
      clickMinDelayMs: Math.round(settings.clickMinSeconds * 1000),
      clickMaxDelayMs: Math.round(settings.clickMaxSeconds * 1000),
      thinkingEnabled: settings.thinkingEnabled,
      keywords: settings.keywords,
    });
    if (!res || !res.ok) {
      throw new Error(
        res && !res.ok ? res.error : "页面脚本未响应，请刷新页面后重试",
      );
    }
    starting = false;
    if (res.state) {
      scanState = res.state;
      updateScanUI();
    } else {
      await refreshScanState();
    }
  } catch (err) {
    starting = false;
    if (sessionId) {
      void bgRequest({
        type: "API_STOP_SCAN",
        sessionId,
        reason: "start_failed",
      }).catch(() => undefined);
    }
    showError(`开始筛选失败：${errorMessage(err)}`);
    updateActionButtons();
  }
}

async function handleStopScan(): Promise<void> {
  if (!isScanActive(scanState) || stopRequested) return;
  stopRequested = true;
  updateScanUI();

  const tab = activeTab;
  if (!tab?.id) {
    stopRequested = false;
    return;
  }
  const res = await sendTabMessage<ContentResponse>(tab.id, {
    type: "CS_STOP_SCAN",
  });
  if (!res || !res.ok) {
    // 内容脚本不可用：直接收敛本地状态并尽力通知服务端停止
    const sessionId = scanState?.sessionId || null;
    scanState = {
      ...(scanState || createIdleScanState()),
      status: "stopped",
      message: "已停止筛选",
      finishedAt: Date.now(),
    };
    stopRequested = false;
    updateScanUI();
    if (sessionId) {
      try {
        await bgRequest({
          type: "API_STOP_SCAN",
          sessionId,
          reason: "user_stopped",
        });
      } catch {
        // 忽略
      }
    }
    return;
  }
  await refreshScanState();
}

function parseApiBaseUrl(raw: string): { baseUrl: string; origin: string } {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error("服务端地址不能为空");
  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    throw new Error("服务端地址格式不正确，例如 http://127.0.0.1:3000");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("服务端地址必须以 http:// 或 https:// 开头");
  }
  const baseUrl = `${url.protocol}//${url.host}${url.pathname.replace(/\/+$/, "")}`;
  return { baseUrl, origin: url.origin };
}

async function handleSaveSettings(): Promise<void> {
  settingsMsg.textContent = "";
  try {
    const { baseUrl, origin } = parseApiBaseUrl(apiBaseUrlInput.value);
    const pages = Number(pagesPerGroupInput.value);
    if (
      !Number.isInteger(pages) ||
      pages < MIN_PAGES_PER_GROUP ||
      pages > MAX_PAGES_PER_GROUP
    ) {
      throw new Error(
        `每个分组扫描页数需为 ${MIN_PAGES_PER_GROUP}-${MAX_PAGES_PER_GROUP} 的整数`,
      );
    }
    const clickMinSeconds = Number(clickMinSecondsInput.value);
    const clickMaxSeconds = Number(clickMaxSecondsInput.value);
    if (
      !Number.isFinite(clickMinSeconds) ||
      clickMinSeconds < MIN_CLICK_DELAY_SECONDS ||
      clickMinSeconds > MAX_CLICK_DELAY_SECONDS
    ) {
      throw new Error(
        `最小点击间隔需为 ${MIN_CLICK_DELAY_SECONDS}-${MAX_CLICK_DELAY_SECONDS} 秒之间的数字`,
      );
    }
    if (
      !Number.isFinite(clickMaxSeconds) ||
      clickMaxSeconds < MIN_CLICK_DELAY_SECONDS ||
      clickMaxSeconds > MAX_CLICK_DELAY_SECONDS
    ) {
      throw new Error(
        `最大点击间隔需为 ${MIN_CLICK_DELAY_SECONDS}-${MAX_CLICK_DELAY_SECONDS} 秒之间的数字`,
      );
    }
    if (clickMinSeconds > clickMaxSeconds) {
      throw new Error("最小点击间隔不能大于最大点击间隔");
    }

    const parsed = new URL(origin);
    const host = parsed.hostname.toLowerCase();
    const isLocal =
      host === "localhost" || host === "127.0.0.1" || host === "[::1]";
    if (!isLocal) {
      let granted = false;
      try {
        // Chrome 匹配模式不支持端口号，按协议 + 主机名申请即可覆盖该主机的所有端口
        granted = await chrome.permissions.request({
          origins: [`${parsed.protocol}//${parsed.hostname}/*`],
        });
      } catch (err) {
        throw new Error(`请求访问服务端地址权限失败：${errorMessage(err)}`);
      }
      if (!granted) {
        throw new Error("未授予访问该服务端地址的权限，设置未保存");
      }
    }

    const thinkingEnabled = thinkingEnabledInput.checked;
    const keywords = parseKeywordInput(keywordsInput.value);
    if (keywords.length > MAX_KEYWORDS) {
      throw new Error(
        `最多配置 ${MAX_KEYWORDS} 个自定义关键词（当前 ${keywords.length} 个）`,
      );
    }
    await chrome.storage.local.set({
      [STORAGE_KEYS.apiBaseUrl]: baseUrl,
      [STORAGE_KEYS.pagesPerGroup]: pages,
      [STORAGE_KEYS.clickMinSeconds]: clickMinSeconds,
      [STORAGE_KEYS.clickMaxSeconds]: clickMaxSeconds,
      [STORAGE_KEYS.thinkingEnabled]: thinkingEnabled,
      [STORAGE_KEYS.keywords]: keywords,
    });
    settings = {
      apiBaseUrl: baseUrl,
      pagesPerGroup: pages,
      clickMinSeconds,
      clickMaxSeconds,
      thinkingEnabled,
      keywords,
    };
    apiBaseUrlInput.value = baseUrl;
    pagesPerGroupInput.value = String(pages);
    clickMinSecondsInput.value = String(clickMinSeconds);
    clickMaxSecondsInput.value = String(clickMaxSeconds);
    thinkingEnabledInput.checked = thinkingEnabled;
    keywordsInput.value = keywords.join("\n");
    settingsMsg.textContent = "设置已保存";
    clearNotice();
    await refreshResume();
  } catch (err) {
    settingsMsg.textContent = errorMessage(err);
  }
}

function bindEvents(): void {
  syncResumeBtn.addEventListener("click", () => {
    if (syncResumeBtn.disabled) return;
    clearError();
    resumeFileInput.click();
  });

  resumeFileInput.addEventListener("change", () => {
    const file = resumeFileInput.files?.[0];
    resumeFileInput.value = "";
    if (!file) return;
    void handleFileSelected(file);
  });

  startScanBtn.addEventListener("click", () => {
    void handleStartScan();
  });

  stopScanBtn.addEventListener("click", () => {
    void handleStopScan();
  });

  reviewFilteredBtn.addEventListener("click", () => {
    chrome.tabs
      .create({ url: chrome.runtime.getURL("review.html") })
      .catch((err: unknown) => {
        showError(`打开复核页面失败：${errorMessage(err)}`);
      });
  });

  saveSettingsBtn.addEventListener("click", () => {
    void handleSaveSettings();
  });
}

async function init(): Promise<void> {
  bindEvents();
  settings = await loadSettings();
  apiBaseUrlInput.value = settings.apiBaseUrl;
  pagesPerGroupInput.value = String(settings.pagesPerGroup);
  clickMinSecondsInput.value = String(settings.clickMinSeconds);
  clickMaxSecondsInput.value = String(settings.clickMaxSeconds);
  thinkingEnabledInput.checked = settings.thinkingEnabled;
  keywordsInput.value = settings.keywords.join("\n");

  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  activeTab = tabs[0] || null;
  const url = activeTab?.url || "";
  currentSite = detectSupportedSite(url);

  if (!currentSite) {
    unsupportedView.classList.remove("hidden");
    supportedView.classList.add("hidden");
    unsupportedCurrent.textContent = url
      ? `当前页面：${url}`
      : "无法获取当前页面地址";
    return;
  }

  unsupportedView.classList.add("hidden");
  supportedView.classList.remove("hidden");
  siteName.textContent = currentSite.name;

  await refreshResume();
  await refreshScanState();

  window.setInterval(() => {
    void refreshScanState();
  }, 600);
}

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => {
    void init();
  });
} else {
  void init();
}
