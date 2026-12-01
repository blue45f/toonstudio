import { EventEmitter } from "node:events";

import { UnauthorizedException } from "@nestjs/common";
import { describe, expect, it, vi } from "vitest";

import { StudioAiController } from "./studio-ai.controller";

import type { StudioAiImageDto } from "./studio-ai-image.dto";
import type { StudioAiImageService } from "./studio-ai-image.service";
import type { StudioAiChatDto } from "./studio-ai.dto";
import type { StudioAiService } from "./studio-ai.service";
import type { Request, Response } from "express";

function requestHarness() {
  const request = new EventEmitter() as EventEmitter & {
    aborted: boolean;
  };
  request.aborted = false;
  const response = new EventEmitter() as EventEmitter & {
    writableEnded: boolean;
    destroyed: boolean;
  };
  response.writableEnded = false;
  response.destroyed = false;
  return {
    request: request as unknown as Request,
    response: response as unknown as Response,
    requestEmitter: request,
    responseEmitter: response,
  };
}

function serviceHarness() {
  const status = vi.fn(() => ({
    configured: true,
    provider: "gemini",
    model: "gemini-3.8-flash",
  }));
  const complete = vi.fn(async () => ({
    content: "완료",
    provider: "gemini",
    model: "gemini-3.8-flash",
  }));
  const service = { status, complete } as unknown as StudioAiService;
  const imageStatus = vi.fn(() => ({ configured: true, provider: "cloudflare", userDailyLimit: 10 }));
  const generate = vi.fn(async () => ({ image: { base64: "aW1n", contentType: "image/jpeg", width: 1024, height: 1024 } }));
  const imageService = { status: imageStatus, generate } as unknown as StudioAiImageService;
  return { service, status, complete, imageService, imageStatus, generate };
}

const IMAGE_BODY: StudioAiImageDto = { promptVersion: 1, prompt: "비 오는 골목" };

const BODY: StudioAiChatDto = {
  task: "composition",
  promptVersion: 1,
  system: "구도를 제안하세요.",
  user: "옥상 장면",
};

describe("StudioAiController free pool", () => {
  it("returns the service free-pool status", () => {
    const { service, status, imageService } = serviceHarness();
    const controller = new StudioAiController(service, imageService);

    expect(controller.status()).toMatchObject({
      configured: true,
      provider: "gemini",
      images: { configured: true, provider: "cloudflare", userDailyLimit: 10 },
    });
    expect(status).toHaveBeenCalledTimes(1);
  });

  it("requires login before shared free-pool use", async () => {
    const { service, imageService } = serviceHarness();
    const controller = new StudioAiController(service, imageService);
    const harness = requestHarness();

    const error = await controller.chat(
      undefined,
      "operation-0000000000001",
      BODY,
      harness.request,
      harness.response,
    ).catch((cause: unknown) => cause);

    expect(error).toBeInstanceOf(UnauthorizedException);
    expect((error as UnauthorizedException).getResponse()).toMatchObject({
      code: "FREE_AI_LOGIN_REQUIRED",
      settingsHref: "/settings/ai",
    });
  });

  it("delegates authenticated requests and removes disconnect listeners", async () => {
    const { service, complete, imageService } = serviceHarness();
    const controller = new StudioAiController(service, imageService);
    const harness = requestHarness();

    await expect(controller.chat(
      "user-1",
      "operation-0000000000001",
      BODY,
      harness.request,
      harness.response,
    )).resolves.toMatchObject({ content: "완료" });

    expect(complete).toHaveBeenCalledTimes(1);
    expect(complete.mock.calls[0]?.slice(0, 3)).toEqual([
      "user-1",
      BODY,
      "operation-0000000000001",
    ]);
    expect(complete.mock.calls[0]?.[3]).toBeInstanceOf(AbortSignal);
    expect(harness.requestEmitter.listenerCount("aborted")).toBe(0);
    expect(harness.responseEmitter.listenerCount("close")).toBe(0);
  });

  it("무료 이미지 생성은 로그인을 요구하고, 로그인하면 끊김 신호와 함께 이미지 서비스에 맡긴다", async () => {
    const { service, imageService, generate } = serviceHarness();
    const controller = new StudioAiController(service, imageService);
    const harness = requestHarness();

    const error = await controller.images(undefined, "operation-0000000000001", IMAGE_BODY, harness.request, harness.response)
      .catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(UnauthorizedException);
    expect(generate).not.toHaveBeenCalled();

    await expect(controller.images("user-1", "operation-0000000000001", IMAGE_BODY, harness.request, harness.response))
      .resolves.toMatchObject({ image: { contentType: "image/jpeg" } });
    expect(generate.mock.calls[0]?.slice(0, 3)).toEqual(["user-1", IMAGE_BODY, "operation-0000000000001"]);
    expect(generate.mock.calls[0]?.[3]).toBeInstanceOf(AbortSignal);
    expect(harness.requestEmitter.listenerCount("aborted")).toBe(0);
  });
});
