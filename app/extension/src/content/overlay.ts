import { DISSATISFACTION_REASONS, STORAGE_KEYS } from "../shared/constants";
import { errorMessage, escapeHtml } from "../shared/boss";
import type {
  FeedbackRequest,
  MatchResponse,
  RawJob,
} from "../shared/types";

export interface MatchDialogPayload {
  job: RawJob;
  match: MatchResponse;
}

export interface MatchDialogHandle {
  /** 用户成功提交反馈后 resolve 为反馈内容；被关闭（如停止扫描）则 resolve 为 null */
  result: Promise<FeedbackRequest | null>;
  close(): void;
}

const SUBMIT_LABEL = "确认并继续寻找下一个职位";

interface DialogPosition {
  left: number;
  top: number;
}

function multilineHtml(text: string): string {
  return escapeHtml(text).replace(/\n/g, "<br/>");
}

function normalizeConcerns(list: MatchResponse["concerns"]) {
  if (!Array.isArray(list)) return [];
  return list
    .map((item) => {
      if (typeof item === "string") return { item, analysis: "" };
      return {
        item: String(item?.item || ""),
        analysis: String(item?.analysis || ""),
      };
    })
    .filter((x) => x.item || x.analysis);
}

function buildHtml(payload: MatchDialogPayload): string {
  const { job, match } = payload;
  const concerns = normalizeConcerns(match.concerns);

  const concernsHtml = concerns.length
    ? `<ul class="concern-list">
        ${concerns
          .map(
            (c) => `<li class="concern-item">
              ${c.item ? `<div class="concern-title">${escapeHtml(c.item)}</div>` : ""}
              ${c.analysis ? `<p class="concern-analysis">${multilineHtml(c.analysis)}</p>` : ""}
            </li>`,
          )
          .join("")}
      </ul>`
    : `<p class="empty-concerns">AI 未发现需要特别留意的事项，请结合职位页面自行判断。</p>`;

  const reasonsHtml = DISSATISFACTION_REASONS.map(
    (reason) =>
      `<label class="reason-item"><input type="checkbox" value="${escapeHtml(reason)}" /><span>${escapeHtml(reason)}</span></label>`,
  ).join("");

  return `
    <div class="panel" id="panel">
      <div class="panel-head" id="dragHandle" title="按住拖动窗口">
        <div class="head-main">
          <div class="head-label" id="headLabel"><span class="bell">🔔</span> AI 高匹配 · 需要留意</div>
          <div class="job-title">${escapeHtml(job.title || "（未知职位）")}</div>
        </div>
        <button type="button" id="collapseBtn" class="icon-btn" title="折叠" aria-label="折叠或展开">−</button>
      </div>
      <div class="panel-body" id="panelBody">
        <section class="section concerns-section" id="concernsSection">
          <h3>需要留意</h3>
          ${concernsHtml}
        </section>

        <section class="section feedback-section">
          <h3 id="feedbackHeading">你对这个职位满意吗？</h3>
          <div class="choice-col" id="choiceCol">
            <button type="button" class="choice-btn" data-choice="satisfied">满意，值得进一步了解</button>
            <button type="button" class="choice-btn" data-choice="dissatisfied">不满意，不考虑这个职位</button>
          </div>

          <div id="dissatisfiedArea" class="dissatisfied hidden">
            <div class="field-label">不满意的原因（可多选）</div>
            <div class="reason-grid">${reasonsHtml}</div>
            <div class="field-label">补充说明</div>
            <textarea id="noteInput" rows="2" placeholder="补充具体原因（选择“其他”时必填）"></textarea>
            <div class="field-label">偏好强度</div>
            <div class="strength-row">
              <label class="strength-item"><input type="radio" name="strength" value="soft" checked /><span>软性偏好（这次不合适）</span></label>
              <label class="strength-item"><input type="radio" name="strength" value="hard" /><span>硬性拒绝（以后都不考虑此类）</span></label>
            </div>
          </div>

          <div id="greetingArea" class="greeting hidden">
            <div class="greeting-head">
              <span class="greeting-title">AI 打招呼文本</span>
              <span id="greetingStatus" class="greeting-status"></span>
            </div>
            <div id="greetingText" class="greeting-text hidden"></div>
            <div id="greetingError" class="greeting-error hidden"></div>
            <div class="greeting-actions">
              <button type="button" id="copyGreetingBtn" class="mini-btn primary hidden">复制打招呼文本</button>
              <button type="button" id="retryGreetingBtn" class="mini-btn hidden">重试生成</button>
              <button type="button" id="closeGreetingBtn" class="mini-btn hidden">关闭</button>
              <span id="copyTip" class="copy-tip"></span>
            </div>
          </div>
          <div id="detachedHint" class="detached-hint hidden">已提交反馈并继续筛选下一个职位；复制以上文本后点“关闭”即可。</div>

          <div id="dialogError" class="dialog-error hidden"></div>
          <button id="dialogSubmit" class="submit-btn" type="button" disabled>${SUBMIT_LABEL}</button>
          <p id="feedbackTip" class="feedback-tip">确认后提交给服务端并继续筛选下一个职位。窗口可拖动、可折叠，不会阻挡你查看页面。</p>
        </section>
      </div>
    </div>
  `;
}

