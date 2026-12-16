import type { RawJob } from "../../shared/types";
import { cleanMultiline, cleanText } from "../../shared/utils";
import type { JobCard } from "../adapter.interface";

/** 猎聘职位页（/zhaopin/）DOM 选择器（页面改版时只需调整这里） */
export const LIEPIN_SELECTORS = {
  tab: ".expect-row .expect-item",
  activeTabClass: "is-active",
  searchInput: 'input[placeholder="搜索职位、公司"]',
  searchScope: ".search-bar-slot",
  listBox: ".job-list-box",
  card: ".job-list-box .job-list-item",
  cardContainer: ".job-card-pc-container",
  cardTitle: ".search-job-card-name-text",
  cardTitleFallback: ".search-job-card-name",
  cardSalary: ".search-job-card-salary",
  cardTag: ".search-job-card-tag",
  cardCompany: ".search-job-card-comp-name",
  cardLocation: ".search-job-card-location",
  activeCardClass: "is-selected",
  detailRoot: "#search-job-detail, .search-job-detail-card",
} as const;

export interface ParsedLiepinCard {
  jobId: string;
  sourceJobId: string;
  title: string;
  salary: string;
  company: string;
  location: string;
  tags: string[];
}

export function isVisibleElement(
  el: Element | null | undefined,
): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement)) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const style = window.getComputedStyle(el);
  return style.visibility !== "hidden" && style.display !== "none";
}

export function getLiepinListBox(): HTMLElement | null {
  return document.querySelector<HTMLElement>(LIEPIN_SELECTORS.listBox);
}

export function getLiepinCardElements(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(LIEPIN_SELECTORS.card));
}

/** 从卡片的 data-tlg-scm（cid=1_<jobId>）或 data-tlg-ext 中提取猎聘职位编号 */
export function extractLiepinJobId(cardEl: HTMLElement): string {
  const container =
    cardEl.querySelector<HTMLElement>(LIEPIN_SELECTORS.cardContainer) || cardEl;
  const scm = container.getAttribute("data-tlg-scm") || "";
  const match = scm.match(/cid=\d+_(\d+)/);
  if (match && match[1]) return match[1];

  const direct =
    container.getAttribute("data-job-id") || cardEl.getAttribute("data-job-id") || "";
  if (direct) return direct;

  const ext = container.getAttribute("data-tlg-ext") || "";
  if (ext) {
    try {
      const parsed = JSON.parse(decodeURIComponent(ext)) as { jobId?: unknown };
      if (parsed && parsed.jobId !== undefined && parsed.jobId !== null) {
        return String(parsed.jobId);
      }
    } catch {
      // 忽略非法 JSON
    }
  }
  return "";
}

export function parseLiepinCard(cardEl: HTMLElement): ParsedLiepinCard | null {
  const jobId = extractLiepinJobId(cardEl);
  if (!jobId) return null;

  const titleNode =
    cardEl.querySelector<HTMLElement>(LIEPIN_SELECTORS.cardTitle) ||
    cardEl.querySelector<HTMLElement>(LIEPIN_SELECTORS.cardTitleFallback);
  const title =
    cleanText(titleNode?.getAttribute("title") || "") ||
    cleanText(titleNode?.textContent || titleNode?.innerText || "");
  const salary = cleanText(
    cardEl.querySelector(LIEPIN_SELECTORS.cardSalary)?.textContent || "",
  );
  const companyNode = cardEl.querySelector<HTMLElement>(LIEPIN_SELECTORS.cardCompany);
  const company =
    cleanText(companyNode?.getAttribute("title") || "") ||
    cleanText(companyNode?.textContent || "");
  const location = cleanText(
    cardEl.querySelector(LIEPIN_SELECTORS.cardLocation)?.textContent || "",
  );
  const tags = Array.from(
    cardEl.querySelectorAll<HTMLElement>(LIEPIN_SELECTORS.cardTag),
  )
    .map((el) => cleanText(el.textContent || el.innerText || ""))
    .filter(Boolean);

  if (!title && !salary && !company && !location) return null;

  return {
    jobId,
    sourceJobId: `lp_${jobId}`,
    title,
    salary,
    company,
    location,
    tags,
  };
}

