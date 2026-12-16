import "reflect-metadata";
import { Logger } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import type { NestExpressApplication } from "@nestjs/platform-express";
import { json, urlencoded } from "express";
import { AppModule } from "./app.module";

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    bodyParser: false,
  });
  app.setGlobalPrefix("api");
  app.enableCors({ origin: true });
  app.use(json({ limit: "5mb" }));
  app.use(urlencoded({ extended: true, limit: "5mb" }));
  app.enableShutdownHooks();

  const port = Number(process.env.PORT || 3000);
  const host = process.env.HOST || "127.0.0.1";
  await app.listen(port, host);
  Logger.log(
    `Job Matcher Server 已启动：http://${host}:${port}（API 前缀 /api）`,
    "Bootstrap",
  );
}

void bootstrap();
