import { Injectable, Logger } from "@nestjs/common";
import { LlmService } from "../ai/llm.service";
import {
  DEFAULT_USER_ID,
  PREFERENCE_FEEDBACK_LIMIT,
  PROMPT_VERSIONS,
  RECENT_FEEDBACK_LIMIT,
} from "../common/constants";
import { errorMessage, parseJsonArray, parseJsonSafe } from "../common/json.util";
import { PrismaService } from "../prisma/prisma.service";
import {
  buildPreferenceLearnerUserPrompt,
  PREFERENCE_LEARNER_SYSTEM_PROMPT,
  type PreferenceFeedbackInput,
} from "../prompts/preference-learner.prompt";
import {
  coercePreference,
  jobPreferenceSchema,
  type JobPreference,
} from "./preference.schema";

export interface PreferenceRecord {
  id: string;
  version: number;
  preferences: JobPreference;
}

export interface RecentFeedbackItem {
  jobTitle: string;
  company: string;
  salary: string | null;
  city: string | null;
  district: string | null;
  satisfied: boolean;
  reasons: string[];
  note: string | null;
  preferenceStrength: string | null;
  feedbackAt: string;
}

@Injectable()
export class PreferenceService {
  private readonly logger = new Logger(PreferenceService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly llm: LlmService,
  ) {}

  async getLatestPreference(): Promise<PreferenceRecord | null> {
    const row = await this.prisma.userJobPreference.findFirst({
      where: { userId: DEFAULT_USER_ID },
      orderBy: { version: "desc" },
    });
    if (!row) return null;
    const preferences = parseJsonSafe<JobPreference | null>(
      row.preferencesJson,
      null,
    );
    if (!preferences) return null;
    return { id: row.id, version: row.version, preferences };
  }

  /** 提供给 JobMatcher 的最近反馈（按时间从旧到新） */
  async getRecentFeedback(limit = RECENT_FEEDBACK_LIMIT): Promise<RecentFeedbackItem[]> {
    const rows = await this.prisma.matchFeedback.findMany({
      orderBy: { updatedAt: "desc" },
      take: limit,
      include: {
        evaluation: {
          include: {
            jobPosting: {
              select: {
                title: true,
                company: true,
                salary: true,
                city: true,
                district: true,
              },
            },
          },
        },
      },
    });
    return rows
      .slice()
      .reverse()
      .map((row) => ({
        jobTitle: row.evaluation.jobPosting.title,
        company: row.evaluation.jobPosting.company,
        salary: row.evaluation.jobPosting.salary,
        city: row.evaluation.jobPosting.city,
        district: row.evaluation.jobPosting.district,
        satisfied: row.satisfied,
        reasons: parseJsonArray(row.reasonsJson),
        note: row.note,
        preferenceStrength: row.preferenceStrength,
        feedbackAt: row.updatedAt.toISOString(),
      }));
  }

  /** 提供给 PreferenceLearner 的反馈历史（含职位与评估摘要，从旧到新） */
  async getPreferenceFeedbackHistory(
    limit = PREFERENCE_FEEDBACK_LIMIT,
  ): Promise<PreferenceFeedbackInput[]> {
    const rows = await this.prisma.matchFeedback.findMany({
      orderBy: { updatedAt: "desc" },
      take: limit,
      include: {
        evaluation: {
          include: {
            jobPosting: {
              select: {
                title: true,
                company: true,
                salary: true,
                city: true,
                district: true,
                experience: true,
                education: true,
              },
            },
          },
        },
      },
    });
    return rows
      .slice()
      .reverse()
      .map((row) => ({
        feedbackId: row.id,
        jobTitle: row.evaluation.jobPosting.title,
        company: row.evaluation.jobPosting.company,
        salary: row.evaluation.jobPosting.salary,
        city: row.evaluation.jobPosting.city,
        district: row.evaluation.jobPosting.district,
        experience: row.evaluation.jobPosting.experience,
        education: row.evaluation.jobPosting.education,
        matchLevel: row.evaluation.matchLevel,
        matchScore: row.evaluation.matchScore,
        evaluationSummary: row.evaluation.summary,
        satisfied: row.satisfied,
        reasons: parseJsonArray(row.reasonsJson),
        note: row.note,
        preferenceStrength: row.preferenceStrength,
        feedbackAt: row.updatedAt.toISOString(),
      }));
  }

  /**
   * 同步调用 LLM 根据全部（最近 N 条）历史反馈归纳新偏好并生成新版本。
   * 调用失败时向上抛出，由调用方决定返回错误让用户重试；旧偏好版本保持不变。
   */
  async learnFromFeedback(): Promise<PreferenceRecord> {
    const previous = await this.getLatestPreference();
    const history = await this.getPreferenceFeedbackHistory(
      PREFERENCE_FEEDBACK_LIMIT,
    );
    if (!history.length) {
      throw new Error("没有可用于偏好学习的反馈记录");
    }
    try {
      const result = await this.llm.completeJson({
        operation: "preference-learner",
        context: `更新偏好（基于 ${history.length} 条反馈）`,
        system: PREFERENCE_LEARNER_SYSTEM_PROMPT,
        user: buildPreferenceLearnerUserPrompt(
          previous?.preferences ?? null,
          history,
        ),
        schema: jobPreferenceSchema,
        coerce: coercePreference,
        maxTokens: 8192,
      });
      const nextVersion = (previous?.version ?? 0) + 1;
      const created = await this.prisma.userJobPreference.create({
        data: {
          userId: DEFAULT_USER_ID,
          version: nextVersion,
          preferencesJson: JSON.stringify(result.data),
          summary: result.data.summary || null,
          sourceFeedbackCount: history.length,
          model: result.model,
          promptVersion: PROMPT_VERSIONS.preferenceLearner,
        },
      });
      this.logger.log(
        `偏好学习完成：V${created.version}（基于 ${history.length} 条反馈，模型 ${result.model}）`,
      );
      return {
        id: created.id,
        version: created.version,
        preferences: result.data,
      };
    } catch (err) {
      this.logger.error(`偏好学习失败：${errorMessage(err)}`);
      throw err;
    }
  }
}
