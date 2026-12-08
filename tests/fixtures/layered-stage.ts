import type { LayeredStageGeneratedAsset, LayeredStageGenerationResponse, LayeredStageStatus } from "@toonstudio/contracts/layered-stage-pipeline";

export const LAYERED_TEST_PNG = "iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAYAAABytg0kAAAAEUlEQVR4nGP4z8DwH4QZYAwAR8oH+WdZbrcAAAAASUVORK5CYII=";
export const LAYERED_TEST_RIGHTS = {
  status: "unknown", planAtGeneration: "free", commercialUseAllowed: null,
  retroactiveUpgradeAllowed: false, rightsNoticeKo: "상업 이용 권한은 제공자 약관을 확인해 주세요.",
} as const;
export const LAYERED_TEST_STATUS: LayeredStageStatus = {
  configured: true, provider: "test-provider", model: "test-image-model", width: 2, height: 2,
  userDailyLimit: 50,
  references: { configured: true, model: "test-reference-model", maxReferences: 4, maxEdge: 512 },
  account: { planId: "free", credits: { available: 12, reserved: 0 } },
  commercialRights: LAYERED_TEST_RIGHTS,
  billing: { mode: "free-pool", creditsPerImage: 0, externalPaidFallback: false },
  quality: { applied: "provider-default", selectable: false },
};
export function layeredTestAsset(overrides: Partial<LayeredStageGeneratedAsset> = {}): LayeredStageGeneratedAsset {
  return { id: "asset-lineart", stage: "lineart", base64: LAYERED_TEST_PNG, contentType: "image/png",
    width: 2, height: 2, provider: "test-provider", model: "test-image-model", ...overrides };
}
export function layeredTestResult(
  requestId: string,
  assets: readonly LayeredStageGeneratedAsset[] = [layeredTestAsset()],
  overrides: Partial<LayeredStageGenerationResponse> = {},
): LayeredStageGenerationResponse {
  return {
    jobId: "ls_" + "a".repeat(64), requestId, status: "complete", assets,
    failures: [], commercialRights: LAYERED_TEST_RIGHTS,
    settlement: { billingMode: "free-pool", quotedCredits: 0, reservedCredits: 0,
      committedCredits: 0, releasedCredits: 0, deliveredSheets: assets.length },
    quality: { requested: "high", applied: "provider-default", selectable: false },
    ...overrides,
  };
}
