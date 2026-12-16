import { z } from "zod";

export const feedbackSchema = z
  .object({
    satisfied: z.boolean(),
    reasons: z.array(z.string().trim().min(1).max(200)).max(50).optional().default([]),
    note: z.string().max(3000).optional(),
    preferenceStrength: z.enum(["hard", "soft"]).optional(),
  })
  .superRefine((value, ctx) => {
    const hasNote = typeof value.note === "string" && value.note.trim().length > 0;
    if (!value.satisfied && value.reasons.length === 0 && !hasNote) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["reasons"],
        message: "不满意时必须填写原因（reasons）或补充说明（note）",
      });
    }
  });

export type FeedbackDto = z.infer<typeof feedbackSchema>;
