import { Module } from "@nestjs/common";
import { PreferenceModule } from "../preference/preference.module";
import { ResumeModule } from "../resume/resume.module";
import { MatchingService } from "./matching.service";

@Module({
  imports: [ResumeModule, PreferenceModule],
  providers: [MatchingService],
  exports: [MatchingService],
})
export class MatchingModule {}