const DIALOG_CSS = `
  :host { all: initial; }
  * { box-sizing: border-box; }
  .panel {
    width: 100%;
    max-height: 78vh;
    background: #ffffff;
    border-radius: 14px;
    box-shadow: 0 12px 36px rgba(15, 23, 42, 0.28), 0 0 0 1px rgba(15, 23, 42, 0.08);
    display: flex;
    flex-direction: column;
    overflow: hidden;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
    color: #0f172a;
    font-size: 13px;
    line-height: 1.5;
    pointer-events: auto;
  }
  .panel-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: 8px;
    padding: 10px 12px;
    background: linear-gradient(135deg, #eef6ff 0%, #f5f3ff 100%);
    border-bottom: 1px solid #e2e8f0;
    cursor: move;
    user-select: none;
    touch-action: none;
  }
  .panel.collapsed .panel-head { border-bottom: none; }
  .panel.collapsed .panel-body { display: none; }
  .head-main { min-width: 0; flex: 1; }
  .head-label {
    font-size: 11px;
    font-weight: 600;
    color: #2563eb;
    display: flex;
    align-items: center;
    gap: 4px;
  }
  .bell { font-size: 13px; }
  .job-title {
    margin-top: 2px;
    font-size: 14px;
    font-weight: 700;
    color: #0f172a;
    word-break: break-word;
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
  }
  .panel.collapsed .job-title {
    -webkit-line-clamp: 1;
    margin-top: 1px;
  }
  .icon-btn {
    flex: none;
    width: 24px;
    height: 24px;
    border: 1px solid #cbd5e1;
    background: #ffffff;
    border-radius: 6px;
    cursor: pointer;
    font-size: 14px;
    line-height: 1;
    color: #475569;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 0;
    font-family: inherit;
  }
  .icon-btn:hover { background: #f1f5f9; }
  .panel-body {
    padding: 10px 12px 12px;
    overflow-y: auto;
    overscroll-behavior: contain;
    scrollbar-width: none;
    -ms-overflow-style: none;
  }
  .panel-body::-webkit-scrollbar {
    width: 0;
    height: 0;
    display: none;
  }
  .section { margin-bottom: 10px; }
  .section:last-child { margin-bottom: 0; }
  .section h3 {
    margin: 0 0 6px;
    font-size: 12px;
    font-weight: 700;
    color: #1e293b;
  }
  .concern-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .concern-item {
    background: #fffbeb;
    border: 1px solid #fde68a;
    border-radius: 8px;
    padding: 7px 9px;
  }
  .concern-title {
    font-size: 13px;
    font-weight: 600;
    color: #92400e;
    word-break: break-word;
  }
  .concern-analysis {
    margin: 3px 0 0;
    font-size: 12px;
    line-height: 1.55;
    color: #78350f;
    word-break: break-word;
  }
  .empty-concerns {
    margin: 0;
    font-size: 12px;
    color: #64748b;
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 8px;
    padding: 8px 10px;
  }
  .feedback-section {
    border-top: 1px solid #e2e8f0;
    padding-top: 10px;
  }
  .choice-col { display: flex; flex-direction: column; gap: 6px; }
  .choice-btn {
    width: 100%;
    border: 1.5px solid #cbd5e1;
    background: #ffffff;
    color: #1e293b;
    border-radius: 8px;
    padding: 8px 10px;
    font-size: 13px;
    font-weight: 600;
    cursor: pointer;
    transition: all 0.15s ease;
    font-family: inherit;
    text-align: left;
  }
  .choice-btn:hover:not(:disabled) { border-color: #60a5fa; background: #f8fbff; }
  .choice-btn:disabled { cursor: default; }
  .choice-btn.selected[data-choice="satisfied"] {
    border-color: #16a34a;
    background: #ecfdf5;
    color: #166534;
  }
  .choice-btn.selected[data-choice="dissatisfied"] {
    border-color: #dc2626;
    background: #fef2f2;
    color: #991b1b;
  }
  .dissatisfied {
    margin-top: 8px;
    background: #f8fafc;
    border: 1px solid #e2e8f0;
    border-radius: 8px;
    padding: 8px 9px;
  }
  .field-label {
    font-size: 12px;
    font-weight: 600;
    color: #334155;
    margin: 8px 0 4px;
  }
  .field-label:first-child { margin-top: 0; }
  .reason-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 4px 8px;
  }
  .reason-item {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 12px;
    color: #334155;
    cursor: pointer;
    line-height: 1.35;
  }
  .reason-item input { margin: 0; accent-color: #2563eb; flex: none; }
  .dissatisfied textarea {
    width: 100%;
    resize: vertical;
    border: 1px solid #cbd5e1;
    border-radius: 6px;
    padding: 6px 8px;
    font-size: 12px;
    line-height: 1.5;
    font-family: inherit;
    color: #0f172a;
    background: #ffffff;
  }
  .dissatisfied textarea:focus { outline: 2px solid #93c5fd; border-color: #3b82f6; }
  .strength-row { display: flex; flex-direction: column; gap: 4px; }
  .strength-item {
    display: flex;
    align-items: center;
    gap: 5px;
    font-size: 12px;
    color: #334155;
    cursor: pointer;
  }
  .strength-item input { margin: 0; accent-color: #2563eb; flex: none; }
  .greeting {
    margin-top: 8px;
    background: #f0f9ff;
    border: 1px solid #bae6fd;
    border-radius: 8px;
    padding: 8px 9px;
  }
  .greeting-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
  }
  .greeting-title {
    font-size: 12px;
    font-weight: 700;
    color: #075985;
  }
  .greeting-status {
    font-size: 11px;
    font-weight: 500;
    color: #0284c7;
  }
  .greeting-text {
    margin-top: 6px;
    background: #ffffff;
    border: 1px solid #e0f2fe;
    border-radius: 6px;
    padding: 7px 8px;
    font-size: 13px;
    line-height: 1.6;
    color: #0f172a;
    white-space: pre-wrap;
    word-break: break-word;
    user-select: text;
    -webkit-user-select: text;
    cursor: text;
  }
  .greeting-error {
    margin-top: 6px;
    background: #fef2f2;
    border: 1px solid #fecaca;
    color: #b91c1c;
    font-size: 12px;
    border-radius: 6px;
    padding: 6px 8px;
    line-height: 1.45;
    word-break: break-word;
  }
  .greeting-actions {
    margin-top: 6px;
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
  }
  .mini-btn {
    border: 1px solid #cbd5e1;
    background: #ffffff;
    color: #1e293b;
    border-radius: 6px;
    padding: 5px 9px;
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    font-family: inherit;
    transition: background 0.15s ease, opacity 0.15s ease;
  }
  .mini-btn:hover:not(:disabled) { background: #f8fafc; border-color: #94a3b8; }
  .mini-btn.primary {
    background: #0284c7;
    border-color: #0284c7;
    color: #ffffff;
  }
  .mini-btn.primary:hover:not(:disabled) { background: #0369a1; border-color: #0369a1; }
  .mini-btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .copy-tip { font-size: 11px; color: #15803d; line-height: 1.4; }
  .detached-hint { margin-top: 6px; font-size: 11px; color: #64748b; line-height: 1.45; }
  .head-label.detached { color: #15803d; }
  .dialog-error {
    margin-top: 8px;
    background: #fef2f2;
    border: 1px solid #fecaca;
    color: #b91c1c;
    font-size: 12px;
    border-radius: 6px;
    padding: 6px 8px;
    line-height: 1.45;
  }
  .submit-btn {
    margin-top: 10px;
    width: 100%;
    border: none;
    border-radius: 8px;
    background: #2563eb;
    color: #ffffff;
    font-size: 13px;
    font-weight: 600;
    padding: 9px 12px;
    cursor: pointer;
    font-family: inherit;
    transition: background 0.15s ease;
  }
  .submit-btn:hover:not(:disabled) { background: #1d4ed8; }
  .submit-btn:disabled { background: #cbd5e1; color: #f8fafc; cursor: not-allowed; }
  .feedback-tip { margin: 6px 0 0; font-size: 11px; color: #64748b; line-height: 1.45; }
  .hidden { display: none !important; }
`;

