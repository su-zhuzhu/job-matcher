import { MAX_KEYWORDS } from "./constants";

/**
 * 将设置输入框中的文本解析为关键词列表：
 * 支持换行、英文/中文逗号、分号分隔；去除首尾空白与空项，并按不区分大小写去重。
 */
export function parseKeywordInput(raw: string | null | undefined): string[] {
  const text = String(raw || "");
  const parts = text
    .split(/[\r\n,，;；]+/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter(Boolean);
  return dedupeKeywords(parts);
}

/** 去重（不区分大小写，保留首次出现的写法） */
export function dedupeKeywords(list: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const cleaned = String(item || "").replace(/\s+/g, " ").trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out;
}

/** 规范化来自 storage / 消息的关键词配置，最多保留 MAX_KEYWORDS 个 */
export function normalizeKeywords(input: unknown): string[] {
  let source: string[] = [];
  if (Array.isArray(input)) {
    source = input.filter((x): x is string => typeof x === "string");
  } else if (typeof input === "string") {
    source = parseKeywordInput(input);
  }
  return dedupeKeywords(source).slice(0, MAX_KEYWORDS);
}
