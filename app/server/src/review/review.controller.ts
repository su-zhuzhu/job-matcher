import { Controller, Get, HttpCode, Param, Post } from "@nestjs/common";
import { ReviewService } from "./review.service";

@Controller("review")
export class ReviewController {
  constructor(private readonly reviewService: ReviewService) {}

  @Get("filtered")
  listFiltered() {
    return this.reviewService.listFiltered();
  }

  @Post(":evaluationId/reviewed")
  @HttpCode(200)
  markReviewed(@Param("evaluationId") evaluationId: string) {
    return this.reviewService.markReviewed(evaluationId);
  }
}
