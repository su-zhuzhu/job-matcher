import { Injectable, Logger } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import dotenv from "dotenv";
import fs from "node:fs";
import path from "node:path";
import type { z, ZodTypeAny } from "zod";
import {
  errorMessage,
  LlmJsonParseError,
  parseJsonLoose,
} from "../common/json.util";
import { formatZodIssues } from "../common/zod.util";
import {
  calculateCost,
  getDeepSeekPricingForTime,
  priceTierLabel,
  type DeepSeekPriceTier,
} from "./deepseek-pricing";

/**
 * 读取 app/server/.env（不依赖启动时的当前工作目录）。
 * 非空的 .env 配置优先于系统/终端环境变量，避免系统和旧环境变量覆盖 .env 导致修改不生效。
 */
function readServerEnvFile(): Record<string, string> {
  const candidates = [
    path.resolve(__dirname, "../../.env"),
    path.resolve(process.cwd(), ".env"),
  ];
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) {
        return dotenv.parse(fs.readFileSync(file));
      }
    } catch {
      // 忽略，尝试下一个候选路径
    }
  }
  return {};
}

type LlmProtocol = "openai" | "anthropic";

interface LlmMessage {
  role: "user" | "assistant";
  content: string;
}

interface ModelCallResult {
  rawText: string;
  usage: LlmTokenUsage;
  finishReason: string;
}

export interface LlmJsonRequest<TSchema extends ZodTypeAny> {
  /** 日志与错误信息中的操作名，例如 resume-parser / job-matcher */
  operation: string;
  /** 本次操作对象（文件名 / 职位 / 反馈数量等），仅用于日志便于对照 */
  context?: string;
  system: string;
  user: string;
  schema: TSchema;
  /** 校验前对 LLM 返回对象做轻量规范化（例如大小写、数字字符串） */
  coerce?: (raw: unknown) => unknown;
  maxTokens?: number;
  /**
   * Thinking 模式开关：true/false 时在请求体中传 {"thinking":{"type":"enabled"|"disabled"}}；
   * 不传则由模型默认行为决定（DeepSeek 默认开启）。
   */
  thinking?: boolean;
}

export interface LlmTokenUsage {
  /** 全部输入 tokens（含缓存命中与缓存写入） */
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  /** 仅用于费用估算：缓存命中输入 / 缓存未命中输入 */
  cacheHitInputTokens: number;
  cacheMissInputTokens: number;
}

export interface LlmJsonResult<T> {
  data: T;
  rawText: string;
  model: string;
  usage: LlmTokenUsage;
  durationMs: number;
  attempts: number;
  estimatedCost: number | null;
  currency: string;
}

function emptyUsage(): LlmTokenUsage {
  return {
    inputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    cacheHitInputTokens: 0,
    cacheMissInputTokens: 0,
  };
}

function toTokenCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : 0;
}

/**
 * 解析接口 usage 字段。
 * OpenAI 兼容接口：prompt_tokens / completion_tokens / prompt_cache_hit_tokens / prompt_cache_miss_tokens。
 * Anthropic 兼容接口：input_tokens / output_tokens / cache_read_input_tokens / cache_creation_input_tokens。
 */
function parseUsageFromBody(body: unknown, protocol: LlmProtocol): LlmTokenUsage {
  const usage = (body as { usage?: Record<string, unknown> } | null)?.usage;
  if (protocol === "openai") {
    const promptTokens = toTokenCount(usage?.prompt_tokens);
    const output = toTokenCount(usage?.completion_tokens);
    const details = usage?.prompt_tokens_details as { cached_tokens?: unknown } | undefined;
    const cacheHit =
      toTokenCount(usage?.prompt_cache_hit_tokens) || toTokenCount(details?.cached_tokens);
    let cacheMiss = toTokenCount(usage?.prompt_cache_miss_tokens);
    if (cacheMiss === 0 && promptTokens > 0) {
      cacheMiss = Math.max(0, promptTokens - cacheHit);
    }
    const inputTokens = promptTokens > 0 ? promptTokens : cacheHit + cacheMiss;
    return {
      inputTokens,
      outputTokens: output,
      totalTokens: inputTokens + output,
      cacheHitInputTokens: cacheHit,
      cacheMissInputTokens: cacheMiss,
    };
  }

  const rawInput = toTokenCount(usage?.input_tokens);
  const cacheCreation = toTokenCount(usage?.cache_creation_input_tokens);
  const cacheRead = toTokenCount(usage?.cache_read_input_tokens);
  const output = toTokenCount(usage?.output_tokens);
  const cacheMissInputTokens = rawInput + cacheCreation;
  const inputTokens = cacheMissInputTokens + cacheRead;
  return {
    inputTokens,
    outputTokens: output,
    totalTokens: inputTokens + output,
    cacheHitInputTokens: cacheRead,
    cacheMissInputTokens,
  };
}

