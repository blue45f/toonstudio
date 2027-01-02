import { HttpException } from "@nestjs/common";
import { describe, expect, it } from "vitest";

import {
  DeveloperApiController,
  developerApiEnabled,
} from "./developer-api.controller";

describe("개발자 API 게이트", () => {
  it("기본값은 비활성이고 상태는 베타로 표시된다", () => {
    expect(developerApiEnabled({})).toBe(false);
    const status = new DeveloperApiController().status();
    expect(status.beta).toBe(true);
    expect(status.issuableScopes).not.toContain("project.task.write");
    expect(status.limits.estimateGateRequired).toBe(true);
  });

  it("키 발급은 활성화 전 503이다", async () => {
    const controller = new DeveloperApiController();
    const request = {} as never;
    const error = await controller
      .issueKey("user-1", { name: "도구", scopes: ["profile.read"] }, request)
      .catch((cause: unknown) => cause);
    expect(error).toBeInstanceOf(HttpException);
    expect((error as HttpException).getStatus()).toBe(503);
    expect((error as HttpException).getResponse()).toMatchObject({
      code: "developer_api_not_ready",
    });
    await expect(
      controller.issueKey(undefined, {}, request),
    ).rejects.toThrow();
    await expect(controller.profile("Bearer ts_test_invalid")).rejects.toMatchObject({
      response: { code: "developer_api_not_ready" },
    });
  });
});
