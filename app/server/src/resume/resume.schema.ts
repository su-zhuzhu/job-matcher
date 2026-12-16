import { z } from "zod";

/** 结构化简历字段（SQLite 中以 JSON 字符串存储） */
export const resumeStructuredSchema = z.object({
  basicInfo: z.object({
    name: z.string().nullable().default(null),
    city: z.string().nullable().default(null),
    education: z.string().nullable().default(null),
    yearsOfExperience: z.number().min(0).nullable().default(null),
  }),
  workExperience: z
    .array(
      z.object({
        company: z.string().nullable().default(null),
        position: z.string().nullable().default(null),
        duration: z.string().nullable().default(null),
        responsibilities: z.array(z.string()).default([]),
      }),
    )
    .default([]),
  skills: z.array(z.string()).default([]),
  projects: z
    .array(
      z.object({
        name: z.string().nullable().default(null),
        description: z.string().nullable().default(null),
        technologies: z.array(z.string()).default([]),
      }),
    )
    .default([]),
  certificates: z.array(z.string()).default([]),
  patents: z.array(z.string()).default([]),
  achievements: z.array(z.string()).default([]),
});

export type StructuredResume = z.infer<typeof resumeStructuredSchema>;
