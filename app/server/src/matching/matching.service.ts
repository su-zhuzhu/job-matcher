import {
  BadGatewayException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from "@nestjs/common";
import { LlmService } from "../ai/llm.service";
import { PROMPT_VERSIONS } from "../common/constants";
import { errorMessage } from "../common/json.util";
import { PrismaService } from "../prisma/prisma.service";
import { PreferenceService } from "../preference/preference.service";
import { ResumeService } from "../resume/resume.service";
import {
  buildJobMatcherUserPrompt,
  JOB_MATCHER_SYSTEM_PROMPT,
} from "../prompts/job-matcher.prompt";
import {
  coerceMatchResult,
  matchResultSchema,
  type MatchResult,
  type RawJobInput,
} from "./matching.schema";

export interface MatchResponse {
  evaluationId?: string;
  skipped?: boolean;
  matchLevel?: string;
  matchScore?: number;
  shouldNotify?: boolean;
  confidence?: string;
  summary?: string;
  advantages?: MatchResult["advantages"];
  concerns?: MatchResult["concerns"];
  careerTransition?: MatchResult["careerTransition"];
  recommendation?: string;
  /** 本次匹配实际消耗的 token（含重试），用于扩展端累计展示 */
  usage?: {
    inputTokens: number;
    outputTokens: number;
    totalTokens: number;
    cacheHitInputTokens: number;
    cacheMissInputTokens: number;
  };
  /** 本次匹配预估费用（人民币元，按峰谷价与缓存命中/未命中计算） */
  estimatedCost?: number;
}

@Injectable()
export class MatchingService {
  private readonly logger = new Logger(MatchingService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly llm: LlmService,
    private readonly resumeService: ResumeService,
    private readonly preferenceService: PreferenceService,
  ) {}

  async evaluate(
    sessionId: string,
    job: RawJobInput,
    thinking?: boolean,
  ): Promise<MatchResponse> {
    const session = await this.prisma.scanSession.findUnique({
      where: { id: sessionId },
    });
    if (!session) {
      throw new NotFoundException("扫描会话不存在");
    }

    const source = job.source;
    const sourceJobId = job.sourceJobId;

    // 去重在调用 LLM 之前完成，节省 Token；已有评估记录的职位直接跳过
    const existing = await this.prisma.jobPosting.findUnique({
      where: { source_sourceJobId: { source, sourceJobId } },
      select: { id: true, _count: { select: { evaluations: true } } },
    });
    if (existing && existing._count.evaluations > 0) {
      return { skipped: true };
    }

    const currentResume = await this.resumeService.getCurrentForMatching();
    if (!currentResume) {
      throw new ConflictException("尚未解析出可用的简历数据，请先同步简历");
    }

    const latestPreference = await this.preferenceService.getLatestPreference();
    const recentFeedback = await this.preferenceService.getRecentFeedback();

    const normalizedJob = {
      source,
      sourceJobId,
      url: job.url || "",
      title: job.title.trim(),
      company: job.company.trim(),
      salary: job.salary ?? null,
      city: job.city ?? null,
      district: job.district ?? null,
      experience: job.experience ?? null,
      education: job.education ?? null,
      description: job.description || "",
      requirements: job.requirements ?? null,
      rawContent: job.rawContent ?? null,
    };

    let llmResult;
    try {
      llmResult = await this.llm.completeJson({
        operation: "job-matcher",
        context: `${normalizedJob.title || sourceJobId} @ ${normalizedJob.company || "未知公司"}`,
        system: JOB_MATCHER_SYSTEM_PROMPT,
        user: buildJobMatcherUserPrompt({
          resume: currentResume.structured,
          resumeVersion: currentResume.version,
          preferences: latestPreference?.preferences ?? null,
          recentFeedback,
          job: normalizedJob,
        }),
        schema: matchResultSchema,
        coerce: coerceMatchResult,
        // 匹配结果精简为约 300-500 tokens：非思考模式限制 1024；思考模式需为 reasoning 预留空间
        maxTokens: thinking === false ? 1024 : 4096,
        thinking,
      });
    } catch (err) {
      this.logger.error(`职位匹配 LLM 调用失败：${errorMessage(err)}`);
      throw new BadGatewayException(`职位匹配失败：${errorMessage(err)}`);
    }

    const result = llmResult.data;

    const saved = await this.prisma.$transaction(async (tx) => {
      const jobRow = await tx.jobPosting.upsert({
        where: { source_sourceJobId: { source, sourceJobId } },
        update: {
          url: normalizedJob.url,
          title: normalizedJob.title,
          company: normalizedJob.company,
          salary: normalizedJob.salary,
          city: normalizedJob.city,
          district: normalizedJob.district,
          experience: normalizedJob.experience,
          education: normalizedJob.education,
          description: normalizedJob.description,
          requirements: normalizedJob.requirements,
          rawContent: normalizedJob.rawContent,
        },
        create: {
          source,
          sourceJobId,
          url: normalizedJob.url,
          title: normalizedJob.title,
          company: normalizedJob.company,
          salary: normalizedJob.salary,
          city: normalizedJob.city,
          district: normalizedJob.district,
          experience: normalizedJob.experience,
          education: normalizedJob.education,
          description: normalizedJob.description,
          requirements: normalizedJob.requirements,
          rawContent: normalizedJob.rawContent,
        },
      });

      const evaluation = await tx.matchEvaluation.create({
        data: {
          sessionId: session.id,
          jobPostingId: jobRow.id,
          resumeVersionId: currentResume.versionId,
          preferenceVersionId: latestPreference?.id ?? null,
          matchLevel: result.matchLevel,
          matchScore: result.matchScore,
          shouldNotify: result.shouldNotify,
          confidence: result.confidence,
          summary: result.summary,
          advantagesJson: JSON.stringify(result.advantages),
          concernsJson: JSON.stringify(result.concerns),
          careerTransitionJson: JSON.stringify(result.careerTransition),
          recommendation: result.recommendation,
          model: llmResult.model,
          promptVersion: PROMPT_VERSIONS.jobMatcher,
          rawResponse: llmResult.rawText,
        },
      });

      await tx.scanItem.upsert({
        where: {
          sessionId_jobPostingId: {
            sessionId: session.id,
            jobPostingId: jobRow.id,
          },
        },
        update: {
          status: result.shouldNotify ? "NOTIFIED" : "EVALUATED",
          evaluationId: evaluation.id,
        },
        create: {
          sessionId: session.id,
          jobPostingId: jobRow.id,
          status: result.shouldNotify ? "NOTIFIED" : "EVALUATED",
          evaluationId: evaluation.id,
        },
      });

      // 高匹配时由服务端记录会话为等待反馈；最终状态仍由 stop 接口收尾
      if (
        result.shouldNotify &&
        !["STOPPED", "COMPLETED", "ERROR"].includes(session.status)
      ) {
        await tx.scanSession.update({
          where: { id: session.id },
          data: { status: "PAUSED_FOR_FEEDBACK" },
        });
      }

      return evaluation;
    });

    this.logger.log(
      `职位匹配完成：${normalizedJob.title} @ ${normalizedJob.company} → ${result.matchLevel} ${result.matchScore} shouldNotify=${result.shouldNotify}（偏好版本 ${latestPreference?.version ?? 0}）`,
    );

    return {
      evaluationId: saved.id,
      matchLevel: result.matchLevel,
      matchScore: result.matchScore,
      shouldNotify: result.shouldNotify,
      confidence: result.confidence,
      summary: result.summary,
      advantages: result.advantages,
      concerns: result.concerns,
      careerTransition: result.careerTransition,
      recommendation: result.recommendation,
      usage: llmResult.usage,
      estimatedCost: llmResult.estimatedCost ?? undefined,
    };
  }
}
