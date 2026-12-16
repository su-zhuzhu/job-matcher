import { Module } from "@nestjs/common";
import { ResumeController } from "./resume.controller";
import { ResumeParserService } from "./resume-parser.service";
import { ResumeService } from "./resume.service";

@Module({
  controllers: [ResumeController],
  providers: [ResumeService, ResumeParserService],
  exports: [ResumeService],
})
export class ResumeModule {}
