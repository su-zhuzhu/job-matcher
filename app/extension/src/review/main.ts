import "./review.css";
import { errorMessage } from "../shared/boss";
import { bgRequest } from "../shared/messages";
import type {
  FeedbackRequest,
  FilteredEvaluationItem,
  FilteredEvaluationListResponse,
} from "../shared/types";

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`缺少页面元素 #${id}`);
  return node as T;
}

const progressEl = el<HTMLDivElement>("progress");
const loadingEl = el<HTMLDivElement>("loading");
const errorBanner = el<HTMLDivElement>("errorBanner");
const emptyState = el<HTMLDivElement>("emptyState");
const contentEl = el<HTMLDivElement>("content");
const jobTitle = el<HTMLHeadingElement>("jobTitle");
const matchLevel = el<HTMLSpanElement>("matchLevel");
const jobCompany = el<HTMLDivElement>("jobCompany");
const jobSalary = el<HTMLSpanElement>("jobSalary");
const jobLocation = el<HTMLSpanElement>("jobLocation");
const jobExperience = el<HTMLSpanElement>("jobExperience");
const jobEducation = el<HTMLSpanElement>("jobEducation");
const jobJd = el<HTMLDivElement>("jobJd");
const matchScore = el<HTMLSpanElement>("matchScore");
const summaryEl = el<HTMLParagraphElement>("summary");
const concernsEl = el<HTMLDivElement>("concerns");
const savedMsg = el<HTMLDivElement>("savedMsg");
const actionError = el<HTMLDivElement>("actionError");
const actionsEl = el<HTMLDivElement>("actions");
const acceptBtn = el<HTMLButtonElement>("acceptBtn");
const openBtn = el<HTMLButtonElement>("openBtn");
const nextBtn = el<HTMLButtonElement>("nextBtn");

const REVIEW_FEEDBACK_NOTE = "用户复核被过滤职位后认为：不应该被过滤";

let items: FilteredEvaluationItem[] = [];
let index = 0;
let submitting = false;
let advancing = false;
/** 本次打开复核页后已标记“不应该被过滤”的评估（服务端列表中已被排除，本地保留当前卡片与状态） */
const reviewedIds = new Set<string>();

function sourceLabel(source: string): string {
  const normalized = (source || "").toLowerCase();
  if (normalized === "boss") return "BOSS直聘";
  if (normalized === "zhaopin") return "智联招聘";
  if (normalized === "liepin") return "猎聘";
  return source || "未知来源";
}

function normalizeConcerns(list: FilteredEvaluationItem["concerns"]) {
  if (!Array.isArray(list)) return [];
  return list
    .map((entry) => {
      if (typeof entry === "string") return { item: entry, analysis: "" };
      return {
        item: String(entry?.item || ""),
        analysis: String(entry?.analysis || ""),
      };
    })
    .filter((x) => x.item || x.analysis);
}

function appendReviewItem(
  container: HTMLElement,
  options: {
    className: string;
    title: string;
    lines: Array<{ label: string; text: string }>;
  },
): void {
  const box = document.createElement("div");
  box.className = `review-item ${options.className}`.trim();
  if (options.title) {
    const titleEl = document.createElement("div");
    titleEl.className = "review-item-title";
    titleEl.textContent = options.title;
    box.appendChild(titleEl);
  }
  for (const line of options.lines) {
    if (!line.text) continue;
    const lineEl = document.createElement("div");
    lineEl.className = "review-item-line";
    const labelEl = document.createElement("span");
    labelEl.className = "review-item-label";
    labelEl.textContent = `${line.label}：`;
    lineEl.appendChild(labelEl);
    lineEl.appendChild(document.createTextNode(line.text));
    box.appendChild(lineEl);
  }
  container.appendChild(box);
}

function appendReviewEmptyHint(container: HTMLElement, text: string): void {
  const hint = document.createElement("p");
  hint.className = "review-empty-hint";
  hint.textContent = text;
  container.appendChild(hint);
}

function appendJdSection(container: HTMLElement, heading: string, text: string): void {
  const section = document.createElement("div");
  section.className = "jd-section";
  const h4 = document.createElement("h4");
  h4.textContent = heading;
  const p = document.createElement("p");
  p.className = "jd-text";
  p.textContent = text;
  section.appendChild(h4);
  section.appendChild(p);
  container.appendChild(section);
}

function renderJobJd(item: FilteredEvaluationItem): void {
  const description = (item.job?.description || "").trim();
  const requirements = (item.job?.requirements || "").trim();
  jobJd.replaceChildren();
  if (!description && !requirements) {
    const empty = document.createElement("p");
    empty.className = "jd-empty";
    empty.textContent = "（无 JD 信息）";
    jobJd.appendChild(empty);
    return;
  }
  if (description) appendJdSection(jobJd, "职位描述", description);
  if (requirements) appendJdSection(jobJd, "任职要求", requirements);
}

