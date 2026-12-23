import { describe, expect, it } from "vitest";

import {
  STUDIO_MARKETPLACE_COMPATIBILITY_VERSION,
  type StudioMarketplaceRuntimeCompatibilityContext,
} from "../../apps/web/src/domains/creator/assets/marketplace-runtime-compatibility";
import {
  resolveStudioCreatorBundledCatalogTarget,
  validateStudioCreatorPack,
} from "../../apps/web/src/domains/creator/studio-creator-pack-runtime";
import {
  projectCreatorMarketplaceRecordToAssets,
  projectCreatorMarketplaceRecordToStudioPack,
} from "../../apps/web/src/domains/creator/workspace/community-marketplace";
import {
  DEFAULT_MANIFEST_BUILDER_SWATCHES,
  buildMarketMultiKindManifest,
  defaultManifestRecipeForKind,
} from "../../apps/web/src/domains/market/models/market-multi-kind-manifest";

import type { CreatorMarketplaceResourceKind } from "@toonstudio/contracts/creator-marketplace-resource-contract";

const COMPAT: StudioMarketplaceRuntimeCompatibilityContext = {
  currentStudioVersion: STUDIO_MARKETPLACE_COMPATIBILITY_VERSION,
  supportedEngines: ["canvas2d", "webgl2", "webgpu", "three"],
  unverifiedEngines: [],
};

const ALL_7_KINDS: readonly CreatorMarketplaceResourceKind[] = [
  "brush",
  "palette",
  "filter",
  "template",
  "asset",
  "3d-preset",
  "3d-asset",
];

describe("MarketMultiKindManifestBuilder 7종 출력 ↔ Studio 런타임 적용 계약", () => {
  it("7종 모든 기본·내장참조 및 CC0 2D 빌더 출력이 Studio 투영·검증을 100% 통과한다", () => {
    const cases: Array<{
      readonly label: string;
      readonly kind: CreatorMarketplaceResourceKind;
      readonly origin: "original" | "permissive";
      readonly recipeMode: "procedural-recipe" | "builtin-ref";
    }> = [
      ...ALL_7_KINDS.map((kind) => ({
        label: `${kind}:default`,
        kind,
        origin: (kind === "3d-asset" ? "permissive" : "original") as "original" | "permissive",
        recipeMode: (kind === "3d-asset" ? "builtin-ref" : "procedural-recipe") as
          | "procedural-recipe"
          | "builtin-ref",
      })),
      { label: "asset:original:builtin-ref", kind: "asset", origin: "original", recipeMode: "builtin-ref" },
      { label: "asset:permissive:procedural", kind: "asset", origin: "permissive", recipeMode: "procedural-recipe" },
      { label: "asset:permissive:builtin-ref", kind: "asset", origin: "permissive", recipeMode: "builtin-ref" },
      { label: "template:builtin-ref", kind: "template", origin: "original", recipeMode: "builtin-ref" },
      { label: "3d-preset:builtin-ref", kind: "3d-preset", origin: "original", recipeMode: "builtin-ref" },
      { label: "3d-asset:procedural", kind: "3d-asset", origin: "permissive", recipeMode: "procedural-recipe" },
    ];

    for (const testCase of cases) {
      const preset = defaultManifestRecipeForKind(testCase.kind, testCase.origin);
      const built = buildMarketMultiKindManifest({
        kind: testCase.kind,
        builderName: `빌더 테스트 ${testCase.label}`,
        slug: `builder-${testCase.kind}-test`,
        version: "1.0.0",
        minStudioVersion: "1.0.0",
        description: "7종 빌더와 Studio 런타임 호환 계약 검증",
        tagsRaw: "웹툰, 테스트",
        license: preset?.license ?? (testCase.origin === "permissive" ? "cc0-1.0" : "toonstudio-standard"),
        attributionText: "",
        containsAi: false,
        origin: preset?.origin ?? testCase.origin,
        sourceName: preset?.sourceName ?? "Poly Haven",
        sourceUrl: preset?.sourceUrl ?? "https://polyhaven.com",
        sourceLicenseUrl:
          preset?.sourceLicenseUrl ?? "https://creativecommons.org/publicdomain/zero/1.0/",
        engines:
          testCase.kind === "3d-preset" || testCase.kind === "3d-asset"
            ? ["three", "webgl2"]
            : ["canvas2d"],
        swatches: DEFAULT_MANIFEST_BUILDER_SWATCHES,
        filterEngine: "film-camera-style",
        filterStrength: 72,
        filterWarmth: 12,
        templateId: "confession",
        recipeMode: testCase.recipeMode,
        recipeId: preset?.recipeId ?? "original-sunlit-classroom",
        detailLevel: 2,
        brushSize: 12,
        brushSmoothing: 10,
        brushPresetFamily: "gpen",
        brushEngineCount: 1,
        publisherId: ["11111111", "1111", "4111", "8111", "111111111111"].join("-"),
        publisherName: "테스트 창작자",
      });

      expect(built.ok, `${testCase.label} manifest build failed`).toBe(true);
      if (!built.ok) continue;

      if (testCase.kind === "asset") {
        const assetProj = projectCreatorMarketplaceRecordToAssets(built.previewRecord, COMPAT);
        expect(assetProj.unsupportedCount, testCase.label).toBe(0);
        expect(assetProj.assets.length, testCase.label).toBeGreaterThan(0);
        continue;
      }

      const packProj = projectCreatorMarketplaceRecordToStudioPack(built.previewRecord, COMPAT);
      expect(packProj.status, `${testCase.label}: ${packProj.reason ?? ""}`).toBe("installable");
      if (packProj.status !== "installable") continue;

      const validation = validateStudioCreatorPack(packProj.pack);
      expect(validation.valid, `${testCase.label}: ${validation.issues.join(", ")}`).toBe(true);

      if (
        testCase.kind === "template"
        || testCase.kind === "3d-preset"
        || testCase.kind === "3d-asset"
      ) {
        const bundledTarget = resolveStudioCreatorBundledCatalogTarget(packProj.pack);
        expect(
          bundledTarget.status,
          `${testCase.label}: ${bundledTarget.status === "unsupported" ? bundledTarget.reason : ""}`,
        ).toBe("supported");
      }
    }
  });
});
