import { Body, Controller, HttpCode, Post } from "@nestjs/common";
import { JobService } from "./job.service";

@Controller("jobs")
export class JobController {
  constructor(private readonly jobService: JobService) {}

  @Post("check")
  @HttpCode(200)
  async check(@Body() body: unknown) {
    const dto = this.jobService.parseCheckRequest(body);
    return this.jobService.checkProcessed(dto.source, dto.sourceJobIds);
  }
}