function render(): void {
  const item = items[index];
  if (!item) return;
  actionError.classList.add("hidden");
  progressEl.textContent = `${index + 1} / ${items.length}`;

  const job = item.job || ({} as FilteredEvaluationItem["job"]);
  jobTitle.textContent = job.title || "（未知职位）";
  const level = String(item.matchLevel || "").toUpperCase();
  matchLevel.textContent = level || "-";
  matchLevel.className = "match-badge";
  if (level === "MEDIUM") matchLevel.classList.add("match-medium");
  else if (level === "LOW") matchLevel.classList.add("match-low");

  jobCompany.textContent = [job.company || "未知公司", sourceLabel(job.source)]
    .filter(Boolean)
    .join(" · ");
  jobSalary.textContent = `薪资：${job.salary || "未标注"}`;
  const location = [job.city, job.district].filter(Boolean).join("·");
  jobLocation.textContent = `地点：${location || "未标注"}`;
  jobExperience.textContent = `经验：${job.experience || "未标注"}`;
  jobEducation.textContent = `学历：${job.education || "未标注"}`;

  renderJobJd(item);

  const score = Number(item.matchScore);
  matchScore.textContent = `匹配分 ${
    Number.isFinite(score) ? Math.round(score * 10) / 10 : "-"
  } 分`;
  summaryEl.textContent = item.summary || "（无）";

  const concerns = normalizeConcerns(item.concerns);
  concernsEl.replaceChildren();
  if (!concerns.length) {
    appendReviewEmptyHint(concernsEl, "AI 未发现需要留意的事项");
  } else {
    for (const concern of concerns) {
      appendReviewItem(concernsEl, {
        className: "concern",
        title: concern.item,
        lines: [{ label: "分析", text: concern.analysis }],
      });
    }
  }

  const reviewed = reviewedIds.has(item.evaluationId);
  const busy = submitting || advancing;
  acceptBtn.disabled = busy || reviewed;
  acceptBtn.textContent = submitting
    ? "正在提交…"
    : reviewed
      ? "已标记不应被过滤"
      : "不应该被过滤";
  openBtn.disabled = busy || !(job.url || "").trim();
  nextBtn.disabled = busy || index >= items.length - 1;
  nextBtn.textContent = advancing ? "正在保存…" : "下一个";
  nextBtn.title = nextBtn.disabled && !busy ? "已经是最后一个" : "";
  savedMsg.classList.toggle("hidden", !reviewed);
}

async function load(): Promise<void> {
  loadingEl.classList.remove("hidden");
  errorBanner.classList.add("hidden");
  emptyState.classList.add("hidden");
  contentEl.classList.add("hidden");
  actionsEl.classList.add("hidden");
  progressEl.textContent = "";
  try {
    const data = await bgRequest<FilteredEvaluationListResponse>({
      type: "API_GET_FILTERED_EVALUATIONS",
    });
    items = Array.isArray(data?.items)
      ? data.items.filter(
          (item) => item && typeof item === "object" && typeof item.evaluationId === "string",
        )
      : [];
  } catch (err) {
    loadingEl.classList.add("hidden");
    errorBanner.textContent = `加载被过滤职位失败：${errorMessage(err)}`;
    errorBanner.classList.remove("hidden");
    return;
  }
  loadingEl.classList.add("hidden");
  if (!items.length) {
    emptyState.classList.remove("hidden");
    return;
  }
  index = 0;
  contentEl.classList.remove("hidden");
  actionsEl.classList.remove("hidden");
  render();
}

async function handleAccept(): Promise<void> {
  const item = items[index];
  if (!item || submitting || advancing || reviewedIds.has(item.evaluationId)) return;
  submitting = true;
  render();
  try {
    const feedback: FeedbackRequest = {
      satisfied: true,
      reasons: [],
      note: REVIEW_FEEDBACK_NOTE,
    };
    await bgRequest<unknown>({
      type: "API_SUBMIT_FEEDBACK",
      evaluationId: item.evaluationId,
      feedback,
    });
    submitting = false;
    reviewedIds.add(item.evaluationId);
    render();
  } catch (err) {
    submitting = false;
    render();
    actionError.textContent = `保存失败：${errorMessage(err)}`;
    actionError.classList.remove("hidden");
  }
}

function handleOpen(): void {
  const item = items[index];
  const url = (item?.job?.url || "").trim();
  if (!url || submitting || advancing) return;
  try {
    chrome.tabs.create({ url }).catch((err: unknown) => {
      actionError.textContent = `打开链接失败：${errorMessage(err)}`;
      actionError.classList.remove("hidden");
    });
  } catch (err) {
    actionError.textContent = `打开链接失败：${errorMessage(err)}`;
    actionError.classList.remove("hidden");
  }
}

async function handleNext(): Promise<void> {
  const item = items[index];
  if (!item || submitting || advancing || index >= items.length - 1) return;
  // 点击“下一个”即视为已复核：未标记“不应该被过滤”的记录也写入服务端，之后不再出现在复核列表
  if (!reviewedIds.has(item.evaluationId)) {
    advancing = true;
    render();
    try {
      await bgRequest<unknown>({
        type: "API_MARK_EVALUATION_REVIEWED",
        evaluationId: item.evaluationId,
      });
    } catch (err) {
      advancing = false;
      render();
      actionError.textContent = `保存复核状态失败：${errorMessage(err)}`;
      actionError.classList.remove("hidden");
      return;
    }
    advancing = false;
  }
  index++;
  render();
}

function bindEvents(): void {
  acceptBtn.addEventListener("click", () => {
    void handleAccept();
  });
  openBtn.addEventListener("click", () => handleOpen());
  nextBtn.addEventListener("click", () => {
    void handleNext();
  });
}

bindEvents();
void load();
