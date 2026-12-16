import { Injectable, Logger } from "@nestjs/common";
import { LlmService } from "../ai/llm.service";
import { PROMPT_VERSIONS } from "../common/constants";
import { errorMessage } from "../common/json.util";
import {
  buildResumeParserUserPrompt,
  RESUME_PARSER_SYSTEM_PROMPT,
} from "../prompts/resume-parser.prompt";
import type { StructuredResume } from "./resume.schema";
import { resumeStructuredSchema } from "./resume.schema";
import {
  extractResumeText,
  type ResumeFileKind,
} from "./resume-text.extractor";

export interface ResumeParseResult {
  kind: ResumeFileKind;
  rawText: string;
  structured: StructuredResume;
  model: string;
  promptVersion: string;
}

@Injectable()
export class ResumeParserService {
  private readonly logger = new Logger(ResumeParserService.name);

  constructor(private readonly llm: LlmService) {}

  async parseFile(file: Express.Multer.File): Promise<ResumeParseResult> {
    const { kind, text } = await extractResumeText(file);
    try {
      const result = await this.llm.completeJson({
        operation: "resume-parser",
        context: `${file.originalname}（${kind}，${Math.max(1, Math.round(file.size / 1024))}KB）`,
        system: RESUME_PARSER_SYSTEM_PROMPT,
        user: buildResumeParserUserPrompt(text),
        schema: resumeStructuredSchema,
        maxTokens: 8192,
      });
      return {
        kind,
        rawText: text,
        structured: result.data,
        model: result.model,
        promptVersion: PROMPT_VERSIONS.resumeParser,
      };
    } catch (err) {
      this.logger.error(`简历 LLM 解析失败：${errorMessage(err)}`);
      throw new Error(errorMessage(err));
    }
  }
}
