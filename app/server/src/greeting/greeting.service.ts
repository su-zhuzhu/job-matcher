import {
  BadGatewayException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { LlmService } from "../ai/llm.service";
import { PROMPT_VERSIONS } from "../common/constants";
import { errorMessage, parseJsonSafe } from "../common/json.util";
import type { MatchResult } from "../matching/matching.schema";
import { PrismaService } from "../prisma/prisma.service";
import {
  buildGreetingUserPrompt,
  GREETING_SYSTEM_PROMPT,
} from "../prompts/greeting.prompt";
import type { StructuredResume } from "../resume/resume.schema";
import { coerceGreeting, greetingSchema } from "./greeting.schema";

export interface GreetingResponse {
  greeting: string;
  cached: boolean;
}

@Injectable()
export class GreetingService {
  private readonly logger = new Logger(GreetingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly llm: LlmService,
  ) {}

  async generateForEvaluation(evaluationId: string): Promise<GreetingResponse> {
    const evaluation = await this.prisma.matchEvaluation.findUnique({
      where: { id: evaluationId },
      include: {
        jobPosting: true,
        resumeVersion: true,
      },
    });
    if (!evaluation) {
      throw new NotFoundException("匹配记录不存在");
    }

    // 仅当缓存文本由当前 Prompt 版本生成时才复用；升级 Prompt 后自动用新版本重新生成
    const cachedText = (evaluation.greetingText || "").trim();
    if (
      cachedText &&
      evaluation.greetingPromptVersion === PROMPT_VERSIONS.greetingGenerator
    ) {
      return { greeting: cachedText, cached: true };
    }

    const resume = parseJsonSafe<StructuredResume | null>(
      evaluation.resumeVersion.structuredJson,
      null,
    );
    if (!resume) {
      throw new ConflictException("匹配记录对应的简历数据无法解析，无法生成打招呼文本");
    }

    const job = evaluation.jobPosting;
    const advantages = parseJsonSafe<MatchResult["advantages"]>(
      evaluation.advantagesJson,
      [],
    );
    const context = `${job.title || "未知职位"} @ ${job.company || "未知公司"}`;

    let result;
    try {
      result = await this.llm.completeJson({
        operation: "greeting-generator",
        context,
        system: GREETING_SYSTEM_PROMPT,
        user: buildGreetingUserPrompt({
          resume,
          resumeVersion: evaluation.resumeVersion.version,
          job: {
            title: job.title,
            company: job.company,
            salary: job.salary,
            city: job.city,
            district: job.district,
            experience: job.experience,
            education: job.education,
            description: job.description || "",
            requirements: job.requirements,
          },
          matchReference: {
            matchLevel: evaluation.matchLevel,
            matchScore: evaluation.matchScore,
            summary: evaluation.summary,
            advantages,
          },
        }),
        schema: greetingSchema,
        coerce: coerceGreeting,
        maxTokens: 1024,
        thinking: false,
      });
    } catch (err) {
      this.logger.error(`打招呼文本生成失败：${errorMessage(err)}`);
      throw new BadGatewayException(`打招呼文本生成失败：${errorMessage(err)}`);
    }

    const greeting = result.data.greeting.trim();
    await this.prisma.matchEvaluation.update({
      where: { id: evaluationId },
      data: {
        greetingText: greeting,
        greetingModel: result.model,
        greetingPromptVersion: PROMPT_VERSIONS.greetingGenerator,
        greetingCreatedAt: new Date(),
      },
    });

    this.logger.log(
      `打招呼文本生成完成：${context}（${greeting.length} 字，模型 ${result.model}）`,
    );
    return { greeting, cached: false };
  }
}
