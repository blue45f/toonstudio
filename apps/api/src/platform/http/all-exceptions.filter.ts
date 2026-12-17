import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve, sep } from "node:path";

import { ArgumentsHost, Catch, HttpException, HttpStatus, Logger } from "@nestjs/common";

import { isDatabaseAvailabilityError } from "./database-availability";
import { safeHttpRequestPathname } from "./http-request-path";
import {
  capabilityUnavailableException,
  DATABASE_UNAVAILABLE_CODE,
} from "./service-availability";

import type { ExceptionFilter } from "@nestjs/common";
import type { Request, Response } from "express";

const SAFE_MACHINE_TOKEN = /^[A-Za-z][A-Za-z0-9._-]{1,95}$/u;
const SAFE_CAPABILITY = /^[a-z][a-z0-9]*(?:[._-][a-z0-9]+)*$/u;
const SAFE_STATUS = new Set(["degraded", "unavailable", "not_ready"]);

type RequestWithId = Request & { readonly id?: string | number };

function safeToken(value: unknown, pattern = SAFE_MACHINE_TOKEN): string | undefined {
  if (typeof value !== "string") return undefined;
  const normalized = value.trim();
  return pattern.test(normalized) ? normalized : undefined;
}

function safeRetryAfterSeconds(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value)) return undefined;
  const normalized = Math.trunc(value);
  return normalized >= 1 && normalized <= 3_600 ? normalized : undefined;
}

function safe5xxMetadata(exception: unknown): Record<string, unknown> {
  if (!(exception instanceof HttpException)) return {};
  const raw = exception.getResponse();
  if (!raw || typeof raw !== "object") return {};
  const source = raw as Record<string, unknown>;
  const code = safeToken(source.code);
  const capability = safeToken(source.capability, SAFE_CAPABILITY);
  const incidentId = safeToken(source.incidentId);
  const legacyError = safeToken(source.error, /^[a-z][a-z0-9_-]{1,80}$/u);
  const status = safeToken(source.status);
  const retryAfterSeconds = safeRetryAfterSeconds(source.retryAfterSeconds);
  return {
    ...(code ? { code } : {}),
    ...(capability ? { capability } : {}),
    ...(incidentId ? { incidentId } : {}),
    ...(legacyError ? { error: legacyError } : {}),
    ...(status && SAFE_STATUS.has(status) ? { status } : {}),
    ...(typeof source.retryable === "boolean" ? { retryable: source.retryable } : {}),
    ...(retryAfterSeconds ? { retryAfterSeconds } : {}),
  };
}

// 모듈 위치에서 정규화하므로 소스 실행과 컴파일된 API 모두 같은 범위를 갖는다.
const STACK_SOURCE_ROOT = resolve(__dirname, "../..");
const STACK_ERROR_NAMES = new Set(["Error", "TypeError", "RangeError", "SyntaxError", "ReferenceError", "AggregateError"]);
const STACK_LOCAL_SOURCE = /^(?:[a-zA-Z0-9_-]+\/){1,8}[a-zA-Z0-9_.-]+\.(?:[cm]?js|tsx?)$/u;

function localFrameLocation(line: string): string | undefined {
  if (line.length > 512 || !/^ {4}at /u.test(line)) return undefined;
  const candidate = line.endsWith(")") ? line.slice(line.lastIndexOf("(") + 1, -1) : line.slice(7);
  const position = /^(.+):(\d{1,7}):(\d{1,5})$/u.exec(candidate);
  if (!position) return undefined;
  const [,, row, column] = position;
  const path = position[1]!;
  if (!path.startsWith(STACK_SOURCE_ROOT + sep)) return undefined;
  const source = path.slice(STACK_SOURCE_ROOT.length + 1);
  if (!STACK_LOCAL_SOURCE.test(source) || !existsSync(path)) return undefined;
  return `${source}:${row}:${column}`;
}

/** 원본 오류 메시지나 절대 경로 대신, 검증한 로컬 코드 위치만 한정해 기록한다. */
function collectErrorStack(exception: unknown): string | undefined {
  const sections: string[] = [];
  const seen = new Set<unknown>();
  let current: unknown = exception;
  while (current instanceof Error && !seen.has(current) && sections.length < 5) {
    seen.add(current);
    const name = STACK_ERROR_NAMES.has(current.name) ? current.name : "Error";
    const header = `${current.name}${current.message ? `: ${current.message}` : ""}\n`;
    const stack = current.stack;
    const frames = typeof stack === "string" && stack.length <= 16_384 && stack.startsWith(header)
      ? stack.slice(header.length).split("\n").slice(0, 8).flatMap((line) => localFrameLocation(line) ?? [])
      : [];
    sections.push([name, ...frames].join("\n"));
    current = current.cause;
  }
  return sections.length > 0 ? sections.join("\nCaused by: ") : undefined;
}

function errorStackForLog(exception: unknown): string | undefined {
  try {
    return collectErrorStack(exception);
  } catch {
    // 진단 속성을 읽지 못해도 원래 5xx 응답은 그대로 전달한다.
    return undefined;
  }
}

