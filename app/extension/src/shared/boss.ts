import { BOSS_RECOMMEND_PATH } from "./constants";

/**
 * 仅 BOSS直聘「推荐」页（/web/geek/jobs）视为支持。
 * 允许查询参数（如 ?city=...）与末尾斜杠。
 */
export function isSupportedBossJobsUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    if (host !== "www.zhipin.com" && host !== "zhipin.com") return false;
    const path = u.pathname.replace(/\/+$/, "");
    return path === BOSS_RECOMMEND_PATH;
  } catch {
    return false;
  }
}

/** 智联招聘推荐页：https://www.zhaopin.com/jobs/?pageMode=recommend... */
export function isSupportedZhaopinJobsUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    if (host !== "www.zhaopin.com" && host !== "zhaopin.com") return false;
    const path = u.pathname.replace(/\/+$/, "");
    if (path !== "/jobs") return false;
    const mode = (u.searchParams.get("pageMode") || "recommend").toLowerCase();
    // 推荐页（缺省即推荐页）以及关键词搜索结果页（pageMode=search）
    return mode === "recommend" || mode === "search";
  } catch {
    return false;
  }
}

/** 猎聘职位页（推荐/搜索共用同一路径 /zhaopin/，搜索时带 key=关键词） */
export function isSupportedLiepinJobsUrl(url: string | undefined | null): boolean {
  if (!url) return false;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:") return false;
    const host = u.hostname.toLowerCase();
    if (host !== "www.liepin.com" && host !== "liepin.com") return false;
    const path = u.pathname.replace(/\/+$/, "");
    return path === "/zhaopin";
  } catch {
    return false;
  }
}

export type SupportedSiteId = "boss" | "zhaopin" | "liepin";

export interface SupportedSiteInfo {
  id: SupportedSiteId;
  name: string;
  description: string;
  exampleUrl: string;
}

export function detectSupportedSite(
  url: string | undefined | null,
): SupportedSiteInfo | null {
  if (isSupportedBossJobsUrl(url)) {
    return {
      id: "boss",
      name: "BOSS直聘",
      description: "推荐页 / 搜索结果页 · 按求职意向与自定义关键词筛选",
      exampleUrl: "https://www.zhipin.com/web/geek/jobs",
    };
  }
  if (isSupportedZhaopinJobsUrl(url)) {
    return {
      id: "zhaopin",
      name: "智联招聘",
      description: "推荐页 / 搜索结果页 · 按求职意向与自定义关键词筛选",
      exampleUrl: "https://www.zhaopin.com/jobs/?pageMode=recommend",
    };
  }
  if (isSupportedLiepinJobsUrl(url)) {
    return {
      id: "liepin",
      name: "猎聘",
      description: "职位页 / 搜索结果页 · 按求职期望与自定义关键词筛选",
      exampleUrl: "https://www.liepin.com/zhaopin/",
    };
  }
  return null;
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === "string") return err;
  try {
    return JSON.stringify(err);
  } catch {
    return String(err);
  }
}

export function escapeHtml(input: unknown): string {
  const s = input === null || input === undefined ? "" : String(input);
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
