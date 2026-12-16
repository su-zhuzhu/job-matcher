import { z } from "zod";

export const greetingSchema = z.object({
  greeting: z.string().trim().min(20, "打招呼文本过短").max(1000, "打招呼文本过长"),
});

export type GreetingResult = z.infer<typeof greetingSchema>;

export function coerceGreeting(raw: unknown): unknown {
  if (!raw || typeof raw !== "object") return raw;
  const obj = { ...(raw as Record<string, unknown>) };
  if (typeof obj.greeting === "string") {
    // 去掉模型可能包裹的引号或首尾多余空白
    obj.greeting = obj.greeting
      .trim()
      .replace(/^["“]+|["”]+$/g, "")
      .trim();
  }
  return obj;
}
