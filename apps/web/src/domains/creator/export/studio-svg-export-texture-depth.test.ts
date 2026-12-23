// @vitest-environment node
/**
 * SVG 내보내기도 도장마다 다른 질감 깊이를 화면과 같은 값으로 쓰는지 보는 시험. 필압이 일정한 획은 «깊이를 미리 곱해 둔 고정 깊이
 * 브러시»로 그은 획과 글자까지 같아야 하고, R8 종이는 화면용 자국 계획과 표본이 같아야 한다.
 */
import { afterEach, describe, expect, it } from "vitest";

import {
  normalizeStudioBrushDynamicsSettings,
  STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V2,
  studioBrushDynamicsPresetSettings,
  type StudioBrushDynamicsSettings,
  type StudioDynamicBrushDab,
} from "../brush/studio-brush-dynamics";
import { hydrateStudioBrushR8GrainAsset, resetStudioBrushR8GrainRegistry } from "../brush/studio-brush-r8-grain-runtime";
import { planStudioDynamicBrushCoverageMarks } from "../studio-dynamic-brush-coverage-renderer";
import { sha256HexPortable } from "../studio-sha256";

import { exportPageToSvg, type SvgExportEl } from "./studio-svg-export";
import { visitStudioSvgR8StreamingCoverage } from "./studio-svg-r8-streaming-export";

import type { StudioBrushR8TextureGrainSource } from "../brush/studio-brush-r8-grain-asset-contract";
import type { StudioBrushTextureSettingsV1 } from "../brush/studio-brush-texture-combine";

const DEPTH = 0.8;
const { depositPipeline: _pipeline, ...WHOLE_STROKE_PRESET } = studioBrushDynamicsPresetSettings("ink-particle");
const CAUSAL_PRESET = studioBrushDynamicsPresetSettings("ink-particle");

const live: StudioBrushTextureSettingsV1 = { mode: "multiply", depth: DEPTH, depthControl: { source: "pressure", perDab: true } };
const fixed = (scale: number): StudioBrushTextureSettingsV1 => ({ mode: "multiply", depth: DEPTH * scale });

function svgOf(preset: StudioBrushDynamicsSettings, texture: StudioBrushTextureSettingsV1, pressures: number[]): string {
  const element: SvgExportEl = {
    id: "pen-depth", type: "draw", kind: "freehand", brush: "ink-particle", points: [10, 20, 60, 24, 120, 22], pressures,
    stroke: "#102030", strokeWidth: 10,
    brushDynamics: normalizeStudioBrushDynamicsSettings({
      ...preset, taper: { enabled: false }, grain: { amount: 0.9, scale: 5, contrast: 0.5, seed: 9, texture },
    }),
  };
  const { svg } = exportPageToSvg({ width: 200, height: 60, bg: "#ffffff", elements: [element] });
  expect(svg.match(/opacity="/g)?.length ?? 0).toBeGreaterThan(3);
  return svg;
}

describe.each([
  ["전체 획 계획으로 내보내는 브러시", WHOLE_STROKE_PRESET],
  ["그리는 중과 같은 적층 계획으로 내보내는 브러시", CAUSAL_PRESET],
] as const)("%s", (_name, preset) => {
  it("일정한 필압의 획은 그 필압만큼 얕게 고정한 브러시와 글자까지 같다", () => {
    expect(svgOf(preset, live, [0.25, 0.25, 0.25])).toBe(svgOf(preset, fixed(0.25), [0.25, 0.25, 0.25]));
    expect(svgOf(preset, live, [0.25, 0.25, 0.25])).not.toBe(svgOf(preset, fixed(1), [0.25, 0.25, 0.25]));
  });

  it("필압이 바뀌는 획은 어느 고정 깊이와도 다르고, 표시가 없는 예전 설정은 고정 깊이 그대로다", () => {
    const rising = [0.1, 0.5, 1];
    const painted = svgOf(preset, live, rising);
    for (const scale of [0.1, 0.5, 1]) expect(painted).not.toBe(svgOf(preset, fixed(scale), rising));
    expect(svgOf(preset, { mode: "multiply", depth: DEPTH, depthControl: { source: "pressure" } }, rising))
      .toBe(svgOf(preset, fixed(1), rising));
  });
});

describe("R8 종이로 내보내는 브러시", () => {
  const paper = new Uint8Array([0, 64, 128, 255, 255, 128, 64, 0, 32, 96, 160, 224, 224, 160, 96, 32]);
  const source: StudioBrushR8TextureGrainSource = {
    kind: "r8-texture-v1",
    asset: {
      assetId: "paper.svg-pen-depth.test", encodedSha256: `sha256:${"e".repeat(64)}`,
      decodedSha256: `sha256:${sha256HexPortable(paper)}`, byteLength: 137, mediaType: "image/png",
      width: 4, height: 4, channel: "luminance", encoding: "r8-unorm",
    },
  };

  afterEach(() => resetStudioBrushR8GrainRegistry());

  it("도장마다 화면용 자국 계획과 같은 종이 표본을 낸다", () => {
    expect(hydrateStudioBrushR8GrainAsset(source, paper).status).toBe("ready");
    const dynamics = normalizeStudioBrushDynamicsSettings({
      depositPipeline: STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V2, seed: 71,
      tip: { shape: "hard", softness: 0, alphaMapSize: 8 },
      tipLayers: [{ tip: { shape: "soft", softness: 0.5, alphaMapSize: 8 }, sizeRatio: 0.6, opacity: 0.7 }],
      grain: { amount: 0.8, scale: 24, contrast: 0.55, seed: 17, source, texture: live }, taper: { enabled: false },
    });
    const dabs: StudioDynamicBrushDab[] = [0.1, 0.9, undefined, 0.4].map((textureDepthScale, index) => ({
      index, progress: index / 4, sourceX: 10 + index * 5, sourceY: 20, x: 10 + index * 5, y: 20, size: 16, opacity: 0.5,
      flow: 0.6, spacing: 5, scatter: 0, angle: index * 9, roundness: 0.72, ...(textureDepthScale === undefined ? {} : { textureDepthScale }),
    }));
    const shared = { dabVariations: [dabs], dynamics, dynamicSeed: 91, stroke: "#335577", markBudget: 64 };
    const retained = planStudioDynamicBrushCoverageMarks({ ...shared, stampGrid: 3 });
    if (!retained.ok) throw new Error(retained.reason);
    const streamed: number[][] = [];
    const result = visitStudioSvgR8StreamingCoverage(shared, (mark) => {
      streamed.push([...mark.texture.alphaMap.alphas]);
      return true;
    });
    expect(result.ok).toBe(true);
    expect(streamed.length).toBeGreaterThan(dabs.length);
    expect(streamed).toEqual(retained.marks.map((mark) => [...(mark.texture?.alphaMap.alphas ?? [])]));
  });
});
