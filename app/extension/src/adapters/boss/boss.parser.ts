import type { RawJob } from "../../shared/types";
import { cleanMultiline, cleanText } from "../../shared/utils";
import type { JobCard } from "../adapter.interface";

/** BOSS直聘 推荐页 DOM 选择器（如页面改版，只需调整这里） */
export const BOSS_SELECTORS = {
  tab: ".c-expect-select a.expect-item",
  searchInput: ".job-search-form .search-input-box input, .job-search-form input.input",
  searchButton: ".job-search-form a.search-btn, .job-search-form .search-btn",
  card: ".rec-job-list .job-card-wrap",
  cardLink: "a.job-name, a[href*='/job_detail/']",
  cardJobName: "a.job-name",
  cardSalary: ".job-salary",
  cardInfo: ".job-info",
  cardBody: ".job-card-body",
  cardArea: ".job-area",
  cardCompany: ".company-name, .company-info a, .company-info",
  detailRoot: ".job-detail-container, .job-detail-box",
  detailRootLoose: "[class*='job-detail']",
  detailName: [
    ".job-name",
    ".job-title",
    "h1",
    "[class*='job-name']",
    "[class*='job-title']",
  ],
  detailSalary: [".job-salary", ".salary", "[class*='salary']"],
  detailCompany: [
    ".company-name",
    ".company-info .company-name",
    "[class*='company-name']",
    ".brand-name",
    "[class*='brand-name']",
  ],
  detailSecText: ".job-sec-text",
  detailArea: [".job-area", "[class*='job-area']"],
  detailAddress: [".job-address", "[class*='job-address']"],
  detailTagTokens:
    ".job-label-list li, .job-label-list span, .job-tags span, .job-tags li, .tag-list li, .tag-list span, .condition-item, .job-condition span",
  cardInfoTokens:
    ".job-info span, .job-info li, .job-info em, .tag-list span, .tag-list li, .job-labels span, .job-labels li, .job-label-list li",
} as const;

export interface ParsedCardInfo {
  sourceJobId: string;
  title: string;
  url: string;
  salary: string;
  company: string;
  areaText: string;
  experience: string;
  education: string;
}

export function isVisibleElement(el: Element | null | undefined): el is HTMLElement {
  if (!el || !(el instanceof HTMLElement)) return false;
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return false;
  const style = window.getComputedStyle(el);
  return style.visibility !== "hidden" && style.display !== "none";
}

