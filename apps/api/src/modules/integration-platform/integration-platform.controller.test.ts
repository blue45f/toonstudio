import { RequestMethod, UnauthorizedException } from "@nestjs/common";
import {
  HEADERS_METADATA,
  METHOD_METADATA,
  PATH_METADATA,
} from "@nestjs/common/constants";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { IntegrationPlatformController } from "./integration-platform.controller";
import type { IntegrationPlatformService } from "./integration-platform.service";

const mocks = vi.hoisted(() => ({
  requireAdminUser: vi.fn(),
}));

vi.mock("../admin/admin-types", () => ({
  requireAdminUser: mocks.requireAdminUser,
}));

function createSubject() {
  const service = {
    catalog: vi.fn(() => ({ providers: [] })),
    recipes: vi.fn(() => ({ templates: [] })),
    runtime: vi.fn(() => ({ totalProviders: 0 })),
    validateRecipe: vi.fn(),
    buildPublishPackage: vi.fn(),
    buildFeedPreview: vi.fn(),
    developerManifest: vi.fn(),
  };
  return {
    controller: new IntegrationPlatformController(
      service as unknown as IntegrationPlatformService,
    ),
    service,
  };
}

describe("IntegrationPlatformController access boundaries", () => {
  beforeEach(() => {
    mocks.requireAdminUser.mockReset().mockResolvedValue({
      id: "admin-1",
      role: "admin",
    });
  });

  it("requires a verified session for the private provider catalogue", () => {
    const { controller, service } = createSubject();
    expect(() => controller.catalog(undefined)).toThrow(UnauthorizedException);
    expect(service.catalog).not.toHaveBeenCalled();
  });

  it("allows a verified session to read the provider catalogue", () => {
    const { controller, service } = createSubject();
    expect(controller.catalog("user-1")).toEqual({ providers: [] });
    expect(service.catalog).toHaveBeenCalledOnce();
  });

  it("requires administrator authorization for runtime configuration state", async () => {
    const { controller, service } = createSubject();
    await expect(controller.runtime("admin-1")).resolves.toEqual({
      totalProviders: 0,
    });
    expect(mocks.requireAdminUser).toHaveBeenCalledWith("admin-1");
    expect(service.runtime).toHaveBeenCalledOnce();
  });

  it("게시 패키지 경로는 웹 클라이언트 호출 경로와 같다", () => {
    // 웹 integration-platform-client.ts의 buildPublishPackage가
    // POST /integrations/publish/package 로 호출한다. 서버 경로가 어긋나면 항상 404다.
    const handler = IntegrationPlatformController.prototype.buildPublishPackage;
    const controllerPath = Reflect.getMetadata(
      PATH_METADATA,
      IntegrationPlatformController,
    ) as string;
    const handlerPath = Reflect.getMetadata(PATH_METADATA, handler) as string;

    expect(Reflect.getMetadata(METHOD_METADATA, handler)).toBe(
      RequestMethod.POST,
    );
    expect(`/${controllerPath}/${handlerPath}`).toBe(
      "/integrations/publish/package",
    );
  });

  it("exposes explicit public shared Cache-Control on developer-manifest and leaves private catalog uncached", () => {
    const manifestHeaders = Reflect.getMetadata(
      HEADERS_METADATA,
      IntegrationPlatformController.prototype.developerManifest,
    ) as Array<{ name: string; value: string }> | undefined;
    const catalogHeaders = Reflect.getMetadata(
      HEADERS_METADATA,
      IntegrationPlatformController.prototype.catalog,
    );

    expect(manifestHeaders).toContainEqual({
      name: "Cache-Control",
      value: "public, max-age=300, s-maxage=300",
    });
    expect(catalogHeaders).toContainEqual({
      name: "Cache-Control",
      value: "private, no-store, max-age=0",
    });
  });
});
