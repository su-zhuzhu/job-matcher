import { z } from "zod";

export const WORK_STYLE_PREFERENCES = [
  "strong_prefer",
  "prefer",
  "neutral",
  "avoid",
  "strong_avoid",
] as const;

const confidenceSchema = z.number().min(0).max(1);

/**
 * AI 偏好学习结果（与简历基础数据、原始反馈分开存储，按版本更新）。
 * 这不是预设答案，由 PreferenceLearner 根据历史反馈归纳得到。
 */
export const jobPreferenceSchema = z.object({
  preferredRoles: z
    .array(
      z.object({
        role: z.string().min(1),
        confidence: confidenceSchema,
        reason: z.string().min(1),
      }),
    )
    .default([]),
  excludedRoles: z
    .array(
      z.object({
        role: z.string().min(1),
        confidence: confidenceSchema,
        reason: z.string().min(1),
      }),
    )
    .default([]),
  workStyle: z
    .array(
      z.object({
        aspect: z.string().min(1),
        preference: z.enum(WORK_STYLE_PREFERENCES),
        confidence: confidenceSchema,
        reason: z.string().min(1),
      }),
    )
    .default([]),
  hardConstraints: z
    .array(
      z.object({
        constraint: z.string().min(1),
        confidence: confidenceSchema,
        reason: z.string().min(1),
      }),
    )
    .default([]),
  softPreferences: z
    .array(
      z.object({
        preference: z.string().min(1),
        confidence: confidenceSchema,
        reason: z.string().min(1),
      }),
    )
    .default([]),
  summary: z.string().default(""),
});

export type JobPreference = z.infer<typeof jobPreferenceSchema>;

/** 对 LLM 输出做轻量规范化，降低因大小写或数字字符串导致的重试 */
export function coercePreference(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const obj = { ...(raw as Record<string, unknown>) };
  const normalizeConfidence = (item: unknown): unknown => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item;
    const copy = { ...(item as Record<string, unknown>) };
    if (typeof copy.confidence === "string" && copy.confidence.trim() !== "") {
      const n = Number(copy.confidence);
      if (Number.isFinite(n)) copy.confidence = n;
    }
    if (typeof copy.confidence === "number") {
      copy.confidence = Math.max(0, Math.min(1, copy.confidence));
    }
    return copy;
  };
  for (const key of [
    "preferredRoles",
    "excludedRoles",
    "hardConstraints",
    "softPreferences",
  ]) {
    if (Array.isArray(obj[key])) {
      obj[key] = (obj[key] as unknown[]).map(normalizeConfidence);
    }
  }
  if (Array.isArray(obj.workStyle)) {
    obj.workStyle = (obj.workStyle as unknown[]).map((item) => {
      const copy = normalizeConfidence(item) as Record<string, unknown>;
      if (copy && typeof copy === "object" && typeof copy.preference === "string") {
        copy.preference = copy.preference.trim().toLowerCase();
      }
      return copy;
    });
  }
  if (obj.summary === null || obj.summary === undefined) obj.summary = "";
  return obj;
}
