import { z } from "zod";

export const rawJobSchema = z
  .object({
    source: z.string().trim().min(1).default("boss"),
    sourceJobId: z.string().trim().min(1, "sourceJobId 不能为空"),
    url: z.string().default(""),
    title: z.string().default(""),
    company: z.string().default(""),
    salary: z.string().nullable().optional(),
    city: z.string().nullable().optional(),
    district: z.string().nullable().optional(),
    experience: z.string().nullable().optional(),
    education: z.string().nullable().optional(),
    description: z.string().default(""),
    requirements: z.string().nullable().optional(),
    rawContent: z.string().nullable().optional(),
  })
  .refine((job) => job.title.trim().length > 0 || job.description.trim().length > 0, {
    message: "职位标题和职位描述不能同时为空",
    path: ["title"],
  });

export type RawJobInput = z.infer<typeof rawJobSchema>;

export const matchRequestSchema = z.object({
  job: rawJobSchema,
  /** 可选：Thinking 模式开关；不传时由服务端/模型默认决定 */
  thinking: z.boolean().optional(),
});

export const matchResultSchema = z.object({
  matchLevel: z.enum(["HIGH", "MEDIUM", "LOW"]),
  matchScore: z.number().min(0).max(100),
  shouldNotify: z.boolean(),
  confidence: z.enum(["high", "medium", "low"]),
  summary: z.string().min(1),
  advantages: z.array(
    z.object({
      requirement: z.string().min(1),
      resumeEvidence: z.string().min(1),
      analysis: z.string().min(1),
    }),
  ),
  concerns: z.array(
    z.object({
      item: z.string().min(1),
      analysis: z.string().min(1),
    }),
  ),
  careerTransition: z.object({
    possible: z.boolean(),
    analysis: z.string().min(1),
  }),
  recommendation: z.string().min(1),
});

export type MatchResult = z.infer<typeof matchResultSchema>;

/** 轻量规范化 LLM 输出（大小写/数字字符串），减少不必要的重试 */
export function coerceMatchResult(raw: unknown): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const obj: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  if (typeof obj.matchLevel === "string") {
    obj.matchLevel = obj.matchLevel.trim().toUpperCase();
  }
  if (typeof obj.confidence === "string") {
    obj.confidence = obj.confidence.trim().toLowerCase();
  }
  if (typeof obj.matchScore === "string" && obj.matchScore.trim() !== "") {
    const n = Number(obj.matchScore);
    if (Number.isFinite(n)) obj.matchScore = n;
  }
  if (typeof obj.shouldNotify === "string") {
    const v = obj.shouldNotify.trim().toLowerCase();
    if (v === "true") obj.shouldNotify = true;
    else if (v === "false") obj.shouldNotify = false;
  }
  if (obj.advice && !obj.recommendation) {
    obj.recommendation = obj.advice;
  }
  return obj;
}
