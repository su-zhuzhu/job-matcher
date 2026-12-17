import { Module } from "@nestjs/common";
import { ConfigModule } from "@nestjs/config";
import path from "node:path";
import { AiModule } from "./ai/ai.module";
import { FeedbackModule } from "./feedback/feedback.module";
import { HealthController } from "./health/health.controller";
import { JobModule } from "./job/job.module";
import { MatchingModule } from "./matching/matching.module";
import { PreferenceModule } from "./preference/preference.module";
import { PrismaModule } from "./prisma/prisma.module";
import { ResumeModule } from "./resume/resume.module";
import { ReviewModule } from "./review/review.module";
import { ScanModule } from "./scan/scan.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      envFilePath: path.resolve(__dirname, "..", ".env"),
    }),
    PrismaModule,
    AiModule,
    ResumeModule,
    JobModule,
    PreferenceModule,
    MatchingModule,
    ScanModule,
    FeedbackModule,
    ReviewModule,
  ],
  controllers: [HealthController],
})
export class AppModule {}
