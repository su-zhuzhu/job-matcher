import { Module } from "@nestjs/common";
import { PreferenceLearningWorker } from "./preference-learning.worker";
import { PreferenceService } from "./preference.service";

@Module({
  providers: [PreferenceService, PreferenceLearningWorker],
  exports: [PreferenceService, PreferenceLearningWorker],
})
export class PreferenceModule {}
