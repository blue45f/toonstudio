import "reflect-metadata";
import { request as requestHttp } from "node:http";
import type { AddressInfo } from "node:net";
import { Body, Controller, Module, Post, Put, type INestApplication } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { MAX_AI_OPERATIONS_BYTES } from "@toonstudio/contracts/ai-operations";
import { COMMUNITY_PARTICIPATION_MAX_BYTES } from "@toonstudio/contracts/community-participation";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  configureApiBodyParserBoundary,
  STUDIO_BRANCHING_HTTP_MAX_BYTES,
} from "./api-body-parser-boundary";

const execution = vi.fn();

@Controller()
class BodyParserProbeController {
  @Post(["admin/ai-operations", "parser-probe", "community/participation", "community/participation/withdraw", "studio-branching/graphs/graph-1"])
  receive(@Body() body: unknown) {
    execution(body);
    return { received: true };
  }

  @Put("studio-branching/graphs/:graphId")
  saveBranchingGraph(@Body() body: unknown) {
    execution(body);
    return { received: true };
  }
}

@Module({ controllers: [BodyParserProbeController] })
class BodyParserTestModule {}

function sendBody(
  base: URL,
  method: "POST" | "PUT",
  path: string,
  chunks: readonly string[],
  contentLength: boolean,
  contentType = "application/json",
) {
  return new Promise<number>((resolve, reject) => {
    const request = requestHttp({
      hostname: base.hostname, port: base.port, method, path,
      headers: { "content-type": contentType,
        ...(contentLength ? { "content-length": chunks.reduce((sum, chunk) => sum + Buffer.byteLength(chunk), 0) } : {}) },
    }, (response) => {
      response.resume();
      response.once("end", () => resolve(response.statusCode ?? 0));
    });
    request.once("error", reject);
    request.setTimeout(5_000, () => request.destroy(new Error("로컬 본문 경계 검사 시간 초과")));
    for (const chunk of chunks) request.write(chunk);
    request.end();
  });
}

function post(base: URL, path: string, chunks: readonly string[], contentLength: boolean, contentType = "application/json") {
  return sendBody(base, "POST", path, chunks, contentLength, contentType);
}

describe("운영 보드 실제 Nest/Express 본문 한도", () => {
  let app: INestApplication;
  let base: URL;

  beforeAll(async () => {
    app = await NestFactory.create(BodyParserTestModule, { bodyParser: false, logger: false });
    configureApiBodyParserBoundary(app, null);
    app.setGlobalPrefix("api");
    await app.listen(0, "127.0.0.1");
    base = new URL(`http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`);
  });
  beforeEach(() => execution.mockClear());
  afterAll(async () => { await app.close(); });

  it.each(["/api/admin/ai-operations", "/api/admin/ai-operations/", "/api/admin/AI-OPERATIONS"])(
    "%s 경로는 파싱 뒤 작아지는 큰 본문도 거부한다", async (path) => {
      const body = "{}" + " ".repeat(MAX_AI_OPERATIONS_BYTES - 1);
      expect(await post(base, path, [body], true)).toBe(413);
      expect(execution).not.toHaveBeenCalled();
    },
  );

  it("Content-Length 없는 UTF-8 chunked 본문도 실제 byte 수로 제한한다", async () => {
    const text = "가".repeat(Math.ceil(MAX_AI_OPERATIONS_BYTES / 3));
    expect(text.length).toBeLessThan(MAX_AI_OPERATIONS_BYTES);
    expect(await post(base, "/api/admin/ai-operations", ['{"notes":"', text, '"}'], false)).toBe(413);
    expect(execution).not.toHaveBeenCalled();
  });

  it("정확히 한도인 JSON 본문은 파싱한다", async () => {
    const body = "{}" + " ".repeat(MAX_AI_OPERATIONS_BYTES - 2);
    expect(await post(base, "/api/admin/ai-operations", [body], true)).toBe(201);
    expect(execution).toHaveBeenCalledWith({});
  });

  it("폼 본문으로도 운영 보드 한도를 우회할 수 없다", async () => {
    expect(await post(base, "/api/admin/ai-operations", ["note=" + "x".repeat(MAX_AI_OPERATIONS_BYTES)], true,
      "application/x-www-form-urlencoded")).toBe(413);
    expect(execution).not.toHaveBeenCalled();
  });

  it("다른 API 경로는 기존 16 MiB 본문 한도를 유지한다", async () => {
    const body = "{}" + " ".repeat(MAX_AI_OPERATIONS_BYTES);
    expect(await post(base, "/api/parser-probe", [body], true)).toBe(201);
    expect(execution).toHaveBeenCalledWith({});
  });

  it.each(["/api/community/participation", "/API/COMMUNITY/PARTICIPATION/WITHDRAW/"])(
    "%s의 공개 접수 한도는 chunked UTF-8 본문과 폼에도 적용된다", async (path) => {
      const text = "가".repeat(Math.ceil(COMMUNITY_PARTICIPATION_MAX_BYTES / 3));
      expect(await post(base, path, ['{"feedback":"', text, '"}'], false)).toBe(413);
      expect(await post(base, path, ["note=" + "x".repeat(COMMUNITY_PARTICIPATION_MAX_BYTES)], true,
        "application/x-www-form-urlencoded")).toBe(413);
      expect(execution).not.toHaveBeenCalled();
    },
  );

  it.each(["/api/studio-branching/graphs/graph-1", "/API/STUDIO-BRANCHING/GRAPHS/GRAPH-1/"])(
    "%s 분기 서사 그래프 경로는 파싱 전 본문 한도를 초과하면 413으로 거부한다", async (path) => {
      const oversized = "{}" + " ".repeat(STUDIO_BRANCHING_HTTP_MAX_BYTES - 1);
      expect(await sendBody(base, "PUT", path, [oversized], true)).toBe(413);
      const chunkedText = "가".repeat(Math.ceil(STUDIO_BRANCHING_HTTP_MAX_BYTES / 3));
      expect(await sendBody(base, "PUT", path, ['{"graph":"', chunkedText, '"}'], false)).toBe(413);
      expect(await sendBody(base, "PUT", path, ["payload=" + "x".repeat(STUDIO_BRANCHING_HTTP_MAX_BYTES)], true,
        "application/x-www-form-urlencoded")).toBe(413);
      expect(execution).not.toHaveBeenCalled();
    },
  );

  it("분기 서사 그래프 경로는 정확히 한도인 JSON 본문을 허용한다", async () => {
    const exact = "{}" + " ".repeat(STUDIO_BRANCHING_HTTP_MAX_BYTES - 2);
    expect(await sendBody(base, "PUT", "/api/studio-branching/graphs/graph-1", [exact], true)).toBe(200);
    expect(execution).toHaveBeenCalledWith({});
  });
});
