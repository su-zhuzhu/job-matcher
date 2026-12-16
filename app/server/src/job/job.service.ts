import { Injectable } from "@nestjs/common";
import { z } from "zod";
import { PrismaService } from "../prisma/prisma.service";
import { parseWithSchema } from "../common/zod.util";

export const checkJobsSchema = z.object({
  source: z.string().trim().min(1).default("boss"),
  sourceJobIds: z.array(z.string().trim().min(1)).max(2000),
});

export type CheckJobsDto = z.infer<typeof checkJobsSchema>;

@Injectable()
export class JobService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 返回已处理（已有匹配评估记录）的职位 ID 列表。
   * 只保存了职位但还没有评估记录（例如上次 LLM 匹配失败）的职位不算已处理。
   */
  async checkProcessed(source: string, sourceJobIds: string[]): Promise<{ processed: string[] }> {
    const uniqueIds = Array.from(
      new Set(sourceJobIds.map((id) => id.trim()).filter(Boolean)),
    );
    const processed: string[] = [];
    const chunkSize = 400;
    for (let i = 0; i < uniqueIds.length; i += chunkSize) {
      const chunk = uniqueIds.slice(i, i + chunkSize);
      const jobs = await this.prisma.jobPosting.findMany({
        where: { source, sourceJobId: { in: chunk } },
        select: {
          sourceJobId: true,
          _count: { select: { evaluations: true } },
        },
      });
      for (const job of jobs) {
        if (job._count.evaluations > 0) processed.push(job.sourceJobId);
      }
    }
    return { processed };
  }

  parseCheckRequest(body: unknown): CheckJobsDto {
    return parseWithSchema(checkJobsSchema, body, "请求参数错误");
  }
}
