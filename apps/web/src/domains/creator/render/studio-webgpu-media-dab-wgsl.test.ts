import { describe, expect, it } from "vitest";

import { studioBrushDynamicsSettingsForBrushId } from "../brush/studio-brush-dynamics";
import {
  profileStudioBrushMaterialDistinctness,
  studioBrushMaterialDistinctnessDistance,
} from "../brush/studio-brush-material-distinctness";

import {
  evaluateStudioWebGpuMediaDabModulation,
  resolveStudioEngineVNextMediaGpuCoverage,
  resolveStudioWebGpuMediaDabSpec,
  resolveStudioWebGpuMediaShaderFamily,
  STUDIO_WEBGPU_EXPANDED_MEDIA_FAMILIES,
  STUDIO_WEBGPU_MEDIA_DAB_SHADER,
  applyStudioWebGpuMediaDabs,
} from "./studio-webgpu-media-dab-wgsl";
import { planStudioGpuDabsWithMedia } from "./studio-webgpu-media-dab-plan";

describe("STUDIO_WEBGPU_MEDIA_DAB_SHADER upgraded art textures", () => {
  it("routes all six major media families to distinct shader mode codes and capabilities", () => {
    const sampleIds = [
      ["watercolor", "fluid", 1, "wgsl-fluid-compute"],
      ["oil--tube-extrude", "oil", 2, "wgsl-oil-bristle"],
      ["oil--knife-edge", "oil", 2, "wgsl-oil-bristle"],
      ["crayon--wax-scrape", "crayon", 3, "wgsl-dry-grain"],
      ["charcoal--vine-soft", "pencil", 4, "wgsl-dry-grain"],
      ["marker--soft-dynamic", "marker", 5, "wgsl-marker-felt"],
      ["airbrush", "airbrush", 6, "wgsl-airbrush-dither"],
    ] as const;

    for (const [brushId, family, modeCode, capability] of sampleIds) {
      expect(resolveStudioWebGpuMediaShaderFamily(brushId)).toBe(family);
      const spec = resolveStudioWebGpuMediaDabSpec(brushId);
      expect(spec?.shaderModeCode).toBe(modeCode);
      expect(resolveStudioEngineVNextMediaGpuCoverage(brushId)).toEqual({
        supportedOnWgsl: true,
        family,
        providerCapability: capability,
      });
    }
    expect(STUDIO_WEBGPU_EXPANDED_MEDIA_FAMILIES).toHaveLength(6);
    expect(STUDIO_WEBGPU_MEDIA_DAB_SHADER).toContain("fn fbm_2d");
    expect(STUDIO_WEBGPU_MEDIA_DAB_SHADER).toContain("mode == 5u");
    expect(STUDIO_WEBGPU_MEDIA_DAB_SHADER).toContain("mode == 6u");
    expect(STUDIO_WEBGPU_MEDIA_DAB_SHADER).toContain("ridge_slope");
    expect(STUDIO_WEBGPU_MEDIA_DAB_SHADER).toContain("graphite_sheen");
  });

  it("produces distinct texture statistics across all six media families with zero-alloc out reuse", () => {
    const ids = ["watercolor", "oil", "crayon", "pencil", "marker", "airbrush"] as const;
    const out = { coverageScale: 0, tintScale: 0 };
    const stats = ids.map((id) => {
      const spec = resolveStudioWebGpuMediaDabSpec(id)!;
      let sumCov = 0;
      let sumTint = 0;
      let sumCovSq = 0;
      const n = 64;
      for (let i = 0; i < n; i += 1) {
        const localX = ((i % 8) / 7) * 1.4 - 0.7;
        const localY = (Math.floor(i / 8) / 7) * 1.4 - 0.7;
        const res = evaluateStudioWebGpuMediaDabModulation(
          spec,
          localX,
          localY,
          i * 3.7,
          (i % 11) * 4.3,
          0.55,
          0.4,
          101,
          out,
        );
        expect(res).toBe(out);
        expect(Number.isFinite(res.coverageScale)).toBe(true);
        expect(Number.isFinite(res.tintScale)).toBe(true);
        sumCov += res.coverageScale;
        sumCovSq += res.coverageScale * res.coverageScale;
        sumTint += res.tintScale;
      }
      const meanCov = sumCov / n;
      const stdCov = Math.sqrt(Math.max(0, sumCovSq / n - meanCov * meanCov));
      return { id, meanCov, stdCov, meanTint: sumTint / n };
    });

    for (let i = 0; i < stats.length; i += 1) {
      for (let j = i + 1; j < stats.length; j += 1) {
        const a = stats[i]!;
        const b = stats[j]!;
        const diff = Math.abs(a.meanCov - b.meanCov) + Math.abs(a.stdCov - b.stdCov) + Math.abs(a.meanTint - b.meanTint);
        expect(diff, `${a.id} vs ${b.id}`).toBeGreaterThan(0.01);
      }
    }
  });

  it("keeps differentiated media brush variants distinctly separated in material space", () => {
    const profileBrush = (id: string) => {
      const dynamics = studioBrushDynamicsSettingsForBrushId(id);
      expect(dynamics, id).not.toBeNull();
      return profileStudioBrushMaterialDistinctness({
        catalogId: id,
        runtimeBrushId: id,
        defaultWidth: dynamics!.width.base,
        defaultOpacity: dynamics!.opacity.base,
        brushDynamics: dynamics,
        seed: 73,
      });
    };

    const groups = [
      ["watercolor", "inkwash-bleed-wash"],
      ["oil--tube-extrude", "oil--knife-edge", "acrylic--polymer-flat"],
      [
        "charcoal--vine-soft",
        "charcoal--compressed-edge",
        "crayon--wax-scrape",
        "chalk--klecks-powder",
        "pastel--cake-soft",
      ],
      ["marker--soft-dynamic", "sketchpad-soft-marker"],
    ];

    for (const group of groups) {
      const profiles = group.map(profileBrush);
      for (let i = 0; i < profiles.length; i += 1) {
        for (let j = i + 1; j < profiles.length; j += 1) {
          const left = profiles[i]!;
          const right = profiles[j]!;
          expect(left.behaviorFingerprint).not.toBe(right.behaviorFingerprint);
          expect(
            studioBrushMaterialDistinctnessDistance(left, right),
            `${left.catalogId} vs ${right.catalogId}`,
          ).toBeGreaterThan(0.05);
        }
      }
    }
  });

  it("modulates planned oil dabs and leaves unidentified strokes unchanged", () => {
    const base = {
      id: "media-stroke",
      points: [4, 4, 18, 10, 32, 8],
      color: "#336699",
      size: 12,
      opacity: 0.8,
    };
    const plain = planStudioGpuDabsWithMedia([base]);
    const oil = planStudioGpuDabsWithMedia([{ ...base, brushId: "oil-filbert" }]);
    expect(oil.dabs).toHaveLength(plain.dabs.length);
    expect(oil.dabs.some((dab, index) => (
      dab.alpha !== plain.dabs[index]!.alpha || dab.red !== plain.dabs[index]!.red
    ))).toBe(true);

    const untouched = applyStudioWebGpuMediaDabs(
      { dabs: plain.dabs.map((dab) => ({ ...dab })) },
      [{ brushId: undefined }],
    );
    expect(untouched.dabs.map((dab) => dab.alpha)).toEqual(plain.dabs.map((dab) => dab.alpha));
  });
});
