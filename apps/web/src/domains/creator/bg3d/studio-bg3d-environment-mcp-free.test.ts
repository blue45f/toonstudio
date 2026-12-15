import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

import { SAMPLE_BG3D_MODEL_ENTRIES } from "./bg3d-model-library";
import {
  STUDIO_BG3D_BOTANICAL_SEASIDE_SETS,
  STUDIO_BG3D_CC0_ENVIRONMENT_ASSETS,
  STUDIO_BG3D_ENVIRONMENT_CANDIDATES,
  STUDIO_BG3D_CURRENT_EXPANSION_ENVIRONMENTS,
  STUDIO_BG3D_CURRENT_PARK_AND_STREET_ENVIRONMENTS,
  STUDIO_BG3D_ENVIRONMENT_ASSETS,
  STUDIO_BG3D_ENVIRONMENT_ASSETS_AUTHORED_V1,
  STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V1,
  STUDIO_BG3D_ENVIRONMENT_ASSETS_MCP_FREE_V1,
  STUDIO_BG3D_ENVIRONMENT_ASSETS_V6,
  STUDIO_BG3D_ENVIRONMENT_ASSETS_WEBTOON_V7,
  getStudioBg3dEnvironmentAsset,
  getStudioBg3dEnvironmentAssetByHash,
  resolveStudioBg3dCc0CounterpartEnvironment,
  resolveStudioBg3dEnvironmentUrl,
} from "./studio-bg3d-environment-catalog";
import {
  DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES,
  validateStudioBg3dGlb,
} from "./studio-bg3d-glb-validation";

function publicAssetPath(url: string): string {
  return fileURLToPath(new URL(`../../../../public${url}`, import.meta.url));
}

describe("Studio retired Tripo MCP free-wallet pack and authored-v1 CC0 replacement", () => {
  it("preserves all 41 CC0 definitions and projects only currently selectable entries", () => {
    expect(existsSync(publicAssetPath("/assets/3d/environments/mcp-free-v1"))).toBe(false);
    expect(STUDIO_BG3D_ENVIRONMENT_ASSETS_MCP_FREE_V1).toHaveLength(0);
    expect(STUDIO_BG3D_ENVIRONMENT_ASSETS_AUTHORED_V1).toHaveLength(10);
    const cc0Candidates = STUDIO_BG3D_ENVIRONMENT_CANDIDATES.filter(asset => asset.provenance.license === "CC0-1.0");
    expect(cc0Candidates).toEqual([
      ...STUDIO_BG3D_ENVIRONMENT_ASSETS_HERO_V1,
      ...STUDIO_BG3D_ENVIRONMENT_ASSETS_V6,
      ...STUDIO_BG3D_CURRENT_EXPANSION_ENVIRONMENTS,
      ...STUDIO_BG3D_ENVIRONMENT_ASSETS_WEBTOON_V7,
      ...STUDIO_BG3D_CURRENT_PARK_AND_STREET_ENVIRONMENTS,
      ...STUDIO_BG3D_BOTANICAL_SEASIDE_SETS,
    ]);
    expect(cc0Candidates).toHaveLength(41);
    expect(new Set(cc0Candidates.map(({ id }) => id)).size).toBe(41);
    expect(new Set(cc0Candidates.map(({ sha256 }) => sha256)).size).toBe(41);
    expect(STUDIO_BG3D_CC0_ENVIRONMENT_ASSETS.every(({ provenance }) => provenance.license === "CC0-1.0")).toBe(true);
    expect(SAMPLE_BG3D_MODEL_ENTRIES.map(({ id }) => id)).toEqual(
      STUDIO_BG3D_ENVIRONMENT_ASSETS.map(({ id }) => id),
    );
  });

  it("redirects legacy -mcp-v1 IDs and URLs seamlessly to self-authored CC0 replacements", () => {
    for (const authored of STUDIO_BG3D_ENVIRONMENT_ASSETS_AUTHORED_V1) {
      const legacyId = authored.id.replace(/-authored-v1$/u, "-mcp-v1");
      const legacyUrl = `/assets/3d/environments/mcp-free-v1/${authored.fileName}`;
      expect(getStudioBg3dEnvironmentAsset(legacyId)).toBe(authored);
      expect(resolveStudioBg3dCc0CounterpartEnvironment(legacyId)).toBe(authored);
      expect(resolveStudioBg3dEnvironmentUrl(legacyId)).toBe(authored.url);
      expect(resolveStudioBg3dEnvironmentUrl(legacyUrl)).toBe(authored.url);
      expect(resolveStudioBg3dEnvironmentUrl(legacyUrl, { preferCc0Counterpart: true })).toBe(authored.url);
    }
  });

  it("한강 쉼터는 새 원고에 평탄한 CC0 덱을 배치하고 구 authored-v1 판과 레거시 ID도 안전하게 복원한다", async () => {
    const legacyResolved = getStudioBg3dEnvironmentAsset("ts-bg3d-webtoon_riverside_park_pavilion-mcp-v1");
    const oldCc0 = getStudioBg3dEnvironmentAsset("ts-bg3d-webtoon_riverside_park_pavilion-authored-v1");
    const current = getStudioBg3dEnvironmentAsset("ts-bg3d-hangang_riverside_pavilion-v2");
    if (!legacyResolved || !oldCc0 || !current) throw new Error("한강 쉼터의 CC0 판이 필요합니다.");

    expect(legacyResolved).toBe(oldCc0);
    expect(STUDIO_BG3D_ENVIRONMENT_ASSETS.find((asset) => asset.id === current.id)).toBe(current);
    expect(STUDIO_BG3D_CC0_ENVIRONMENT_ASSETS).toContain(current);
    expect(oldCc0.provenance.license).toBe("CC0-1.0");
    expect(current.provenance).toMatchObject({ origin: "original-procedural", license: "CC0-1.0", externalResources: 0 });
    expect(current.detailCamera?.subject.ko).toBe("쉼터 벤치와 물결 처마");
    for (const version of [oldCc0, current]) {
      const source = readFileSync(publicAssetPath(version.url));
      expect(`sha256:${createHash("sha256").update(source).digest("hex")}`).toBe(version.sha256);
      expect(source.byteLength).toBe(version.byteSize);
      expect(getStudioBg3dEnvironmentAssetByHash(version.sha256)).toBe(version);
      for (const key of [version.id, version.sha256, version.url]) {
        expect(resolveStudioBg3dEnvironmentUrl(key)).toBe(version.url);
        expect(resolveStudioBg3dEnvironmentUrl(key, { preferCc0Counterpart: true })).toBe(version.url);
      }
    }
    const bytes = new Uint8Array(readFileSync(publicAssetPath(current.url)));
    const validation = await validateStudioBg3dGlb(bytes, {
      declared: { byteSize: current.byteSize, sha256: current.sha256 },
      cumulative: { usedBytes: 0, maximumBytes: 64 * 1024 * 1024 },
      profile: "mobile",
      budgets: DEFAULT_STUDIO_BG3D_GLB_BUDGET_PROFILES,
      digest: async (input) => createHash("sha256").update(input).digest("hex"),
    });
    expect(validation).toMatchObject({ ok: true, metrics: { drawCalls: 4, textures: 6 } });
  });
});