function readSavedDialogPosition(): Promise<DialogPosition | null> {
  return new Promise((resolve) => {
    try {
      if (typeof chrome === "undefined" || !chrome.storage?.local?.get) {
        resolve(null);
        return;
      }
      Promise.resolve(chrome.storage.local.get(STORAGE_KEYS.dialogPosition))
        .then((data) => {
          const raw = data?.[STORAGE_KEYS.dialogPosition] as unknown;
          if (raw && typeof raw === "object") {
            const left = Number((raw as { left?: unknown }).left);
            const top = Number((raw as { top?: unknown }).top);
            if (Number.isFinite(left) && Number.isFinite(top)) {
              resolve({ left, top });
              return;
            }
          }
          resolve(null);
        })
        .catch(() => resolve(null));
    } catch {
      resolve(null);
    }
  });
}

function writeSavedDialogPosition(pos: DialogPosition): void {
  try {
    if (typeof chrome === "undefined" || !chrome.storage?.local?.set) return;
    Promise.resolve(
      chrome.storage.local.set({ [STORAGE_KEYS.dialogPosition]: pos }),
    ).catch(() => undefined);
  } catch {
    // 忽略存储失败，不影响浮窗使用
  }
}

/** 满意提交后保留在页面上的打招呼面板（下一次弹窗打开时自动关闭旧的） */
let activeDetachedPanelCleanup: (() => void) | null = null;

