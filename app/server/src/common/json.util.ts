export class LlmJsonParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmJsonParseError";
  }
}

/**
 * 宽松解析 LLM 返回的 JSON：支持直接 JSON、```json 代码块、前后带解释文字的对象。
 */
export function parseJsonLoose(raw: string): unknown {
  let text = (raw || "").trim();
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (!text) throw new LlmJsonParseError("LLM 返回内容为空");

  const tryParse = (input: string): { ok: true; value: unknown } | { ok: false } => {
    try {
      return { ok: true, value: JSON.parse(input) };
    } catch {
      return { ok: false };
    }
  };

  const direct = tryParse(text);
  if (direct.ok) return direct.value;

  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) {
    const parsed = tryParse(fence[1].trim());
    if (parsed.ok) return parsed.value;
  }

  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start >= 0 && end > start) {
    const parsed = tryParse(text.slice(start, end + 1));
    if (parsed.ok) return parsed.value;
  }

  const snippet = text.slice(0, 200).replace(/\s+/g, " ");
  throw new LlmJsonParseError(`LLM 返回内容不是合法 JSON：${snippet}`);
}

export function parseJsonArray(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const value = JSON.parse(raw);
    if (!Array.isArray(value)) return [];
    return value.map((x) => (typeof x === "string" ? x : JSON.stringify(x)));
  } catch {
    return [];
  }
}

export function parseJsonSafe<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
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
