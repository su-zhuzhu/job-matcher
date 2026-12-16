import {
  BadGatewayException,
  HttpException,
  Injectable,
  Logger,
} from "@nestjs/common";
import { DEFAULT_USER_ID } from "../common/constants";
import { errorMessage, parseJsonSafe } from "../common/json.util";
import { PrismaService } from "../prisma/prisma.service";
import { ResumeParserService } from "./resume-parser.service";
import type { StructuredResume } from "./resume.schema";

export interface ResumeCurrentResponse {
  exists: boolean;
  status: string;
  resumeVersion?: number;
}

export interface CurrentResumeForMatching {
  resumeId: string;
  versionId: string;
  version: number;
  structured: StructuredResume;
  rawText: string;
}

@Injectable()
export class ResumeService {
  private readonly logger = new Logger(ResumeService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly parser: ResumeParserService,
  ) {}

  async getCurrent(): Promise<ResumeCurrentResponse> {
    const resume = await this.prisma.resume.findFirst({
      where: { userId: DEFAULT_USER_ID },
      orderBy: { updatedAt: "desc" },
    });
    if (!resume || resume.currentVersion <= 0) {
      return { exists: false, status: "NOT_PARSED" };
    }
    if (resume.status !== "READY") {
      return { exists: false, status: resume.status };
    }
    return {
      exists: true,
      status: "READY",
      resumeVersion: resume.currentVersion,
    };
  }

  async parseAndSave(
    file: Express.Multer.File,
  ): Promise<{ exists: true; status: "READY"; resumeVersion: number }> {
    let parsed;
    try {
      parsed = await this.parser.parseFile(file);
    } catch (err) {
      if (err instanceof HttpException) throw err;
      throw new BadGatewayException(`简历解析失败：${errorMessage(err)}`);
    }

    const structuredJson = JSON.stringify(parsed.structured);
    const saved = await this.prisma.$transaction(async (tx) => {
      let resume = await tx.resume.findFirst({
        where: { userId: DEFAULT_USER_ID },
        orderBy: { updatedAt: "desc" },
      });
      if (!resume) {
        resume = await tx.resume.create({
          data: {
            userId: DEFAULT_USER_ID,
            originalFileName: file.originalname,
            mimeType: file.mimetype || "application/octet-stream",
            fileSize: file.size,
            rawText: parsed.rawText,
            status: "READY",
            currentVersion: 0,
          },
        });
      }
      const nextVersion = resume.currentVersion + 1;
      await tx.resumeVersion.create({
        data: {
          resumeId: resume.id,
          version: nextVersion,
          structuredJson,
          parserModel: parsed.model,
          promptVersion: parsed.promptVersion,
        },
      });
      await tx.resume.update({
        where: { id: resume.id },
        data: {
          originalFileName: file.originalname,
          mimeType: file.mimetype || "application/octet-stream",
          fileSize: file.size,
          rawText: parsed.rawText,
          status: "READY",
          currentVersion: nextVersion,
        },
      });
      return { resumeId: resume.id, version: nextVersion };
    });

    this.logger.log(
      `简历解析成功：${file.originalname}（${parsed.kind}）→ V${saved.version}`,
    );
    return {
      exists: true,
      status: "READY",
      resumeVersion: saved.version,
    };
  }

  async getCurrentForMatching(): Promise<CurrentResumeForMatching | null> {
    const resume = await this.prisma.resume.findFirst({
      where: { userId: DEFAULT_USER_ID },
      orderBy: { updatedAt: "desc" },
      include: {
        versions: { orderBy: { version: "desc" }, take: 20 },
      },
    });
    if (!resume || resume.currentVersion <= 0 || resume.status !== "READY") {
      return null;
    }
    const version =
      resume.versions.find((v) => v.version === resume.currentVersion) ||
      resume.versions[0];
    if (!version) return null;
    const structured = parseJsonSafe<StructuredResume | null>(
      version.structuredJson,
      null,
    );
    if (!structured) return null;
    return {
      resumeId: resume.id,
      versionId: version.id,
      version: version.version,
      structured,
      rawText: resume.rawText,
    };
  }
}