function addUsage(a: LlmTokenUsage, b: LlmTokenUsage): LlmTokenUsage {
  return {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    totalTokens: a.totalTokens + b.totalTokens,
    cacheHitInputTokens: a.cacheHitInputTokens + b.cacheHitInputTokens,
    cacheMissInputTokens: a.cacheMissInputTokens + b.cacheMissInputTokens,
  };
}

const MAX_TOKENS_CAP = 16384;

class LlmHttpError extends Error {
  readonly status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = "LlmHttpError";
    this.status = status;
  }
}

class LlmConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmConfigError";
  }
}

class LlmValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmValidationError";
  }
}

/** 输出达到 max_tokens 被截断（finish_reason=length / stop_reason=max_tokens） */
class LlmTruncatedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmTruncatedError";
  }
}

/** JSON Output 模式下 content 为空（非 JSON 内容被替换为空格，或输出被截断） */
class LlmEmptyContentError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LlmEmptyContentError";
  }
}

function parsePositiveInt(
  raw: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  const n = Number(raw);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableError(err: unknown): boolean {
  if (err instanceof LlmConfigError) return false;
  if (err instanceof LlmHttpError) {
    return err.status === 408 || err.status === 409 || err.status === 429 || err.status >= 500;
  }
  if (
    err instanceof LlmValidationError ||
    err instanceof LlmJsonParseError ||
    err instanceof LlmTruncatedError ||
    err instanceof LlmEmptyContentError
  ) {
    return true;
  }
  // 网络错误、超时等
  return true;
}

/**
 * 统一 AI Gateway：
 * - 默认使用 OpenAI 兼容 Chat Completions，并设置 response_format={"type":"json_object"}（DeepSeek JSON Output），
 *   确保输出为合法 JSON；同时处理输出截断（finish_reason=length）与空 content 的重试兜底。
 * - 可通过 LLM_PROTOCOL=anthropic 回退到 Anthropic Messages 兼容接口（不支持 response_format）。
 * - 负责超时、重试、JSON 提取、Zod 结构校验、token 统计与费用估算日志。
 */
@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name);
  private readonly protocol: LlmProtocol;
  private readonly baseUrl: string;
  private readonly authHeaders: Record<string, string>;
  private readonly extraHeaders: Record<string, string>;
  private readonly missingAuth: boolean;
  private readonly model: string;
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly cumulative = {
    inputTokens: 0,
    cacheHitInputTokens: 0,
    cacheMissInputTokens: 0,
    outputTokens: 0,
    totalTokens: 0,
    estimatedCost: 0,
  };

  constructor(config: ConfigService) {
    const fileEnv = readServerEnvFile();
    const get = (key: string): string => {
      const fromFile = fileEnv[key];
      if (typeof fromFile === "string" && fromFile.trim() !== "") {
        return fromFile.trim();
      }
      const fromProcess = process.env[key];
      if (typeof fromProcess === "string" && fromProcess.trim() !== "") {
        return fromProcess.trim();
      }
      return "";
    };
    const pickKey = (keys: string[]): { value: string; source: string } => {
      for (const key of keys) {
        const fromFile = fileEnv[key];
        if (typeof fromFile === "string" && fromFile.trim() !== "") {
          return { value: fromFile.trim(), source: `.env 的 ${key}` };
        }
        const fromProcess = process.env[key];
        if (typeof fromProcess === "string" && fromProcess.trim() !== "") {
          return { value: fromProcess.trim(), source: `环境变量 ${key}` };
        }
      }
      return { value: "", source: "" };
    };

    const protoRaw = (get("LLM_PROTOCOL") || "openai").toLowerCase();
    this.protocol = protoRaw === "anthropic" ? "anthropic" : "openai";
    this.authHeaders = {};
    this.extraHeaders = {};
    this.missingAuth = false;
    let credentialSource = "未配置";

    if (this.protocol === "openai") {
      let base = get("LLM_BASE_URL") || get("OPENAI_BASE_URL");
      if (!base) {
        const legacyAnthropicBase = get("ANTHROPIC_BASE_URL");
        if (legacyAnthropicBase) {
          // 兼容旧配置：https://api.deepseek.com/anthropic -> https://api.deepseek.com
          base = legacyAnthropicBase.replace(/\/anthropic\/?$/, "");
        }
      }
      this.baseUrl = (base || "https://api.deepseek.com").replace(/\/+$/, "");
      const key = pickKey([
        "LLM_API_KEY",
        "ANTHROPIC_AUTH_TOKEN",
        "OPENAI_API_KEY",
        "ANTHROPIC_API_KEY",
      ]);
      if (key.value) {
        this.authHeaders["Authorization"] = `Bearer ${key.value}`;
        credentialSource = key.source;
      } else {
        this.missingAuth = true;
      }
      this.model = get("LLM_MODEL") || get("ANTHROPIC_MODEL") || "deepseek-chat";
    } else {
      this.baseUrl = (
        get("ANTHROPIC_BASE_URL") ||
        "https://api.deepseek.com/anthropic"
      ).replace(/\/+$/, "");
      const bearerKey = pickKey(["ANTHROPIC_AUTH_TOKEN", "LLM_API_KEY"]);
      const apiKey = pickKey(["ANTHROPIC_API_KEY"]);
      if (bearerKey.value) {
        this.authHeaders["Authorization"] = `Bearer ${bearerKey.value}`;
        credentialSource = bearerKey.source;
      } else if (apiKey.value) {
        this.authHeaders["x-api-key"] = apiKey.value;
        credentialSource = apiKey.source;
      } else {
        this.missingAuth = true;
      }
      this.extraHeaders["anthropic-version"] = "2023-06-01";
      this.model =
        get("ANTHROPIC_MODEL") || get("LLM_MODEL") || "deepseek-chat";
    }

    this.timeoutMs = parsePositiveInt(
      get("LLM_TIMEOUT_MS") || "120000",
      120000,
      5000,
      600000,
    );
    this.maxRetries = parsePositiveInt(
      get("LLM_MAX_RETRIES") || "2",
      2,
      0,
      5,
    );

    // 仅输出配置来源，不输出密钥内容
    this.logger.log(
      `LLM 配置：协议=${
        this.protocol === "openai"
          ? "OpenAI 兼容 Chat Completions（response_format=json_object，JSON Output）"
          : "Anthropic Messages 兼容（未启用 response_format JSON Output）"
      }，baseUrl=${this.baseUrl}，model=${this.model}，凭证来源=${credentialSource || "未配置"}`,
    );
    this.logger.log(
      "LLM 费用估算：deepseek-flash 官方峰谷价（元/百万 tokens），高峰[缓存命中=0.04 未命中=2 输出=8]，空闲[缓存命中=0.02 未命中=1 输出=4]；高峰时段=北京时间周一至周五（不含中国法定节假日）9:00-12:00、14:00-18:00，其余为空闲时段（含周末及法定节假日全天）",
    );
  }

  getModel(): string {
    return this.model;
  }

  private formatCost(cost: number): string {
    const abs = Math.abs(cost);
    const decimals = abs >= 1 ? 4 : abs >= 0.01 ? 5 : 6;
    return `¥${cost.toFixed(decimals)}`;
  }

  private recordCumulative(usage: LlmTokenUsage, cost: number): void {
    this.cumulative.inputTokens += usage.inputTokens;
    this.cumulative.cacheHitInputTokens += usage.cacheHitInputTokens;
    this.cumulative.cacheMissInputTokens += usage.cacheMissInputTokens;
    this.cumulative.outputTokens += usage.outputTokens;
    this.cumulative.totalTokens += usage.totalTokens;
    this.cumulative.estimatedCost += cost;
  }

  private formatUsageLine(
    req: LlmJsonRequest<ZodTypeAny>,
    usage: LlmTokenUsage,
    cost: number,
    tierCounts: Record<DeepSeekPriceTier, number>,
    durationMs: number,
    attempts: number,
    failure?: string,
  ): string {
    const tiers: string[] = [];
    if (tierCounts.peak > 0) tiers.push(`高峰×${tierCounts.peak}`);
    if (tierCounts.offPeak > 0) tiers.push(`空闲×${tierCounts.offPeak}`);
    const singleTier =
      tierCounts.peak > 0 && tierCounts.offPeak === 0
        ? "peak"
        : tierCounts.offPeak > 0 && tierCounts.peak === 0
          ? "offPeak"
          : null;
    const tierText = singleTier
      ? `${priceTierLabel(singleTier)}时段`
      : `混合时段(${tiers.join("/")})`;
    const thinkingText =
      req.thinking === undefined
        ? "默认"
        : req.thinking
          ? "enabled"
          : "disabled";
    const parts = [
      `[${req.operation}]`,
      req.context ? `对象=${req.context}` : "",
      `模型=${this.model}`,
      `thinking=${thinkingText}`,
      `尝试=${attempts}次`,
      `输入=${usage.inputTokens}（prompt_tokens=${usage.inputTokens}，prompt_cache_hit_tokens=${usage.cacheHitInputTokens}，prompt_cache_miss_tokens=${usage.cacheMissInputTokens}）`,
      `输出=${usage.outputTokens}（completion_tokens=${usage.outputTokens}）`,
      `合计=${usage.totalTokens}`,
      `费用≈${this.formatCost(cost)}（${tierText}）`,
      `耗时=${(durationMs / 1000).toFixed(2)}s`,
      failure ? `结果=失败（${failure.slice(0, 160)}）` : "",
      `累计：输入=${this.cumulative.inputTokens}（缓存命中=${this.cumulative.cacheHitInputTokens}，未命中=${this.cumulative.cacheMissInputTokens}）输出=${this.cumulative.outputTokens} 合计=${this.cumulative.totalTokens} 费用≈${this.formatCost(this.cumulative.estimatedCost)}`,
    ].filter(Boolean);
    return parts.join(" ");
  }

  async completeJson<TSchema extends ZodTypeAny>(
    req: LlmJsonRequest<TSchema>,
  ): Promise<LlmJsonResult<z.output<TSchema>>> {
    const baseMaxTokens = req.maxTokens ?? 4096;
    let currentMaxTokens = baseMaxTokens;
    const attempts = this.maxRetries + 1;
    const startedAt = Date.now();
    let messages: LlmMessage[] = [{ role: "user", content: req.user }];
    let lastError: unknown = null;
    let lastRawText = "";
    let attemptsUsed = 0;
    let aggregatedUsage = emptyUsage();
    let aggregatedCost = 0;
    const tierCounts: Record<DeepSeekPriceTier, number> = { peak: 0, offPeak: 0 };
    let resultData: z.output<TSchema> | null = null;

    for (let attempt = 1; attempt <= attempts; attempt++) {
      attemptsUsed = attempt;
      try {
        // 以请求实际发生时刻判定峰谷价（北京时间 + 法定节假日）
        const requestTime = new Date();
        const { rawText, usage, finishReason } = await this.callModel(
          req.system,
          messages,
          currentMaxTokens,
          req.thinking,
        );
        aggregatedUsage = addUsage(aggregatedUsage, usage);
        const { tier, pricing } = getDeepSeekPricingForTime(requestTime);
        aggregatedCost += calculateCost(
          {
            prompt_tokens: usage.inputTokens,
            completion_tokens: usage.outputTokens,
            prompt_cache_hit_tokens: usage.cacheHitInputTokens,
            prompt_cache_miss_tokens: usage.cacheMissInputTokens,
          },
          pricing,
        );
        tierCounts[tier] += 1;

        if (finishReason === "length" || finishReason === "max_tokens") {
          throw new LlmTruncatedError(
            `LLM 输出达到 max_tokens(${currentMaxTokens}) 被截断（finish_reason=${finishReason}），JSON 可能不完整`,
          );
        }
        lastRawText = rawText;
        if (!rawText) {
          throw new LlmEmptyContentError(
            "LLM 返回内容为空（JSON Output 可能将非 JSON 内容替换为空格，或输出被截断）",
          );
        }
        const parsedJson = parseJsonLoose(rawText);
        const candidate = req.coerce ? req.coerce(parsedJson) : parsedJson;
        const parsed = req.schema.safeParse(candidate);
        if (!parsed.success) {
          throw new LlmValidationError(
            `LLM 返回的 JSON 不符合结构要求：${formatZodIssues(parsed.error)}`,
          );
        }
        resultData = parsed.data;
        break;
      } catch (err) {
        lastError = err;
        const retryable = isRetryableError(err);
        this.logger.warn(
          `[${req.operation}] 第 ${attempt}/${attempts} 次 LLM 调用失败：${errorMessage(err)}`,
        );
        if (!retryable || attempt >= attempts) break;

        if (err instanceof LlmTruncatedError) {
          const nextMaxTokens = Math.min(
            Math.max(baseMaxTokens, currentMaxTokens * 2),
            MAX_TOKENS_CAP,
          );
          if (nextMaxTokens > currentMaxTokens) {
            currentMaxTokens = nextMaxTokens;
            this.logger.warn(
              `[${req.operation}] 输出被截断，下一次重试将 max_tokens 提高到 ${currentMaxTokens}`,
            );
          }
          // 保持原对话重试，避免截断的 JSON 干扰
          messages = [{ role: "user", content: req.user }];
        } else if (err instanceof LlmEmptyContentError) {
          // 文档建议：content 为空时修改 prompt 重试，并强调只输出 JSON
          messages = [
            {
              role: "user",
              content: `${req.user}\n\n上一次输出为空。请只输出一个合法的 JSON 对象（json），不要输出 markdown 代码块标记或任何解释文字。`,
            },
          ];
        } else if (err instanceof LlmValidationError || err instanceof LlmJsonParseError) {
          messages = [
            { role: "user", content: req.user },
            {
              role: "assistant",
              content: (lastRawText || "(空响应)").slice(0, 12000),
            },
            {
              role: "user",
              content: `上一次输出不符合要求（${errorMessage(err)}）。请重新输出：只输出一个合法的 JSON 对象，不要包含 markdown 代码块标记或任何解释文字，并严格符合要求的字段结构。`,
            },
          ];
        }
        await sleep(800 * Math.pow(2, attempt - 1));
      }
    }

    const durationMs = Date.now() - startedAt;

    if (resultData !== null) {
      this.recordCumulative(aggregatedUsage, aggregatedCost);
      this.logger.log(
        this.formatUsageLine(
          req,
          aggregatedUsage,
          aggregatedCost,
          tierCounts,
          durationMs,
          attemptsUsed,
        ),
      );
      return {
        data: resultData,
        rawText: lastRawText,
        model: this.model,
        usage: aggregatedUsage,
        durationMs,
        attempts: attemptsUsed,
        estimatedCost: aggregatedCost,
        currency: "CNY",
      };
    }

    // 失败但已经产生过 token 消耗（例如结构校验失败重试耗尽）：同样记录用量
    if (aggregatedUsage.totalTokens > 0) {
      this.recordCumulative(aggregatedUsage, aggregatedCost);
      this.logger.warn(
        this.formatUsageLine(
          req,
          aggregatedUsage,
          aggregatedCost,
          tierCounts,
          durationMs,
          attemptsUsed,
          errorMessage(lastError),
        ),
      );
    }
    throw new Error(`LLM ${req.operation} 调用失败：${errorMessage(lastError)}`);
  }

  private async callModel(
    system: string,
    messages: LlmMessage[],
    maxTokens: number,
    thinking?: boolean,
  ): Promise<ModelCallResult> {
    if (this.missingAuth) {
      throw new LlmConfigError(
        "服务端未配置 LLM 凭证：请在 app/server/.env 中设置 LLM_API_KEY（或 ANTHROPIC_AUTH_TOKEN）",
      );
    }
    return this.protocol === "openai"
      ? this.callOpenAi(system, messages, maxTokens, thinking)
      : this.callAnthropic(system, messages, maxTokens, thinking);
  }

  private async postJson(
    url: string,
    payload: unknown,
  ): Promise<{ ok: boolean; status: number; statusText: string; text: string }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let res: Response;
    try {
      res = await fetch(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          ...this.extraHeaders,
          ...this.authHeaders,
        },
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
    } catch (err) {
      if ((err as { name?: string })?.name === "AbortError") {
        throw new Error(
          `LLM 请求超时（${Math.round(this.timeoutMs / 1000)} 秒，模型 ${this.model}）`,
        );
      }
      throw new Error(`无法连接 LLM 接口 ${this.baseUrl}：${errorMessage(err)}`);
    } finally {
      clearTimeout(timer);
    }

    let text = "";
    try {
      text = await res.text();
    } catch {
      text = "";
    }
    return { ok: res.ok, status: res.status, statusText: res.statusText, text };
  }

  private throwHttpError(status: number, statusText: string, text: string, body: unknown): never {
    const errBody = body as
      | { error?: { message?: unknown } | string; message?: unknown }
      | null;
    let apiMsg = "";
    if (errBody && typeof errBody.error === "string") {
      apiMsg = errBody.error;
    } else if (
      errBody &&
      errBody.error &&
      typeof errBody.error === "object" &&
      typeof errBody.error.message === "string"
    ) {
      apiMsg = errBody.error.message;
    } else if (errBody && typeof errBody.message === "string") {
      apiMsg = errBody.message;
    }
    apiMsg = apiMsg || text.slice(0, 300) || statusText;
    throw new LlmHttpError(`LLM 接口返回错误（${status}）：${apiMsg}`, status);
  }

  /** OpenAI 兼容 Chat Completions + JSON Output（response_format=json_object） */
  private async callOpenAi(
    system: string,
    messages: LlmMessage[],
    maxTokens: number,
    thinking?: boolean,
  ): Promise<ModelCallResult> {
    const url = `${this.baseUrl}/chat/completions`;
    const res = await this.postJson(url, {
      model: this.model,
      messages: [
        { role: "system", content: system },
        ...messages.map((m) => ({ role: m.role, content: m.content })),
      ],
      // DeepSeek JSON Output：确保模型输出合法 JSON 字符串；prompt 中均已包含 json 字样与示例结构
      response_format: { type: "json_object" },
      // Thinking 模式开关：{"thinking":{"type":"enabled"|"disabled"}}
      ...(thinking !== undefined
        ? { thinking: { type: thinking ? "enabled" : "disabled" } }
        : {}),
      max_tokens: maxTokens,
      stream: false,
    });

    let body: unknown = null;
    if (res.text) {
      try {
        body = JSON.parse(res.text);
      } catch {
        body = null;
      }
    }
    if (!res.ok) {
      this.throwHttpError(res.status, res.statusText, res.text, body);
    }
    if (!body || typeof body !== "object") {
      throw new Error("LLM 接口响应不是合法 JSON");
    }
    const usage = parseUsageFromBody(body, "openai");
    const choices = (body as { choices?: unknown }).choices;
    if (!Array.isArray(choices) || !choices[0] || typeof choices[0] !== "object") {
      throw new Error("LLM 接口响应缺少 choices");
    }
    const first = choices[0] as {
      message?: { content?: unknown; reasoning_content?: unknown };
      finish_reason?: unknown;
    };
    const content =
      first.message && typeof first.message.content === "string"
        ? first.message.content
        : "";
    const finishReason =
      typeof first.finish_reason === "string" ? first.finish_reason : "";
    return { rawText: content.trim(), usage, finishReason };
  }

  /** Anthropic Messages 兼容接口（可选回退；不支持 JSON Output 的 response_format） */
  private async callAnthropic(
    system: string,
    messages: LlmMessage[],
    maxTokens: number,
    thinking?: boolean,
  ): Promise<ModelCallResult> {
    const url = `${this.baseUrl}/v1/messages`;
    const res = await this.postJson(url, {
      model: this.model,
      max_tokens: maxTokens,
      system,
      messages,
      ...(thinking !== undefined
        ? { thinking: { type: thinking ? "enabled" : "disabled" } }
        : {}),
    });

    let body: unknown = null;
    if (res.text) {
      try {
        body = JSON.parse(res.text);
      } catch {
        body = null;
      }
    }
    if (!res.ok) {
      this.throwHttpError(res.status, res.statusText, res.text, body);
    }
    if (!body || typeof body !== "object") {
      throw new Error("LLM 接口响应不是合法 JSON");
    }
    const usage = parseUsageFromBody(body, "anthropic");
    const content = (body as { content?: unknown }).content;
    if (!Array.isArray(content)) {
      throw new Error("LLM 接口响应缺少 content 数组");
    }
    const textParts = content
      .filter(
        (block): block is { type: string; text: string } =>
          !!block &&
          typeof block === "object" &&
          (block as { type?: unknown }).type === "text" &&
          typeof (block as { text?: unknown }).text === "string",
      )
      .map((block) => block.text);
    const rawText = textParts.join("\n").trim();
    const stopReason = (body as { stop_reason?: unknown }).stop_reason;
    const finishReason = typeof stopReason === "string" ? stopReason : "";
    return { rawText, usage, finishReason };
  }
}
