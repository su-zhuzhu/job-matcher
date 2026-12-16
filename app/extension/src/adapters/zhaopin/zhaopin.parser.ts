import type { RawJob } from "../../shared/types";
import { cleanMultiline, cleanText } from "../../shared/utils";
import type { JobCard } from "../adapter.interface";

/** 智联招聘「推荐」页 DOM 选择器（页面改版时只需调整这里） */
export const ZHAOPIN_SELECTORS = {
  tab: ".intention-tabs__item",
  tabText: ".intention-tabs__text",
  activeTabClass: "intention-tabs__item--active",
  searchInput: ".query-sug__input",
  searchButton: ".query-sug__button",
  card: ".job-list-panel .job-card",
  cardTitle: [
    ".job-card__title-main .vue-clamp__text",
    ".job-card__title-main .vue-clamp",
    ".job-card__title-main",
  ],
  cardSalary: ".job-card__salary",
  cardSkillTag: ".job-card__skill-tag",
  cardCompany: ".job-card__company-name",
  cardLocation: ".job-card__location span",
  activeCardClass: "job-card--active",
  detailRoot: ".job-detail-modules",
  detailFallbackRoot: ".job-split-layout__right",
  detailTitle: ".job-detail-summary__title-text",
  detailSalary: ".job-detail-summary__salary",
  detailTag: ".job-detail-summary__tag",
  detailDesc: ".job-description__content",
  detailDescWrap: ".job-description",
  detailCompany: ".job-detail-summary__company-name",
  detailJobLink: 'a[href*="/jobdetail/"]',
} as const;

