import { Body, Controller, Param, Post } from "@nestjs/common";
import { GreetingService } from "../greeting/greeting.service";
import { FeedbackService } from "./feedback.service";

@Controller("match-evaluations")
export class FeedbackController {
  constructor(
    private readonly feedbackService: FeedbackService,
    private readonly greetingService: GreetingService,
  ) {}

  @Post(":evaluationId/feedback")
  submit(@Param("evaluationId") evaluationId: string, @Body() body: unknown) {
    return this.feedbackService.submitFeedback(evaluationId, body);
  }

  @Post(":evaluationId/greeting")
  generateGreeting(@Param("evaluationId") evaluationId: string) {
    return this.greetingService.generateForEvaluation(evaluationId);
  }
}