function requestId(request: RequestWithId): string {
  const loggerId = request.id;
  if (typeof loggerId === "string" && SAFE_MACHINE_TOKEN.test(loggerId)) return loggerId;
  if (typeof loggerId === "number" && Number.isSafeInteger(loggerId)) return `req_${loggerId}`;
  const inbound = request.headers?.["x-request-id"];
  const candidate = Array.isArray(inbound) ? inbound[0] : inbound;
  const safeInbound = safeToken(candidate);
  return safeInbound ?? `req_${randomUUID()}`;
}

/**
 * 본문 파서 같은 프레임워크가 던지는 4xx는 HttpException이 아니라
 * status/statusCode 숫자만 실려 온다. 이를 500으로 바꾸면 깨진 JSON·
 * 과대 본문이 서버 장애로 보이므로, 알려진 파서 오류 형태만 상태를 보존한다.
 */
function frameworkClientErrorStatus(exception: unknown): number | null {
  if (!exception || typeof exception !== "object") return null;
  const record = exception as Record<string, unknown>;
  const status = typeof record.status === "number"
    ? record.status
    : typeof record.statusCode === "number" ? record.statusCode : null;
  if (status === null || status < 400 || status > 499) return null;
  const type = typeof record.type === "string" ? record.type : "";
  if (type.startsWith("entity.") || type === "charset.unsupported" || type === "encoding.unsupported") {
    return status;
  }
  return null;
}

/**
 * 전역 HTTP 예외 경계.
 *
 * - 4xx는 기존 controller envelope를 보존한다.
 * - 5xx는 비밀이 될 수 있는 message/details를 제거하되, 클라이언트가 안전하게 분기할 수 있는
 *   code/capability/retryable/retryAfterSeconds/incidentId만 허용 목록으로 보존한다.
 * - 모든 오류 응답에 path/timestamp/requestId를 추가하고 5xx는 공유 캐시에 저장하지 않는다.
 * - 5xx 서버 로그에는 원본 예외의 원인 체인 스택 프레임을 남겨 근본 원인을 추적할 수 있게 한다.
 */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<RequestWithId>();
    const normalizedException = exception instanceof HttpException
      || !isDatabaseAvailabilityError(exception)
      ? exception
      : capabilityUnavailableException("database", {
          code: DATABASE_UNAVAILABLE_CODE,
        });
    const status = normalizedException instanceof HttpException
      ? normalizedException.getStatus()
      : frameworkClientErrorStatus(normalizedException)
        ?? HttpStatus.INTERNAL_SERVER_ERROR;
    const pathname = safeHttpRequestPathname(request);
    const correlationId = requestId(request);
    const metadata = status >= HttpStatus.INTERNAL_SERVER_ERROR
      ? safe5xxMetadata(normalizedException)
      : {};
    const base = status >= HttpStatus.INTERNAL_SERVER_ERROR
      ? { statusCode: status, message: "Request could not be completed", ...metadata }
      : this.toBaseBody(normalizedException, status);
    const body = {
      ...base,
      path: pathname,
      timestamp: new Date().toISOString(),
      requestId: correlationId,
    };

    response.setHeader("X-Request-Id", correlationId);
    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      response.setHeader("Cache-Control", "no-store");
      const retryAfterSeconds = safeRetryAfterSeconds(metadata.retryAfterSeconds);
      if (retryAfterSeconds) response.setHeader("Retry-After", String(retryAfterSeconds));
      const incidentId = safeToken(metadata.incidentId);
      if (incidentId) response.setHeader("X-Incident-Id", incidentId);
      // 정규화된 예외가 아닌 원본을 기록해야 DB 장애처럼 치환된 경우에도 근본 원인이 남는다.
      const stack = errorStackForLog(exception);
      this.logger.error(JSON.stringify({
        event: "http_request_failed",
        method: request.method,
        path: pathname,
        status,
        requestId: correlationId,
        ...(metadata.code ? { code: metadata.code } : {}),
        ...(metadata.capability ? { capability: metadata.capability } : {}),
        ...(incidentId ? { incidentId } : {}),
        ...(stack ? { stack } : {}),
      }));
    }

    response.status(status).json(body);
  }

  private toBaseBody(exception: unknown, status: number): Record<string, unknown> {
    if (frameworkClientErrorStatus(exception) !== null) {
      // 본문 파서 원문(깨진 JSON 위치 등)은 내보내지 않고 상태만 보존한다.
      return {
        statusCode: status,
        message: status === HttpStatus.PAYLOAD_TOO_LARGE
          ? "요청 본문이 너무 커요."
          : "요청 형식을 확인해 주세요.",
      };
    }
    if (exception instanceof HttpException) {
      const value = exception.getResponse();
      if (typeof value === "object" && value !== null) {
        const object = value as Record<string, unknown>;
        return "statusCode" in object ? { ...object } : { statusCode: status, ...object };
      }
      return { statusCode: status, message: value };
    }
    return { statusCode: status, message: "Internal server error" };
  }
}
