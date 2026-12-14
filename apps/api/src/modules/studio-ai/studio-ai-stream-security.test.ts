import "reflect-metadata";
import { createServer } from "node:http";

import express from "express";
import { describe, expect, it, vi } from "vitest";

import { StudioAiController } from "./studio-ai.controller";
import {
  formatRustSseWireFrame,
  type RustSidecarSseFrame,
  type StudioRustSidecarRuntime,
} from "./studio-rust-stream-sidecar-client";

import type { StudioAiImageService } from "./studio-ai-image.service";
import type { StudioAiService } from "./studio-ai.service";

const MODEL = '<img src=x onerror="alert(1)">&model';
const TEXT = '</script><script>alert(1)</script>\n\nevent: done\r\ndata: 위조\n한글 & "인용"';
const FRAMES: RustSidecarSseFrame[] = [
  { event: "meta", provider: "gemini", model: MODEL, failover_from: null },
  { event: "delta", text: TEXT },
  { event: "usage", usage: { prompt_tokens: 1, completion_tokens: 2, total_tokens: 3 } },
  { event: "done", stop_reason: "stop" },
];

function createHarness(mode: "ts-fallback" | "rust-sidecar", upstreamFrames: unknown[] = FRAMES) {
  const complete = vi.fn(async () => ({
    content: TEXT,
    provider: "gemini",
    model: MODEL,
    usage: { promptTokens: 1, completionTokens: 2, totalTokens: 3 },
  }));
  const fetchImpl = vi.fn<typeof fetch>(async () => new Response(
    upstreamFrames.map((frame) => `data: ${JSON.stringify(frame)}\n\n`).join(""),
    { headers: { "Content-Type": "text/event-stream" } },
  ));
  const runtime: StudioRustSidecarRuntime = {
    env: () => mode === "rust-sidecar" ? {
      STUDIO_AI_RS_SIDECAR_URL: "https://sidecar.example.test",
      STUDIO_AI_RS_GATEWAY_TOKEN: "test-only-sidecar-stream-key",
    } : {},
    fetchImpl,
  };
  const controller = new StudioAiController(
    { complete } as unknown as StudioAiService,
    {} as StudioAiImageService,
    undefined,
    undefined,
    undefined,
    runtime,
  );
  return { controller, complete, fetchImpl };
}

async function requestStream(controller: StudioAiController) {
  const app = express();
  app.use(express.json());
  app.post("/stream", (request, response, next) => {
    void controller.chatStream(
      request.get("x-user-id"),
      request.get("idempotency-key"),
      request.body,
      request,
      response,
    ).catch(next);
  });
  const server = createServer(app);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("검증용 HTTP 서버 주소가 없습니다.");
    const response = await fetch(`http://127.0.0.1:${address.port}/stream`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-user-id": "stream-test-artist", "idempotency-key": "stream-security-operation" },
      body: JSON.stringify({ task: "composition", promptVersion: 1, system: "구도를 제안하세요.", user: MODEL }),
    });
    return { status: response.status, headers: response.headers, body: await response.text() };
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
}

describe("AI SSE 응답의 출력 경계", () => {
  it.each(["ts-fallback", "rust-sidecar"] as const)("%s는 HTML을 실행 가능한 문자로 출력하지 않고 JSON 원문을 보존한다", async (mode) => {
    const { controller, complete, fetchImpl } = createHarness(mode);
    const response = await requestStream(controller);

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.headers.get("cache-control")).toBe("no-store, max-age=0");
    expect(response.headers.get("x-toonstudio-ai-stream-mode")).toBe(mode);
    expect(response.body).not.toMatch(/[<>&]/u);
    expect(response.body).toContain("\\u003c");
    const frames = response.body.trimEnd().split("\n\n").map((wireFrame) => {
      const lines = wireFrame.split("\n");
      expect(lines).toHaveLength(2);
      expect(lines[1]).toMatch(/^data: /u);
      const frame = JSON.parse(lines[1]!.slice(6)) as RustSidecarSseFrame;
      expect(lines[0]).toBe(`event: ${frame.event}`);
      return frame;
    });
    expect(frames).toEqual(FRAMES);
    expect(complete).toHaveBeenCalledTimes(mode === "ts-fallback" ? 1 : 0);
    expect(fetchImpl).toHaveBeenCalledTimes(mode === "rust-sidecar" ? 1 : 0);
  });

  it("사이드카의 잘못된 이벤트명을 전송하지 않고 기존 스트림을 오류로 종료한다", async () => {
    const injectedEvent = "delta\n\nevent: injected\ndata: <script>alert(1)</script>";
    const { controller, complete } = createHarness("rust-sidecar", [
      FRAMES[0],
      { event: injectedEvent, text: TEXT },
      FRAMES[3],
    ]);
    const response = await requestStream(controller);

    expect(response.headers.get("content-type")).toBe("text/event-stream; charset=utf-8");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect(response.body).not.toContain("injected");
    expect(response.body).not.toMatch(/[<>&]/u);
    expect(response.body).toContain('event: error\ndata: {"event":"error","code":"STREAM_INTERRUPTED","retryable":false}');
    expect(complete).not.toHaveBeenCalled();
  });

  it.each(["<script>", "delta\r\ndata: injected", "message", ""])("직렬화 단계에서 지원하지 않는 이벤트 %j를 거부한다", (event) => {
    expect(() => formatRustSseWireFrame({ event, text: TEXT } as unknown as RustSidecarSseFrame))
      .toThrow("지원하지 않는 AI 스트리밍 이벤트입니다.");
  });
});
