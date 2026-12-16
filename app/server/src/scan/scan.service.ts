import { Injectable, NotFoundException } from "@nestjs/common";
import { z } from "zod";
import { DEFAULT_USER_ID } from "../common/constants";
import { parseWithSchema } from "../common/zod.util";
import { PrismaService } from "../prisma/prisma.service";

export const createSessionSchema = z.object({
  source: z.string().trim().min(1).max(50).default("boss"),
});

export const stopSessionSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

const FINAL_STATUSES = ["COMPLETED", "STOPPED", "ERROR"] as const;

function mapStopReasonToStatus(reason?: string): string {
  if (!reason) return "STOPPED";
  const r = reason.trim().toLowerCase();
  if (r === "completed") return "COMPLETED";
  if (r === "user_stopped" || r === "start_failed" || r === "stopped") {
    return "STOPPED";
  }
  if (r.startsWith("error")) return "ERROR";
  return "STOPPED";
}

@Injectable()
export class ScanService {
  constructor(private readonly prisma: PrismaService) {}

  parseCreateRequest(body: unknown): z.output<typeof createSessionSchema> {
    return parseWithSchema(createSessionSchema, body ?? {}, "请求参数错误");
  }

  parseStopRequest(body: unknown): z.output<typeof stopSessionSchema> {
    return parseWithSchema(stopSessionSchema, body ?? {}, "请求参数错误");
  }

  async createSession(source: string): Promise<{ sessionId: string; status: string }> {
    const session = await this.prisma.scanSession.create({
      data: {
        userId: DEFAULT_USER_ID,
        source,
        status: "SCANNING",
      },
      select: { id: true, status: true },
    });
    return { sessionId: session.id, status: session.status };
  }

  async stopSession(
    sessionId: string,
    reason?: string,
  ): Promise<{ ok: true; status: string }> {
    const session = await this.prisma.scanSession.findUnique({
      where: { id: sessionId },
      select: { id: true, status: true },
    });
    if (!session) {
      throw new NotFoundException("扫描会话不存在");
    }
    if ((FINAL_STATUSES as readonly string[]).includes(session.status)) {
      return { ok: true, status: session.status };
    }
    const status = mapStopReasonToStatus(reason);
    const updated = await this.prisma.scanSession.update({
      where: { id: sessionId },
      data: {
        status,
        stopReason: reason ?? null,
        finishedAt: new Date(),
      },
      select: { status: true },
    });
    return { ok: true, status: updated.status };
  }
}
