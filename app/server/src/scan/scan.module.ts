import { Module } from "@nestjs/common";
import { MatchingModule } from "../matching/matching.module";
import { ScanController } from "./scan.controller";
import { ScanService } from "./scan.service";

@Module({
  imports: [MatchingModule],
  controllers: [ScanController],
  providers: [ScanService],
})
export class ScanModule {}
