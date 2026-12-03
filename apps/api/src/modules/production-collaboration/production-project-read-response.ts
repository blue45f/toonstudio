import { Logger } from "@nestjs/common";
import { promisify } from "node:util";
import { gzip } from "node:zlib";

import type { Request, Response } from "express";

const gzipAsync = promisify(gzip);
const MINIMUM_JSON_BYTES = 1_024;
const logger = new Logger("ProductionProjectReadResponse");

/** 인증과 데이터 조회가 끝난 제작 프로젝트 GET의 응답을 한 번만 전송한다. */
export async function sendProductionProjectReadResponse(request: Request, response: Response, body: object): Promise<void> {
  if (response.headersSent || response.destroyed) return;
  if (request.method !== "GET" || response.statusCode !== 200 || response.getHeader("Content-Encoding") !== undefined) {
    response.json(body);
    return;
  }

  const bytes = Buffer.from(JSON.stringify(body), "utf8");
  if (bytes.length < MINIMUM_JSON_BYTES) {
    response.json(body);
    return;
  }
  response.vary("Accept-Encoding");
  if (request.headers["accept-encoding"] === undefined || request.acceptsEncodings("gzip", "identity") !== "gzip") {
    response.json(body);
    return;
  }

  let compressed: Buffer;
  try {
    compressed = await gzipAsync(bytes);
  } catch {
    logger.warn("제작 프로젝트 응답 압축에 실패해 원래 JSON 응답을 유지합니다.");
    if (!response.headersSent && !response.destroyed) response.json(body);
    return;
  }
  if (response.headersSent || response.destroyed) return;

  // 런타임의 Nest 어댑터가 다른 모듈에서 만든 StreamableFile을 JSON으로 직렬화할 수 있다.
  // 이미 인코딩한 바이트와 헤더를 Express에서 함께 보내 브라우저 디코딩을 보장한다.
  response.setHeader("Content-Type", "application/json; charset=utf-8");
  response.setHeader("Content-Encoding", "gzip");
  response.setHeader("Content-Length", String(compressed.length));
  response.end(compressed);
}