export function findLiepinCardElementById(
  sourceJobId: string,
): HTMLElement | null {
  const jobId = sourceJobId.replace(/^lp_/, "");
  for (const el of getLiepinCardElements()) {
    if (extractLiepinJobId(el) === jobId) return el;
  }
  return null;
}

export function findLiepinDetailRoot(): HTMLElement | null {
  const root = document.querySelector<HTMLElement>(LIEPIN_SELECTORS.detailRoot);
  if (!root) return null;
  if ((root.innerText || "").trim().length === 0) return null;
  return root;
}

export function getLiepinDetailJobId(root: HTMLElement | null): string {
  return root?.getAttribute("data-job-id") || "";
}

export function getLiepinDetailStatus(root: HTMLElement | null): string {
  return (root?.getAttribute("data-status") || "").toLowerCase();
}

export function extractLiepinDetailTitle(root: HTMLElement): string {
  const h2 = root.querySelector<HTMLElement>("h2[title], h2");
  if (h2) {
    const byAttr = cleanText(h2.getAttribute("title") || "");
    if (byAttr) return byAttr;
    const byText = cleanText(h2.textContent || h2.innerText || "");
    if (byText) return byText;
  }
  return "";
}

export function getLiepinDetailSignature(): string | null {
  const root = document.querySelector<HTMLElement>(LIEPIN_SELECTORS.detailRoot);
  if (!root) return null;
  const title = extractLiepinDetailTitle(root);
  const text = cleanMultiline(root.innerText || "");
  if (!title && !text) return null;
  const jobId = root.getAttribute("data-job-id") || "";
  const status = root.getAttribute("data-status") || "";
  return `${jobId}|${status}|${title}|${text.length}|${text.slice(0, 160)}|${text.slice(-80)}`;
}

export function normalizeLiepinTitle(title: string): string {
  return cleanText(title)
    .toLowerCase()
    .replace(/[\s\-—_（）()【】\[\]·,，.。:：/\\|]/g, "");
}

export function liepinTitlesMatch(detailTitle: string, cardTitle: string): boolean {
  const a = normalizeLiepinTitle(detailTitle);
  const b = normalizeLiepinTitle(cardTitle);
  if (!a) return false;
  if (!b) return true;
  return a === b || a.includes(b) || b.includes(a);
}

const LIEPIN_SALARY_RE =
  /(\d+\s*[-~～—–]\s*\d+\s*[kK万千]|\d+(?:\.\d+)?\s*[kK]|面议|元\/[天月时]|\d+(?:\.\d+)?\s*元)/;

function extractDetailSalary(root: HTMLElement, fallback: string): string {
  for (const span of Array.from(root.querySelectorAll<HTMLElement>("span"))) {
    const text = cleanText(span.textContent || span.innerText || "");
    if (!text || text.length > 30) continue;
    if (/(招聘|更新|发布|在线)/.test(text)) continue;
    if (LIEPIN_SALARY_RE.test(text)) return text;
  }
  return fallback;
}

const LIEPIN_EDU_RE =
  /^(统招)?(大专|本科|硕士|博士|中专|中技|高中|学历不限|初中|初中及以下|MBA|EMBA)/;

function looksLikeEducation(token: string): boolean {
  const t = cleanText(token);
  if (!t || t.length > 10) return false;
  return LIEPIN_EDU_RE.test(t) || /(本科|硕士|博士|大专|学历不限)/.test(t);
}

function looksLikeExperience(token: string): boolean {
  const t = cleanText(token);
  if (!t || t.length > 12) return false;
  if (looksLikeEducation(t)) return false;
  if (/^(经验不限|不限|在校\/应届|在校生|应届生|应届|无经验)$/.test(t)) return true;
  return /^\d+\s*[-~—–]\s*\d+\s*年$/.test(t) || /^\d+\s*年(以内|以上|以下)?$/.test(t);
}

function isMetaNoise(token: string): boolean {
  return /招聘|急聘|广告|学生可投|招\d+人|\d+月\d+日|更新|发布|在线|已认证|收藏|举报|分享|聊一聊/.test(
    token,
  );
}

