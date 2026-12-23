import { describe, expect, it } from "vitest";

import {
  CREATOR_MARKETPLACE_STARTER_RECORDS,
  findStarterMarketplaceResourceById,
} from "@toonstudio/contracts/creator-marketplace-starter-catalog";

import {
  projectCreatorMarketplaceRecordToAssets,
  projectCreatorMarketplaceRecordToStudioPack,
} from "./community-marketplace";
import {
  STUDIO_MARKETPLACE_COMPATIBILITY_VERSION,
  type StudioMarketplaceRuntimeCompatibilityContext,
} from "../assets/marketplace-runtime-compatibility";
import { resolveStudioCreatorBundledCatalogTarget } from "../studio-creator-pack-runtime";

const COMPAT: StudioMarketplaceRuntimeCompatibilityContext = {
  currentStudioVersion: STUDIO_MARKETPLACE_COMPATIBILITY_VERSION,
  supportedEngines: ["canvas2d", "webgl2", "webgpu", "three"],
  unverifiedEngines: [],
};

describe("CREATOR_MARKETPLACE_STARTER_RECORDS → Studio 적용 계약 전수 가드", () => {
  it("모든 공식·CC0·GPT25·절차형 스타터 레코드가 고유 ID를 가지며 Studio 투영과 검증을 통과한다", () => {
    expect(CREATOR_MARKETPLACE_STARTER_RECORDS.length).toBeGreaterThanOrEqual(390);
    const ids = new Set<string>();
    const failures: string[] = [];

    for (const record of CREATOR_MARKETPLACE_STARTER_RECORDS) {
      if (ids.has(record.id)) failures.push(`duplicate-id:${record.id}`);
      ids.add(record.id);

      if (record.kind === "asset") {
        const projected = projectCreatorMarketplaceRecordToAssets(record, COMPAT);
        if (projected.assets.length === 0) {
          failures.push(`asset:${record.id}:${projected.reason ?? "empty"}`);
        }
        continue;
      }

      const projected = projectCreatorMarketplaceRecordToStudioPack(record, COMPAT);
      if (projected.status !== "installable") {
        failures.push(`pack:${record.kind}:${record.id}:${projected.reason}`);
        continue;
      }
      if (
        record.kind === "template"
        || record.kind === "3d-preset"
        || record.kind === "3d-asset"
      ) {
        const target = resolveStudioCreatorBundledCatalogTarget(projected.pack);
        if (target.status === "unsupported") {
          failures.push(`bundled:${record.kind}:${record.id}:${target.reason}`);
        }
      }
    }

    expect(failures).toEqual([]);
  });

  it("공식 브러시·필터·2D·3D 스타터를 ID로 직접 찾을 수 있고 중복 particles trace-03는 제외된다", () => {
    expect(findStarterMarketplaceResourceById("e0000003-0000-4000-8000-000000000001")).not.toBeNull();
    expect(findStarterMarketplaceResourceById("e0000005-0000-4000-8000-000000000001")).not.toBeNull();
    expect(findStarterMarketplaceResourceById("e0000007-0000-4000-8000-000000000001")).not.toBeNull();
    expect(findStarterMarketplaceResourceById("e0000001-0000-4000-8000-000000000001")).not.toBeNull();
    expect(findStarterMarketplaceResourceById("e0000002-0000-4000-8000-000000000001")).not.toBeNull();
    expect(
      CREATOR_MARKETPLACE_STARTER_RECORDS.some((record) =>
        record.packageId.endsWith("/kenney-particles-trace-03"),
      ),
    ).toBe(false);
  });
});
