import {
  BadRequestException,
  Controller,
  Get,
  Post,
  UploadedFile,
  UseInterceptors,
} from "@nestjs/common";
import { FileInterceptor } from "@nestjs/platform-express";
import { MAX_RESUME_FILE_BYTES } from "../common/constants";
import { ResumeService } from "./resume.service";

@Controller("resumes")
export class ResumeController {
  constructor(private readonly resumeService: ResumeService) {}

  @Get("current")
  getCurrent() {
    return this.resumeService.getCurrent();
  }

  @Post("parse")
  @UseInterceptors(
    FileInterceptor("file", {
      limits: { fileSize: MAX_RESUME_FILE_BYTES },
    }),
  )
  parse(@UploadedFile() file?: Express.Multer.File) {
    if (!file) {
      throw new BadRequestException(
        "缺少简历文件：请使用 multipart/form-data 上传，字段名为 file",
      );
    }
    return this.resumeService.parseAndSave(file);
  }
}