export function openMatchDialog(
  payload: MatchDialogPayload,
  onSubmit: (feedback: FeedbackRequest) => Promise<void>,
  onFirstInteraction: (() => void) | undefined,
  requestGreeting: () => Promise<string>,
): MatchDialogHandle {
  try {
    activeDetachedPanelCleanup?.();
  } catch {
    // 忽略旧面板关闭失败
  }
  activeDetachedPanelCleanup = null;

  const host = document.createElement("div");
  host.id = "job-matcher-dialog-host";
  // 只占据浮窗自身大小，不使用全屏遮罩，页面其余区域可正常点击/滚动
  host.style.position = "fixed";
  host.style.right = "20px";
  host.style.bottom = "20px";
  host.style.width = "344px";
  host.style.maxWidth = "calc(100vw - 16px)";
  host.style.zIndex = "2147483647";
  host.style.pointerEvents = "auto";
  host.style.visibility = "hidden";

  const shadow = host.attachShadow({ mode: "closed" });
  const styleEl = document.createElement("style");
  styleEl.textContent = DIALOG_CSS;
  shadow.appendChild(styleEl);

  const wrapper = document.createElement("div");
  wrapper.innerHTML = buildHtml(payload);
  shadow.appendChild(wrapper);
  (document.body || document.documentElement).appendChild(host);

  const $ = <T extends HTMLElement>(id: string): T => {
    const el = shadow.getElementById(id);
    if (!el) throw new Error(`浮窗元素缺失：${id}`);
    return el as T;
  };

  const panel = $<HTMLDivElement>("panel");
  const headLabel = $<HTMLDivElement>("headLabel");
  const dragHandle = $<HTMLDivElement>("dragHandle");
  const collapseBtn = $<HTMLButtonElement>("collapseBtn");
  const concernsSection = $<HTMLElement>("concernsSection");
  const feedbackHeading = $<HTMLHeadingElement>("feedbackHeading");
  const choiceCol = $<HTMLDivElement>("choiceCol");
  const dissatisfiedArea = $<HTMLDivElement>("dissatisfiedArea");
  const noteInput = $<HTMLTextAreaElement>("noteInput");
  const greetingArea = $<HTMLDivElement>("greetingArea");
  const greetingStatus = $<HTMLSpanElement>("greetingStatus");
  const greetingTextEl = $<HTMLDivElement>("greetingText");
  const greetingErrorEl = $<HTMLDivElement>("greetingError");
  const copyGreetingBtn = $<HTMLButtonElement>("copyGreetingBtn");
  const retryGreetingBtn = $<HTMLButtonElement>("retryGreetingBtn");
  const closeGreetingBtn = $<HTMLButtonElement>("closeGreetingBtn");
  const detachedHint = $<HTMLDivElement>("detachedHint");
  const copyTip = $<HTMLSpanElement>("copyTip");
  const errorEl = $<HTMLDivElement>("dialogError");
  const submitBtn = $<HTMLButtonElement>("dialogSubmit");
  const feedbackTip = $<HTMLParagraphElement>("feedbackTip");
  const choiceBtns = Array.from(
    shadow.querySelectorAll<HTMLButtonElement>(".choice-btn"),
  );
  const reasonInputs = Array.from(
    shadow.querySelectorAll<HTMLInputElement>(".reason-item input"),
  );
  const strengthInputs = Array.from(
    shadow.querySelectorAll<HTMLInputElement>('input[name="strength"]'),
  );

  let satisfied: boolean | null = null;
  let submitting = false;
  let resultDelivered = false;
  let hostClosed = false;
  let detached = false;
  let interacted = false;
  const selectedReasons = new Set<string>();
  let strength: "hard" | "soft" = "soft";

  let greetingState: "idle" | "loading" | "ready" | "error" = "idle";
  let greetingTextValue = "";
  let greetingErrorText = "";
  let greetingStarted = false;
  let copyTipTimer: number | null = null;

  let resolveResultPromise!: (value: FeedbackRequest | null) => void;
  const result = new Promise<FeedbackRequest | null>((resolve) => {
    resolveResultPromise = resolve;
  });

  function applySavedPosition(pos: DialogPosition): void {
    const rect = host.getBoundingClientRect();
    const width = rect.width || 344;
    const height = rect.height || 200;
    const maxLeft = Math.max(8, window.innerWidth - width - 8);
    const maxTop = Math.max(8, window.innerHeight - height - 8);
    const left = Math.min(Math.max(8, pos.left), maxLeft);
    const top = Math.min(Math.max(8, pos.top), maxTop);
    host.style.left = `${left}px`;
    host.style.top = `${top}px`;
    host.style.right = "auto";
    host.style.bottom = "auto";
  }

  function persistCurrentPosition(): void {
    if (hostClosed) return;
    const rect = host.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    writeSavedDialogPosition({
      left: Math.round(rect.left),
      top: Math.round(rect.top),
    });
  }

  // 恢复上次拖动后的位置（超出当前视口时自动收回到可见区域）
  void readSavedDialogPosition().then((pos) => {
    if (hostClosed) return;
    if (pos) applySavedPosition(pos);
    host.style.visibility = "visible";
  });

  function notifyInteraction(): void {
    if (interacted) return;
    interacted = true;
    try {
      onFirstInteraction?.();
    } catch {
      // 忽略提示音关闭失败
    }
  }

  function showError(message: string): void {
    errorEl.textContent = message;
    errorEl.classList.remove("hidden");
  }

  function hideError(): void {
    errorEl.textContent = "";
    errorEl.classList.add("hidden");
  }

  function clearCopyTip(): void {
    if (copyTipTimer !== null) {
      window.clearTimeout(copyTipTimer);
      copyTipTimer = null;
    }
    copyTip.textContent = "";
  }

  function setCopyTip(text: string): void {
    clearCopyTip();
    copyTip.textContent = text;
    if (text.startsWith("已复制")) {
      copyTipTimer = window.setTimeout(() => {
        copyTip.textContent = "";
        copyTipTimer = null;
      }, 4000);
    }
  }

  function updateGreetingUI(): void {
    const show = satisfied === true;
    greetingArea.classList.toggle("hidden", !show);
    if (!show) return;
    greetingStatus.textContent =
      greetingState === "loading"
        ? "生成中…"
        : greetingState === "ready"
          ? "已生成"
          : greetingState === "error"
            ? "生成失败"
            : "";
    const hasText = greetingState === "ready" && !!greetingTextValue;
    greetingTextEl.textContent = hasText ? greetingTextValue : "";
    greetingTextEl.classList.toggle("hidden", !hasText);
    const hasError = greetingState === "error";
    greetingErrorEl.textContent = hasError ? greetingErrorText : "";
    greetingErrorEl.classList.toggle("hidden", !hasError);
    copyGreetingBtn.classList.toggle("hidden", !hasText);
    copyGreetingBtn.disabled = !hasText;
    retryGreetingBtn.classList.toggle("hidden", !hasError);
  }

  function updateSubmitState(): void {
    if (submitting) {
      submitBtn.disabled = true;
      return;
    }
    submitBtn.disabled = satisfied === null || detached;
    submitBtn.textContent = SUBMIT_LABEL;
  }

  function startGreeting(): void {
    if (greetingStarted) return;
    greetingStarted = true;
    greetingState = "loading";
    greetingTextValue = "";
    greetingErrorText = "";
    clearCopyTip();
    updateGreetingUI();
    updateSubmitState();
    void (async () => {
      try {
        const text = (await requestGreeting()).trim();
        if (hostClosed) return;
        if (!text) throw new Error("AI 未返回打招呼文本");
        greetingTextValue = text;
        greetingState = "ready";
      } catch (err) {
        if (hostClosed) return;
        greetingErrorText = errorMessage(err);
        greetingState = "error";
      }
      updateGreetingUI();
      updateSubmitState();
    })();
  }

  function retryGreeting(): void {
    if (greetingState === "loading") return;
    greetingStarted = false;
    greetingState = "idle";
    greetingTextValue = "";
    greetingErrorText = "";
    startGreeting();
  }

  /* ---------------- 拖动 ---------------- */

  let dragging = false;
  let dragOffsetX = 0;
  let dragOffsetY = 0;

  function onDragMove(ev: PointerEvent): void {
    if (!dragging) return;
    ev.preventDefault();
    const rect = host.getBoundingClientRect();
    const maxLeft = Math.max(8, window.innerWidth - rect.width - 8);
    const maxTop = Math.max(8, window.innerHeight - rect.height - 8);
    const left = Math.min(Math.max(8, ev.clientX - dragOffsetX), maxLeft);
    const top = Math.min(Math.max(8, ev.clientY - dragOffsetY), maxTop);
    host.style.left = `${left}px`;
    host.style.top = `${top}px`;
    host.style.right = "auto";
    host.style.bottom = "auto";
  }

  function onDragEnd(): void {
    if (!dragging) return;
    dragging = false;
    panel.classList.remove("dragging");
    window.removeEventListener("pointermove", onDragMove, true);
    window.removeEventListener("pointerup", onDragEnd, true);
    window.removeEventListener("pointercancel", onDragEnd, true);
    persistCurrentPosition();
  }

  dragHandle.addEventListener("pointerdown", (ev) => {
    if (ev.button !== 0) return;
    const target = ev.target;
    if (target instanceof Element && target.closest("#collapseBtn")) return;
    notifyInteraction();
    const rect = host.getBoundingClientRect();
    dragOffsetX = ev.clientX - rect.left;
    dragOffsetY = ev.clientY - rect.top;
    dragging = true;
    ev.preventDefault();
    window.addEventListener("pointermove", onDragMove, true);
    window.addEventListener("pointerup", onDragEnd, true);
    window.addEventListener("pointercancel", onDragEnd, true);
  });

  collapseBtn.addEventListener("click", (ev) => {
    ev.stopPropagation();
    notifyInteraction();
    const collapsed = panel.classList.toggle("collapsed");
    collapseBtn.textContent = collapsed ? "+" : "−";
    collapseBtn.title = collapsed ? "展开" : "折叠";
    if (!collapsed && host.style.top) {
      // 展开后避免超出屏幕底部
      window.requestAnimationFrame(() => {
        const rect = host.getBoundingClientRect();
        if (rect.bottom > window.innerHeight - 8) {
          host.style.top = `${Math.max(8, window.innerHeight - rect.height - 8)}px`;
          host.style.bottom = "auto";
          persistCurrentPosition();
        }
      });
    }
  });

  // 用户在浮窗内的任何点击/按键都说明已注意到提醒，可停止铃声
  host.addEventListener("pointerdown", notifyInteraction, true);
  host.addEventListener("keydown", notifyInteraction, true);

  /* ---------------- 反馈表单 ---------------- */

  function deliverResult(value: FeedbackRequest | null): void {
    if (resultDelivered) return;
    resultDelivered = true;
    resolveResultPromise(value);
  }

  function closeHost(): void {
    if (hostClosed) return;
    hostClosed = true;
    clearCopyTip();
    onDragEnd();
    host.remove();
    if (activeDetachedPanelCleanup === closeHost) {
      activeDetachedPanelCleanup = null;
    }
    deliverResult(null);
  }

  choiceBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      if (submitting || hostClosed || detached) return;
      notifyInteraction();
      satisfied = btn.dataset.choice === "satisfied";
      choiceBtns.forEach((b) => b.classList.toggle("selected", b === btn));
      dissatisfiedArea.classList.toggle("hidden", satisfied);
      hideError();
      if (satisfied) startGreeting();
      updateGreetingUI();
      updateSubmitState();
    });
  });

  reasonInputs.forEach((input) => {
    input.addEventListener("change", () => {
      if (input.checked) selectedReasons.add(input.value);
      else selectedReasons.delete(input.value);
      hideError();
    });
  });

  noteInput.addEventListener("input", hideError);

  strengthInputs.forEach((input) => {
    input.addEventListener("change", () => {
      if (input.checked) {
        strength = input.value === "hard" ? "hard" : "soft";
      }
    });
  });

  copyGreetingBtn.addEventListener("click", async () => {
    if (greetingState !== "ready" || !greetingTextValue) return;
    notifyInteraction();
    let copied = false;
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === "function") {
        await navigator.clipboard.writeText(greetingTextValue);
        copied = true;
      }
    } catch {
      copied = false;
    }
    if (!copied) {
      try {
        const ta = document.createElement("textarea");
        ta.value = greetingTextValue;
        ta.style.position = "fixed";
        ta.style.left = "-9999px";
        ta.style.opacity = "0";
        (document.body || document.documentElement).appendChild(ta);
        ta.focus();
        ta.select();
        copied = document.execCommand("copy");
        ta.remove();
      } catch {
        copied = false;
      }
    }
    setCopyTip(copied ? "已复制，可直接粘贴发给 HR" : "复制失败，请手动选中文本复制");
  });

  retryGreetingBtn.addEventListener("click", () => {
    notifyInteraction();
    retryGreeting();
  });

  closeGreetingBtn.addEventListener("click", () => {
    notifyInteraction();
    closeHost();
  });

  async function handleSubmit(): Promise<void> {
    if (submitting || hostClosed || detached || satisfied === null) return;
    const reasons = Array.from(selectedReasons);
    const noteText = noteInput.value.trim();

    if (!satisfied) {
      if (!reasons.length && !noteText) {
        showError("请选择不满意原因，或填写补充说明");
        return;
      }
      if (reasons.includes("其他") && !noteText) {
        showError("选择了“其他”时，请填写补充说明");
        return;
      }
    }

    hideError();
    submitting = true;
    submitBtn.disabled = true;
    submitBtn.textContent = "提交中…";

    const feedback: FeedbackRequest = satisfied
      ? { satisfied: true, reasons: [] }
      : {
          satisfied: false,
          reasons,
          note: noteText || undefined,
          preferenceStrength: strength,
        };

    try {
      await onSubmit(feedback);
      if (hostClosed) return;
      if (satisfied) {
        submitting = false;
        detached = true;
        // 提交成功后立即放行扫描流程，不再需要第二次点击
        deliverResult(feedback);
        choiceBtns.forEach((b) => {
          b.disabled = true;
        });
        concernsSection.classList.add("hidden");
        feedbackHeading.classList.add("hidden");
        choiceCol.classList.add("hidden");
        dissatisfiedArea.classList.add("hidden");
        errorEl.classList.add("hidden");
        feedbackTip.classList.add("hidden");
        submitBtn.classList.add("hidden");
        greetingArea.classList.remove("hidden");
        closeGreetingBtn.classList.remove("hidden");
        detachedHint.classList.remove("hidden");
        headLabel.classList.add("detached");
        headLabel.textContent = "已提交满意 · 已继续筛选下一个职位";
        if (greetingState === "idle") startGreeting();
        activeDetachedPanelCleanup = closeHost;
        updateGreetingUI();
        updateSubmitState();
      } else {
        deliverResult(feedback);
        closeHost();
      }
    } catch (err) {
      submitting = false;
      showError(`提交失败：${errorMessage(err)}`);
      updateSubmitState();
    }
  }

  submitBtn.addEventListener("click", () => {
    void handleSubmit();
  });

  return {
    result,
    close() {
      closeHost();
    },
  };
}