/** 读取详情头部的元信息标签（城市 / 经验 / 学历 / 招聘人数 / 更新时间） */
function collectDetailMeta(root: HTMLElement): string[] {
  const spans = Array.from(root.querySelectorAll<HTMLElement>("span"));
  for (const span of spans) {
    const text = cleanText(span.textContent || "");
    if (!looksLikeExperience(text)) continue;
    const parent = span.parentElement;
    if (!parent) continue;
    const siblings = Array.from(parent.children)
      .filter((el): el is HTMLElement => el.tagName === "SPAN")
      .map((el) => cleanText(el.textContent || ""));
    if (siblings.length >= 2) return siblings;
  }
  return spans
    .map((el) => cleanText(el.textContent || ""))
    .filter((t) => t && t.length <= 24);
}

function parseLocationText(areaText: string): { city: string; district: string } {
  const text = cleanText(areaText);
  if (!text) return { city: "", district: "" };
  const parts = text
    .split(/[·•・/\-\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (parts.length >= 2) return { city: parts[0], district: parts[1] };
  const only = parts[0] || "";
  const match = only.match(/^([一-龥]{2,4}?)(?:市)?([一-龥]{2,4}?(?:区|县|旗))$/);
  if (match) return { city: match[1], district: match[2] };
  return { city: only, district: "" };
}

function extractDetailDescription(root: HTMLElement): string {
  const h3s = Array.from(root.querySelectorAll<HTMLElement>("h3"));
  const descH3 = h3s.find((h) => cleanText(h.textContent || "").includes("职位描述"));
  if (!descH3) return "";
  const next = descH3.nextElementSibling as HTMLElement | null;
  if (next) {
    const text = cleanMultiline(next.innerText || next.textContent || "");
    if (text) return text;
  }
  const section = descH3.parentElement;
  if (section) {
    const clone = section.cloneNode(true) as HTMLElement;
    clone.querySelectorAll("h3").forEach((h) => h.remove());
    return cleanMultiline(clone.innerText || clone.textContent || "");
  }
  return "";
}

function extractDetailCompanyFallback(root: HTMLElement): string {
  const lines = cleanMultiline(root.innerText || "")
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
  const stop = lines.findIndex((l) => l.startsWith("职位描述"));
  const limit = stop >= 0 ? stop : Math.min(lines.length, 20);
  for (let i = 0; i < limit; i++) {
    const line = lines[i];
    if (line.length > 40 || !/[·•]/.test(line)) continue;
    const parts = line.split(/[·•]/);
    const company = cleanText(parts.slice(1).join("·"));
    if (company && !/(顾问|在线|已认证)$/.test(company)) return company;
  }
  return "";
}

export function extractLiepinJobFromDom(card: JobCard): RawJob {
  const cardEl = findLiepinCardElementById(card.sourceJobId);
  const cardInfo = cardEl ? parseLiepinCard(cardEl) : null;
  const root = findLiepinDetailRoot();
  const rawContent = root ? cleanMultiline(root.innerText || "") : "";

  const detailTitle = root ? extractLiepinDetailTitle(root) : "";
  const detailSalary = root ? extractDetailSalary(root, "") : "";

  let locationText = "";
  let experience = "";
  let education = "";
  if (root) {
    for (const token of collectDetailMeta(root)) {
      if (looksLikeExperience(token)) {
        if (!experience) experience = token;
        continue;
      }
      if (looksLikeEducation(token)) {
        if (!education) education = token;
        continue;
      }
      if (isMetaNoise(token)) continue;
      if (!locationText) locationText = token;
    }
  }
  if (cardInfo) {
    for (const tag of cardInfo.tags) {
      if (!experience && looksLikeExperience(tag)) experience = tag;
      if (!education && looksLikeEducation(tag)) education = tag;
    }
    if (!locationText) locationText = cardInfo.location;
  }
  const area = parseLocationText(locationText);

  let description = root ? extractDetailDescription(root) : "";
  if (!description) description = rawContent;

  const company =
    cardInfo?.company || (root ? extractDetailCompanyFallback(root) : "");
  const title = detailTitle || cardInfo?.title || card.title || "";
  const jobId = cardInfo?.jobId || card.sourceJobId.replace(/^lp_/, "");

  return {
    source: "liepin",
    sourceJobId: card.sourceJobId,
    url: jobId ? `https://www.liepin.com/job/${encodeURIComponent(jobId)}.shtml` : "",
    title,
    company,
    salary: detailSalary || cardInfo?.salary || null,
    city: area.city || null,
    district: area.district || null,
    experience: experience || null,
    education: education || null,
    description: description || rawContent,
    requirements: null,
    rawContent: rawContent || description,
  };
}
