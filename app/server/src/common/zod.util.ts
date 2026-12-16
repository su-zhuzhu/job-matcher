import { BadRequestException } from "@nestjs/common";
import type { z, ZodError, ZodTypeAny } from "zod";

export function formatZodIssues(error: ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.length ? issue.path.join(".") : "(root)";
      return `${path}: ${issue.message}`;
    })
    .join("; ");
}

export function parseWithSchema<TSchema extends ZodTypeAny>(
  schema: TSchema,
  data: unknown,
  label: string,
): z.output<TSchema> {
  const parsed = schema.safeParse(data);
  if (!parsed.success) {
    throw new BadRequestException(`${label}：${formatZodIssues(parsed.error)}`);
  }
  return parsed.data;
}