export interface ParsedZhaopinCard {
  fingerprint: string;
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

/** 53-bit 字符串哈希（cyrb53 变体），用于生成稳定的职位指纹 ID */
export function hashString(input: string): string {
  let h1 = 0xdeadbeef ^ input.length;
  let h2 = 0x41c6ce57 ^ input.length;
  for (let i = 0; i < input.length; i++) {
    const ch = input.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 =
    Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^
    Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 =
    Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^
    Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  const value = 4294967296 * (2097151 & h2) + (h1 >>> 0);
  return value.toString(16).padStart(14, "0");
}

export function getZhaopinCardElements(): HTMLElement[] {
  return Array.from(
    document.querySelectorAll<HTMLElement>(ZHAOPIN_SELECTORS.card),
  );
}

export function resolveZhaopinCardTitle(cardEl: HTMLElement): string {
  for (const selector of ZHAOPIN_SELECTORS.cardTitle) {
    const node = cardEl.querySelector<HTMLElement>(selector);
    if (!node) continue;
    const text = cleanText(node.textContent || node.innerText || "");
    if (text) return text;
  }
  const ariaLabel = cardEl
    .querySelector<HTMLElement>(".job-card__title-main [aria-label]")
    ?.getAttribute("aria-label");
  return cleanText(ariaLabel || "");
}

export function parseZhaopinCard(cardEl: HTMLElement): ParsedZhaopinCard | null {
  const title = resolveZhaopinCardTitle(cardEl);
  const salary = cleanText(
    cardEl.querySelector(ZHAOPIN_SELECTORS.cardSalary)?.textContent || "",
  );
  const company = cleanText(
    cardEl.querySelector(ZHAOPIN_SELECTORS.cardCompany)?.textContent || "",
  );
  const location = cleanText(
    cardEl.querySelector(ZHAOPIN_SELECTORS.cardLocation)?.textContent || "",
  );
  const tags = Array.from(
    cardEl.querySelectorAll<HTMLElement>(ZHAOPIN_SELECTORS.cardSkillTag),
  )
    .map((el) => cleanText(el.textContent || el.innerText || ""))
    .filter(Boolean);
  if (!title && !salary && !company && !location && !tags.length) return null;

  const fingerprintInput = [title, company, salary, location, tags.join("|")].join(
    "\u0001",
  );
  return {
    fingerprint: `zp_${hashString(fingerprintInput)}`,
    title,
    salary,
    company,
    location,
    tags,
  };
}

export function findZhaopinCardElementById(
  sourceJobId: string,
): HTMLElement | null {
  const counts = new Map<string, number>();
  for (const el of getZhaopinCardElements()) {
    const info = parseZhaopinCard(el);
    if (!info) continue;
    const count = (counts.get(info.fingerprint) || 0) + 1;
    counts.set(info.fingerprint, count);
    const id = count === 1 ? info.fingerprint : `${info.fingerprint}-${count}`;
    if (id === sourceJobId) return el;
  }
  return null;
}

export function isZhaopinCardActiveByElement(el: HTMLElement): boolean {
  return el.classList.contains(ZHAOPIN_SELECTORS.activeCardClass);
}

export function extractZhaopinJobNumberFromHref(
  href: string | null | undefined,
): string | null {
  if (!href) return null;
  const match = href.match(/\/jobdetail\/([^/?#]+)\.htm/);
  if (!match) return null;
  return match[1] || null;
}

export function findZhaopinDetailRoot(): HTMLElement | null {
  const root = document.querySelector<HTMLElement>(ZHAOPIN_SELECTORS.detailRoot);
  if (root && (root.innerText || "").trim().length > 0) return root;
  const fallback = document.querySelector<HTMLElement>(
    ZHAOPIN_SELECTORS.detailFallbackRoot,
  );
  if (fallback && (fallback.innerText || "").trim().length > 0) return fallback;
  return null;
}

export function extractZhaopinDetailTitle(root: HTMLElement): string {
  const titleEl = root.querySelector<HTMLElement>(ZHAOPIN_SELECTORS.detailTitle);
  if (titleEl) {
    const text = cleanText(titleEl.textContent || titleEl.innerText || "");
    if (text) return text;
  }
  const fallback = root.querySelector<HTMLElement>(".job-detail-summary__title");
  if (fallback) {
    const clone = fallback.cloneNode(true) as HTMLElement;
    clone
      .querySelectorAll(".job-detail-summary__salary")
      .forEach((el) => el.remove());
    return cleanText(clone.textContent || "");
  }
  return "";
}

export function getZhaopinDetailSignature(): string | null {
  const root = findZhaopinDetailRoot();
  if (!root) return null;
  const title = extractZhaopinDetailTitle(root);
  const text = cleanMultiline(root.innerText || "");
  if (!title && !text) return null;
  return `${title}|${text.length}|${text.slice(0, 160)}|${text.slice(-80)}`;
}

export function normalizeZhaopinTitle(title: string): string {
  return cleanText(title)
    .toLowerCase()
    .replace(/[\s\-—_（）()【】\[\]·,，.。:：/\\|]/g, "");
}

export function zhaopinTitlesMatch(
  detailTitle: string,
  cardTitle: string,
): boolean {
  const a = normalizeZhaopinTitle(detailTitle);
  const b = normalizeZhaopinTitle(cardTitle);
  if (!a) return false;
  if (!b) return true;
  return a === b || a.includes(b) || b.includes(a);
}

const ZHAOPIN_EDU_RE =
  /^(大专|本科|硕士|博士|中专|高中|学历不限|初中|初中及以下|MBA|EMBA|中技|中专\/中技\/高中)/;

function looksLikeEducation(token: string): boolean {
  const t = cleanText(token);
  if (!t || t.length > 10) return false;
  if (ZHAOPIN_EDU_RE.test(t)) return true;
  return ["大专", "本科", "硕士", "博士", "学历不限"].includes(t);
}

function looksLikeExperience(token: string): boolean {
  const t = cleanText(token);
  if (!t || t.length > 12) return false;
  if (looksLikeEducation(t)) return false;
  if (
    /^(经验不限|不限|在校\/应届|在校生|应届生|应届)$/.test(t) ||
    /^\d+\s*[-~—–]\s*\d+\s*年$/.test(t) ||
    /^\d+\s*年(以内|以上|以下)?$/.test(t)
  ) {
    return true;
  }
  return /(在校|应届|无经验)/.test(t) && t.length <= 6;
}

function parseLocationText(areaText: string): { city: string; district: string } {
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
  const match = only.match(/^([一-龥]{2,4}?)(?:市)?([一-龥]{2,4}?(?:区|县|旗))$/);
  if (match) return { city: match[1], district: match[2] };
  return { city: only, district: "" };
}

function isNoiseTag(token: string): boolean {
  return /发布|更新|活跃|在线|回复/.test(token);
}

export function extractZhaopinJobFromDom(card: JobCard): RawJob {
  const cardEl = findZhaopinCardElementById(card.sourceJobId);
  const cardInfo = cardEl ? parseZhaopinCard(cardEl) : null;
  const root = findZhaopinDetailRoot();
  const rawContent = root ? cleanMultiline(root.innerText || "") : "";

  const detailTitle = root ? extractZhaopinDetailTitle(root) : "";
  const detailSalary = root
    ? cleanText(
        root.querySelector(ZHAOPIN_SELECTORS.detailSalary)?.textContent || "",
      )
    : "";

  const summaryTags = root
    ? Array.from(
        root.querySelectorAll<HTMLElement>(ZHAOPIN_SELECTORS.detailTag),
      )
        .map((el) => cleanText(el.innerText || el.textContent || ""))
        .filter(Boolean)
    : [];

  let locationText = "";
  let experience = "";
  let education = "";
  for (const tag of summaryTags) {
    if (looksLikeExperience(tag)) {
      if (!experience) experience = tag;
      continue;
    }
    if (looksLikeEducation(tag)) {
      if (!education) education = tag;
      continue;
    }
    if (isNoiseTag(tag)) continue;
    if (!locationText) locationText = tag;
  }

  if (cardInfo) {
    for (const tag of cardInfo.tags) {
      if (!experience && looksLikeExperience(tag)) experience = tag;
      if (!education && looksLikeEducation(tag)) education = tag;
    }
    if (!locationText) locationText = cardInfo.location;
  }
  const area = parseLocationText(locationText);

  let url = "";
  if (root) {
    const link = root.querySelector<HTMLAnchorElement>(
      ZHAOPIN_SELECTORS.detailJobLink,
    );
    const href = link?.getAttribute("href") || "";
    if (href) {
      try {
        const u = new URL(href, location.origin);
        url = `${u.origin}${u.pathname}`;
      } catch {
        url = href.split("?")[0];
      }
    }
    if (!url) {
      const jobNumber = extractZhaopinJobNumberFromHref(href);
      if (jobNumber) {
        url = `https://www.zhaopin.com/jobdetail/${jobNumber}.htm`;
      }
    }
  }
  if (!url && card.url) url = card.url;
  if (!url && /^[A-Za-z0-9]+J\d+$/.test(card.sourceJobId)) {
    url = `https://www.zhaopin.com/jobdetail/${card.sourceJobId}.htm`;
  }

  let description = "";
  if (root) {
    const descEl = root.querySelector<HTMLElement>(ZHAOPIN_SELECTORS.detailDesc);
    if (descEl) {
      description = cleanMultiline(descEl.innerText || descEl.textContent || "");
    }
    if (!description) {
      const wrap = root.querySelector<HTMLElement>(
        ZHAOPIN_SELECTORS.detailDescWrap,
      );
      if (wrap) description = cleanMultiline(wrap.innerText || "");
    }
  }
  if (!description) description = rawContent;

  const detailCompany = root
    ? cleanText(
        root.querySelector(ZHAOPIN_SELECTORS.detailCompany)?.textContent || "",
      )
    : "";

  const title = detailTitle || cardInfo?.title || card.title || "";
  const company = cardInfo?.company || detailCompany || "";

  return {
    source: "zhaopin",
    sourceJobId: card.sourceJobId,
    url,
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