export function extractJobIdFromHref(href: string | null | undefined): string | null {
  if (!href) return null;
  const match = href.match(/\/job_detail\/([^/?#]+)\.html/);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]);
  } catch {
    return match[1];
  }
}

function toAbsoluteJobUrl(href: string, sourceJobId: string): string {
  if (href) {
    try {
      return new URL(href, location.origin).href;
    } catch {
      // 忽略，走后面的兜底
    }
  }
  return `https://www.zhipin.com/job_detail/${encodeURIComponent(sourceJobId)}.html`;
}

function firstNonEmptyText(
  container: ParentNode,
  selectorList: readonly string[],
): string {
  for (const selector of selectorList) {
    const nodes = Array.from(container.querySelectorAll<HTMLElement>(selector));
    for (const node of nodes) {
      if (!isVisibleElement(node)) continue;
      const text = cleanText(node.innerText || node.textContent || "");
      if (text) return text;
    }
  }
  return "";
}

function collectTokensFrom(
  container: ParentNode,
  selector: string,
): string[] {
  const out: string[] = [];
  for (const node of Array.from(container.querySelectorAll<HTMLElement>(selector))) {
    if (!isVisibleElement(node)) continue;
    const text = cleanText(node.innerText || node.textContent || "");
    if (text) out.push(text);
  }
  return out;
}

function collectInlineTokens(container: ParentNode, selector: string): string[] {
  const info = container.querySelector<HTMLElement>(selector);
  if (!info || !isVisibleElement(info)) return [];
  const text = cleanText(info.innerText || info.textContent || "");
  if (!text) return [];
  return text.split(/\s+/).map((x) => cleanText(x)).filter(Boolean);
}

const EDUCATION_TOKENS = new Set([
  "本科",
  "硕士",
  "博士",
  "大专",
  "中专",
  "高中",
  "学历不限",
  "初中及以下",
  "初中",
  "中技",
  "中专/中技/高中",
]);

function looksLikeExperience(token: string): boolean {
  if (!token || token.length > 14) return false;
  if (EDUCATION_TOKENS.has(token)) return false;
  if (
    /^(在校\/应届|在校生|应届生|应届|经验不限|不限)$/.test(token) ||
    /^\d+\s*[-~—–]\s*\d+\s*年$/.test(token) ||
    /^\d+\s*年(以内|以上|经验)?$/.test(token)
  ) {
    return true;
  }
  return /(在校|应届)/.test(token) && token.length <= 6;
}

function looksLikeEducation(token: string): boolean {
  if (!token || token.length > 10) return false;
  if (EDUCATION_TOKENS.has(token)) return true;
  return /^(本科|硕士|博士|大专|中专|高中)/.test(token);
}

export function pickExperienceEducation(tokens: string[]): {
  experience: string;
  education: string;
} {
  let experience = "";
  let education = "";
  for (const raw of tokens) {
    const token = cleanText(raw);
    if (!token) continue;
    if (!education && looksLikeEducation(token)) {
      education = token;
      continue;
    }
    if (!experience && looksLikeExperience(token)) {
      experience = token;
    }
  }
  return { experience, education };
}

export function parseAreaText(areaText: string): { city: string; district: string } {
  const text = cleanText(areaText);
  if (!text) return { city: "", district: "" };
  const parts = text
    .split(/[·•・\/\-\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  if (parts.length >= 2) {
    return { city: parts[0], district: parts[1] };
  }
  const only = parts[0] || "";
  // 处理 "合肥蜀山区" / "合肥市蜀山区" 这类无分隔符文本
  const m = only.match(/^([一-龥]{2,4}?)(?:市)?([一-龥]{2,4}?(?:区|县|旗))$/);
  if (m) return { city: m[1], district: m[2] };
  return { city: only, district: "" };
}

function parseAddressFallback(address: string): { city: string; district: string } {
  const text = cleanText(address);
  if (!text) return { city: "", district: "" };
  const direct = parseAreaText(text);
  if (direct.district) return direct;
  const m = text.match(/^([一-龥]{2,4}?)(?:市)?([一-龥]{2,4}?(?:区|县|旗))/);
  if (m) return { city: m[1], district: m[2] };
  return { city: "", district: "" };
}

export function getCardElements(): HTMLElement[] {
  return Array.from(document.querySelectorAll<HTMLElement>(BOSS_SELECTORS.card));
}

export function parseCardElement(el: HTMLElement): ParsedCardInfo | null {
  const link =
    el.querySelector<HTMLAnchorElement>(BOSS_SELECTORS.cardJobName) ||
    el.querySelector<HTMLAnchorElement>(BOSS_SELECTORS.cardLink);
  if (!link) return null;
  const href = link.getAttribute("href") || link.href || "";
  const sourceJobId = extractJobIdFromHref(href);
  if (!sourceJobId) return null;

  const title = cleanText(
    link.innerText ||
      link.textContent ||
      el.querySelector(BOSS_SELECTORS.cardJobName)?.textContent ||
      "",
  );
  const salary = cleanText(
    el.querySelector(BOSS_SELECTORS.cardSalary)?.textContent || "",
  );
  const company = cleanText(
    firstNonEmptyText(el, [".company-name", ".company-info a"]) ||
      el.querySelector(".company-info")?.textContent ||
      "",
  );
  const areaText = cleanText(
    el.querySelector(BOSS_SELECTORS.cardArea)?.textContent || "",
  );

  const tokens = [
    ...collectTokensFrom(el, BOSS_SELECTORS.cardInfoTokens),
    ...collectInlineTokens(el, BOSS_SELECTORS.cardInfo),
  ];
  const { experience, education } = pickExperienceEducation(tokens);

  return {
    sourceJobId,
    title,
    url: toAbsoluteJobUrl(href, sourceJobId),
    salary,
    company,
    areaText,
    experience,
    education,
  };
}

export function findCardElementById(sourceJobId: string): HTMLElement | null {
  for (const el of getCardElements()) {
    const link =
      el.querySelector<HTMLAnchorElement>(BOSS_SELECTORS.cardJobName) ||
      el.querySelector<HTMLAnchorElement>(BOSS_SELECTORS.cardLink);
    if (!link) continue;
    const href = link.getAttribute("href") || link.href || "";
    if (extractJobIdFromHref(href) === sourceJobId) return el;
  }
  return null;
}

export function findDetailRoot(): HTMLElement | null {
  const direct = document.querySelector<HTMLElement>(BOSS_SELECTORS.detailRoot);
  if (direct && isVisibleElement(direct)) return direct;

  const candidates = Array.from(
    document.querySelectorAll<HTMLElement>(BOSS_SELECTORS.detailRootLoose),
  ).filter(isVisibleElement);
  if (!candidates.length) return null;

  const withText = candidates.filter(
    (el) => cleanMultiline(el.innerText || "").length > 30,
  );
  const pool = withText.length ? withText : candidates;
  pool.sort(
    (a, b) => (b.innerText || "").length - (a.innerText || "").length,
  );
  return pool[0] || null;
}

export function extractDetailTitle(root: HTMLElement): string {
  return firstNonEmptyText(root, BOSS_SELECTORS.detailName);
}

export function extractDetailDescription(root: HTMLElement): string {
  const secNodes = Array.from(
    root.querySelectorAll<HTMLElement>(BOSS_SELECTORS.detailSecText),
  ).filter(isVisibleElement);
  const sections = secNodes
    .map((el) => cleanMultiline(el.innerText || el.textContent || ""))
    .filter(Boolean);
  if (sections.length) return sections.join("\n\n");

  for (const selector of [".job-detail-section .text", ".job-detail-section"]) {
    const node = root.querySelector<HTMLElement>(selector);
    if (node && isVisibleElement(node)) {
      const text = cleanMultiline(node.innerText || "");
      if (text.length > 20) return text;
    }
  }
  return cleanMultiline(root.innerText || "");
}

export function getDetailSignature(): string | null {
  const root = findDetailRoot();
  if (!root) return null;
  const title = extractDetailTitle(root);
  const text = cleanMultiline(root.innerText || "");
  if (!title && !text) return null;
  return `${title}|${text.length}|${text.slice(0, 160)}|${text.slice(-80)}`;
}

export function normalizeTitle(title: string): string {
  return cleanText(title)
    .toLowerCase()
    .replace(/[\s\-—_（）()【】\[\]·,，.。:：/\\|]/g, "");
}

export function titlesMatch(detailTitle: string, cardTitle: string): boolean {
  const a = normalizeTitle(detailTitle);
  const b = normalizeTitle(cardTitle);
  if (!a) return false;
  if (!b) return true;
  return a === b || a.includes(b) || b.includes(a);
}

export function extractJobFromDom(card: JobCard): RawJob {
  const cardEl = findCardElementById(card.sourceJobId);
  const cardInfo = cardEl ? parseCardElement(cardEl) : null;
  const root = findDetailRoot();

  const rawContent = root ? cleanMultiline(root.innerText || "") : "";
  const detailTitle = root ? extractDetailTitle(root) : "";
  const detailSalary = root
    ? firstNonEmptyText(root, BOSS_SELECTORS.detailSalary)
    : "";
  const detailCompany = root
    ? firstNonEmptyText(root, BOSS_SELECTORS.detailCompany)
    : "";
  const detailArea = root
    ? firstNonEmptyText(root, BOSS_SELECTORS.detailArea)
    : "";
  const detailAddress = root
    ? firstNonEmptyText(root, BOSS_SELECTORS.detailAddress)
    : "";

  const detailTokens = root
    ? collectTokensFrom(root, BOSS_SELECTORS.detailTagTokens)
    : [];
  const cardTokens = cardEl
    ? [
        ...collectTokensFrom(cardEl, BOSS_SELECTORS.cardInfoTokens),
        ...collectInlineTokens(cardEl, BOSS_SELECTORS.cardInfo),
      ]
    : [];
  const { experience, education } = pickExperienceEducation([
    ...detailTokens,
    ...cardTokens,
  ]);

  let area = parseAreaText(cardInfo?.areaText || detailArea || "");
  if (!area.city && !area.district && detailAddress) {
    area = parseAddressFallback(detailAddress);
  }

  const title = detailTitle || cardInfo?.title || card.title || "";
  const description =
    (root ? extractDetailDescription(root) : "") ||
    rawContent ||
    cardInfo?.title ||
    "";

  return {
    source: "boss",
    sourceJobId: card.sourceJobId,
    url: card.url || cardInfo?.url || toAbsoluteJobUrl("", card.sourceJobId),
    title,
    company: detailCompany || cardInfo?.company || "",
    salary: detailSalary || cardInfo?.salary || null,
    city: area.city || null,
    district: area.district || null,
    experience: experience || cardInfo?.experience || null,
    education: education || cardInfo?.education || null,
    description,
    requirements: null,
    rawContent: rawContent || description,
  };
}
