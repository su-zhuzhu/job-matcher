import { Injectable, NotFoundException } from "@nestjs/common";
import { parseJsonSafe } from "../common/json.util";
import { PrismaService } from "../prisma/prisma.service";

/** 被 AI 自动过滤（MEDIUM / LOW）且尚未复核的职位评估记录 */
export interface FilteredEvaluationItem {
  evaluationId: string;
  matchLevel: string;
  matchScore: number;
  summary: string;
  concerns: unknown[];
  createdAt: string;
  job: {
    id: string;
    source: string;
    sourceJobId: string;
    url: string;
    title: string;
    company: string;
    salary: string | null;
    city: string | null;
    district: string | null;
    experience: string | null;
    education: string | null;
    description: string;
    requirements: string | null;
  };
}

export interface FilteredEvaluationListResponse {
  items: FilteredEvaluationItem[];
}

function parseJsonArrayField(raw: string | null | undefined): unknown[] {
  const value = parseJsonSafe<unknown>(raw, []);
  return Array.isArray(value) ? value : [];
}

const MATCH_LEVEL_RANK: Record<string, number> = { MEDIUM: 0, LOW: 1 };

function matchLevelRank(level: string): number {
  return MATCH_LEVEL_RANK[level] ?? 9;
}

@Injectable()
export class ReviewService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 列出全部历史中被 AI 过滤（matchLevel 为 MEDIUM/LOW）且尚未复核的评估记录。
   * 用户在复核页点击“不应该被过滤”后会生成满意反馈，此后该记录不再返回；
   * 排序：评估时间从新到旧，同一时间再按 MEDIUM 优先于 LOW。
   */
  async listFiltered(): Promise<FilteredEvaluationListResponse> {
    const rows = await this.prisma.matchEvaluation.findMany({
      where: {
        matchLevel: { in: ["MEDIUM", "LOW"] },
        feedback: null,
        reviewedAt: null,
      },
      orderBy: [{ createdAt: "desc" }],
      include: {
        jobPosting: {
          select: {
            id: true,
            source: true,
            sourceJobId: true,
            url: true,
            title: true,
            company: true,
            salary: true,
            city: true,
            district: true,
            experience: true,
            education: true,
            description: true,
            requirements: true,
          },
        },
      },
    });

    rows.sort((a, b) => {
      const byTime = b.createdAt.getTime() - a.createdAt.getTime();
      if (byTime !== 0) return byTime;
      return matchLevelRank(a.matchLevel) - matchLevelRank(b.matchLevel);
    });

    return {
      items: rows.map((row) => ({
        evaluationId: row.id,
        matchLevel: row.matchLevel,
        matchScore: row.matchScore,
        summary: row.summary,
        concerns: parseJsonArrayField(row.concernsJson),
        createdAt: row.createdAt.toISOString(),
        job: row.jobPosting,
      })),
    };
  }

  /** 复核页点击“下一个”时把当前评估标记为已复核（幂等），之后不再出现在待复核列表 */
  async markReviewed(evaluationId: string): Promise<{ ok: true; evaluationId: string }> {
    const existing = await this.prisma.matchEvaluation.findUnique({
      where: { id: evaluationId },
      select: { id: true, reviewedAt: true },
    });
    if (!existing) {
      throw new NotFoundException("匹配记录不存在");
    }
    if (!existing.reviewedAt) {
      await this.prisma.matchEvaluation.update({
        where: { id: evaluationId },
        data: { reviewedAt: new Date() },
      });
    }
    return { ok: true, evaluationId };
  }
}
