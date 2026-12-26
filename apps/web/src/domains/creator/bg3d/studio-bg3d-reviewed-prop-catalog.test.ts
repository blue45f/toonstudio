import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";

import manifest from "../../../../public/assets/3d/toonstudio-props/reviewed-v1/manifest.json";
import {
  getStudioBg3dEnvironmentAsset,
  getStudioBg3dEnvironmentAssetByHash,
  isStudioBg3dEnvironmentAssetId,
  resolveStudioBg3dCc0CounterpartEnvironment,
  resolveStudioBg3dEnvironmentUrl,
  STUDIO_BG3D_CC0_ENVIRONMENT_ASSETS,
  STUDIO_BG3D_ENVIRONMENT_ASSETS,
} from "./studio-bg3d-environment-catalog";
import { createStudioBg3dReviewedPropCatalog, STUDIO_BG3D_REVIEWED_PROPS, STUDIO_BG3D_REVIEWED_PROPS_MOBILE } from "./studio-bg3d-reviewed-prop-catalog";

describe("검토한 유료 생성 소품 카탈로그", () => {
  it("기본 선택에는 유료 생성 소품 세 점만 표시하고 두 파일 종류 모두 ID·URL·해시로 복원한다", () => {
    expect(STUDIO_BG3D_REVIEWED_PROPS.map(asset => asset.id)).toEqual([
      "ts-bg3d-neighborhood-bench-meshy-v1", "ts-bg3d-study-desk-meshy-v1", "ts-bg3d-reading-lamp-meshy-v1",
    ]);
    expect(STUDIO_BG3D_REVIEWED_PROPS_MOBILE).toHaveLength(3);
    expect(STUDIO_BG3D_ENVIRONMENT_ASSETS.filter(asset => asset.kind === "prop" && asset.provenance.provider === "Meshy")).toEqual(STUDIO_BG3D_REVIEWED_PROPS);
    for (const asset of [...STUDIO_BG3D_REVIEWED_PROPS, ...STUDIO_BG3D_REVIEWED_PROPS_MOBILE]) {
      expect(getStudioBg3dEnvironmentAsset(asset.id)).toBe(asset);
      expect(getStudioBg3dEnvironmentAssetByHash(asset.sha256)).toBe(asset);
      for (const identity of [asset.id, asset.url, asset.sha256]) expect(resolveStudioBg3dEnvironmentUrl(identity)).toBe(asset.url);
      expect(isStudioBg3dEnvironmentAssetId(asset.id)).toBe(true);
      expect(asset.normalization).toBe("authored-metres");
      expect(resolveStudioBg3dCc0CounterpartEnvironment(asset.id)).toBeNull();
      expect(STUDIO_BG3D_CC0_ENVIRONMENT_ASSETS).not.toContain(asset);
    }
    for (const asset of STUDIO_BG3D_REVIEWED_PROPS_MOBILE) expect(STUDIO_BG3D_ENVIRONMENT_ASSETS).not.toContain(asset);
  });

  it("실제 원본 해시·유료 플랜·소모량을 남기고 확인되지 않은 작업 ID를 만들지 않는다", () => {
    for (const [index, asset] of STUDIO_BG3D_REVIEWED_PROPS.entries()) {
      expect(asset.provenance).toMatchObject({
        origin: "ai-generated-paid-plan", provider: "Meshy", sourcePlan: "Premium",
        billingMode: "paid-agent-credits", creditCost: 39,
        sourceGlbSha256: manifest.assets[index]?.sourceGlbSha256,
        license: "Meshy Terms of Service - Paid User Output",
        licenseUrl: "https://www.meshy.ai/terms-of-use", blenderVersion: "5.3.0",
      });
      expect(asset.provenance).not.toHaveProperty("providerTaskId");
      expect(asset.provenance).not.toHaveProperty("providerModelVersion");
      expect(asset.provenance).not.toHaveProperty("paymentMethodUsed");
      expect(asset.provenance.license).not.toBe("CC0-1.0");
    }
  });

  it("파일 해시와 다른 검사 영수증 또는 실패한 검토 기록은 선택 목록으로 만들지 않는다", () => {
    const changeFirst = (changes: Partial<(typeof manifest.assets)[number]["desktop"]["qa"]>) => ({
      ...manifest,
      assets: manifest.assets.map((entry, index) => index ? entry : {
        ...entry, desktop: { ...entry.desktop, qa: { ...entry.desktop.qa, ...changes } },
      }),
    });
    expect(() => createStudioBg3dReviewedPropCatalog(changeFirst({ sourceSha256: "a".repeat(64) }))).toThrow(/해시/u);
    expect(() => createStudioBg3dReviewedPropCatalog(changeFirst({ passed: false }))).toThrow(/검토/u);
    expect(() => createStudioBg3dReviewedPropCatalog(changeFirst({ geometryNonManifoldEdges: 1 }))).toThrow(/검토/u);
    expect(() => createStudioBg3dReviewedPropCatalog({ ...manifest, license: "CC0-1.0" })).toThrow(/유료 플랜/u);
    expect(() => createStudioBg3dReviewedPropCatalog({ ...manifest, assets: [...manifest.assets, ...manifest.assets] })).toThrow(/중복/u);
  });

  it.each([...STUDIO_BG3D_REVIEWED_PROPS, ...STUDIO_BG3D_REVIEWED_PROPS_MOBILE])(
    "$fileName 배포 파일이 검토한 최종 바이트 크기와 SHA-256에 일치한다",
    async asset => {
      const bytes = await readFile(new URL(`../../../../public${asset.url}`, import.meta.url));
      expect(bytes.byteLength).toBe(asset.byteSize);
      expect(`sha256:${createHash("sha256").update(bytes).digest("hex")}`).toBe(asset.sha256);
    },
  );
});
