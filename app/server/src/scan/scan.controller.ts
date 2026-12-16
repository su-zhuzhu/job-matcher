import { Body, Controller, HttpCode, Param, Post } from "@nestjs/common";
import { parseWithSchema } from "../common/zod.util";
import { MatchingService } from "../matching/matching.service";
import { matchRequestSchema } from "../matching/matching.schema";
import { ScanService } from "./scan.service";

@Controller("scan-sessions")
export class ScanController {
  constructor(
    private readonly scanService: ScanService,
    private readonly matchingService: MatchingService,
  ) {}

  @Post()
  create(@Body() body: unknown) {
    const dto = this.scanService.parseCreateRequest(body);
    return this.scanService.createSession(dto.source);
  }

  @Post(":sessionId/match")
  match(@Param("sessionId") sessionId: string, @Body() body: unknown) {
    const { job, thinking } = parseWithSchema(matchRequestSchema, body, "请求参数错误");
    return this.matchingService.evaluate(sessionId, job, thinking);
  }

  @Post(":sessionId/stop")
  @HttpCode(200)
  stop(@Param("sessionId") sessionId: string, @Body() body: unknown) {
    const dto = this.scanService.parseStopRequest(body);
    return this.scanService.stopSession(sessionId, dto.reason);
  }
}
