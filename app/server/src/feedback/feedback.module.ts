import { Module } from "@nestjs/common";
import { GreetingModule } from "../greeting/greeting.module";
import { PreferenceModule } from "../preference/preference.module";
import { FeedbackController } from "./feedback.controller";
import { FeedbackService } from "./feedback.service";

@Module({
  imports: [PreferenceModule, GreetingModule],
  controllers: [FeedbackController],
  providers: [FeedbackService],
})
export class FeedbackModule {}
