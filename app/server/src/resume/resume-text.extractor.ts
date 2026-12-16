import {
  BadRequestException,
  UnprocessableEntityException,
} from "@nestjs/common";
import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";
import { MAX_RESUME_TEXT_CHARS } from "../common/constants";
import { errorMessage } from "../common/json.util";

export type ResumeFileKind = "pdf" | "docx" | "txt" | "json";

export interface ExtractedResumeText {
  kind: ResumeFileKind;
  text: string;
}

const EXTENSION_KIND: Record<string, ResumeFileKind> = {
  ".pdf": "pdf",
  ".docx": "docx",
  ".txt": "txt",
  ".json": "json",
};

const MIME_KIND: Record<string, ResumeFileKind> = {
  "application/pdf": "pdf",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
  "text/plain": "txt",
  "application/json": "json",
};

export function detectResumeKind(fileName: string, mimeType: string): ResumeFileKind | null {
  const lower = (fileName || "").toLowerCase();
  const dot = lower.lastIndexOf(".");
  if (dot >= 0) {
    const kind = EXTENSION_KIND[lower.slice(dot)];
    if (kind) return kind;
  }
  const mime = (mimeType || "").toLowerCase().split(";")[0].trim();
  return MIME_KIND[mime] || null;
}

function decodeText(buffer: Buffer): string {
  const utf8 = new TextDecoder("utf-8").decode(buffer).replace(/^\uFEFF/, "");
  const badCount = (utf8.match(/\uFFFD/g) || []).length;
  if (badCount > 0) {
    try {
      const gbk = new TextDecoder("gb18030").decode(buffer);
      const gbkBad = (gbk.match(/\uFFFD/g) || []).length;
      if (gbkBad < badCount) return gbk;
    } catch {
      // 忽略，使用 utf-8 结果
    }
  }
  return utf8;
}

function normalizeText(input: string): string {
  let text = (input || "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .replace(/\u00A0/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  if (text.length > MAX_RESUME_TEXT_CHARS) {
    text = `${text.slice(0, MAX_RESUME_TEXT_CHARS)}\n...(简历内容过长，已截断)`;
  }
  return text;
}

function countMeaningfulChars(text: string): number {
  return text.replace(/\s+/g, "").length;
}

/**
 * 从上传的简历文件提取纯文本：PDF / DOCX / TXT / JSON。
 * 不做 OCR；扫描版 PDF 提取不到文本时返回明确错误。
 */
export async function extractResumeText(file: {
  originalname: string;
  mimetype: string;
  buffer: Buffer;
}): Promise<ExtractedResumeText> {
  if (!file || !file.buffer || !file.buffer.length) {
    throw new BadRequestException("简历文件为空");
  }
  const kind = detectResumeKind(file.originalname, file.mimetype);
  if (!kind) {
    throw new BadRequestException("仅支持 PDF、DOCX、TXT、JSON 格式的简历文件");
  }

  let raw = "";
  if (kind === "txt") {
    raw = decodeText(file.buffer);
  } else if (kind === "json") {
    raw = decodeText(file.buffer);
    try {
      JSON.parse(raw);
    } catch {
      throw new BadRequestException("JSON 简历文件格式不正确，无法解析");
    }
  } else if (kind === "docx") {
    try {
      const result = await mammoth.extractRawText({ buffer: file.buffer });
      raw = result.value || "";
    } catch (err) {
      throw new BadRequestException(`DOCX 简历解析失败：${errorMessage(err)}`);
    }
  } else {
    let pdfText = "";
    const parser = new PDFParse({ data: new Uint8Array(file.buffer) });
    try {
      const result = await parser.getText();
      pdfText = result.text || "";
    } catch (err) {
      throw new BadRequestException(`PDF 简历解析失败：${errorMessage(err)}`);
    } finally {
      try {
        await parser.destroy();
      } catch {
        // 忽略资源释放失败
      }
    }
    if (countMeaningfulChars(pdfText) < 10) {
      throw new UnprocessableEntityException(
        "未能从 PDF 中提取到文本，可能是扫描版/图片型简历（当前版本暂不支持 OCR），请上传文本版简历",
      );
    }
    raw = pdfText;
  }

  const text = normalizeText(raw);
  if (countMeaningfulChars(text) < 5) {
    throw new UnprocessableEntityException("简历文件内容为空或无法提取有效文本");
  }
  return { kind, text };
}
