/**
 * 도장마다 다른 질감 깊이가 실제로 칠해지는지 보는 시험.
 *
 * 기준은 이미 검증된 예전 길이다: 깊이 배율이 적힌 도장은 «깊이를 미리 곱해 둔 고정 깊이 브러시»로 같은 도장을 칠한 것과
 * 자국이 완전히 같아야 한다. 팁 종류마다 렌더러 안의 길이 다르므로 길마다 같은 기준을 댄다.
 */
import { afterEach, describe, expect, it } from "vitest";

import { planStudioDynamicBrushCoverageMarks } from "../studio-dynamic-brush-coverage-renderer";
import { sha256HexPortable } from "../studio-sha256";
import {
  normalizeStudioBrushDynamicsSettings,
  STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V2,
  type StudioBrushDynamicsSettings,
  type StudioDynamicBrushDab,
} from "./studio-brush-dynamics";
import { hydrateStudioBrushR8GrainAsset, resetStudioBrushR8GrainRegistry } from "./studio-brush-r8-grain-runtime";
import { resolveStudioDynamicBrushMaterialIdentity } from "./studio-dry-media-dynamic-bridge";

import type { StudioBrushGrainSettings } from "./studio-brush-material-dynamics";
import type { StudioBrushR8TextureGrainSource } from "./studio-brush-r8-grain-asset-contract";
import type { StudioBrushTextureSettingsV1 } from "./studio-brush-texture-combine";

type MarkInput = Parameters<typeof planStudioDynamicBrushCoverageMarks>[0];

const SEED = 77, DEPTH = 0.8;
const PAPER = new Uint8Array([0, 64, 128, 255, 255, 128, 64, 0, 32, 96, 160, 224, 224, 160, 96, 32]);

function paperSource(): StudioBrushR8TextureGrainSource {
  return {
    kind: "r8-texture-v1",
    asset: {
      assetId: "paper.pen-depth.test",
      encodedSha256: `sha256:${"e".repeat(64)}`,
      decodedSha256: `sha256:${sha256HexPortable(PAPER)}`,
      byteLength: 137, mediaType: "image/png", width: 4, height: 4, channel: "luminance", encoding: "r8-unorm",
    },
  };
}

function dab(index: number, textureDepthScale?: number): StudioDynamicBrushDab {
  const x = 10 + index * 7;
  return {
    index, progress: index / 100, sourceX: x, sourceY: 20, x, y: 20, size: 18, opacity: 0.7, flow: 0.9, spacing: 7,
    scatter: 0, angle: index * 11, roundness: 0.8, ...(textureDepthScale === undefined ? {} : { textureDepthScale }),
  };
}

const CUSTOM_TIP = {
  alphaMapSize: 8,
  alphaMapBase64: Buffer.from(Uint8Array.from({ length: 64 }, (_, index) => (index % 3 === 0 ? 255 : (index * 37) % 200))).toString("base64"),
};

interface RenderPath {
  readonly settings: StudioBrushDynamicsSettings;
  readonly grain?: StudioBrushGrainSettings;
  readonly input?: Partial<MarkInput>;
  readonly paper?: boolean;
}

/** 렌더러 안의 질감 길마다 하나씩: 타원, 부드러운 팁, 표본 팁, 온전한 팁 그림, R8 종이, 굴러가는 결, 질감 타일, 지우개. */
const PATHS: Readonly<Record<string, RenderPath>> = {
  "타원 팁": { settings: { tip: { shape: "round", softness: 0 } } },
  "부드러운 팁": { settings: { tip: { shape: "soft", softness: 0.6 } } },
  "표본으로 찍는 팁": { settings: { tip: { shape: "bristle", alphaMapSize: 8 } } },
  "팁 그림 한 장": {
    settings: { depositPipeline: STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V2, tip: CUSTOM_TIP },
  },
  "굴러가는 결": { settings: { tip: { shape: "round", softness: 0 } }, grain: { movement: 0.6 } },
  "R8 종이": {
    settings: { depositPipeline: STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V2, tip: { shape: "hard", softness: 0, alphaMapSize: 8 } },
    paper: true,
  },
  "R8 종이에 지우개": {
    settings: { depositPipeline: STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V2, tip: { shape: "hard", softness: 0, alphaMapSize: 8 } },
    paper: true,
    input: { erasing: true },
  },
  "질감 타일": {
    settings: { tip: { shape: "hard", softness: 0 } },
    grain: { tile: { kind: "builtin", id: "pattern:noise" }, scale: 1 },
  },
  "질감 타일에 지우개": {
    settings: { tip: { shape: "hard", softness: 0 } },
    grain: { tile: { kind: "builtin", id: "pattern:noise" }, scale: 1 },
    input: { erasing: true },
  },
};

function brush(path: RenderPath, texture: StudioBrushTextureSettingsV1) {
  return normalizeStudioBrushDynamicsSettings({
    ...path.settings,
    seed: SEED,
    taper: { enabled: false },
    grain: {
      amount: 0.9, scale: 5, contrast: 0.5, seed: 9, space: "canvas-fixed",
      ...path.grain, ...(path.paper ? { source: paperSource() } : {}), texture,
    },
  });
}

function marksOf(path: RenderPath, texture: StudioBrushTextureSettingsV1, dabs: readonly StudioDynamicBrushDab[], input: Partial<MarkInput> = {}) {
  if (path.paper) expect(hydrateStudioBrushR8GrainAsset(paperSource(), PAPER).status).toBe("ready");
  const planned = planStudioDynamicBrushCoverageMarks({
    dabVariations: [dabs], dynamics: brush(path, texture), dynamicSeed: SEED, stroke: "#334455",
    stampGrid: 5, markBudget: 50_000, strokeOrigins: [{ x: 10, y: 20 }], ...path.input, ...input,
  });
  if (!planned.ok) throw new Error(planned.reason);
  return planned.marks.map((mark) => ({
    ...mark,
    texture: mark.texture?.kind === "alpha-map" ? [...mark.texture.alphaMap.alphas] : mark.texture?.kind,
  }));
}

const live = (mode: string): StudioBrushTextureSettingsV1 =>
  ({ mode, depth: DEPTH, invertForEraser: true, depthControl: { source: "pressure", perDab: true } });
const fixed = (mode: string, scale: number): StudioBrushTextureSettingsV1 =>
  ({ mode, depth: DEPTH * scale, invertForEraser: true });

afterEach(() => resetStudioBrushR8GrainRegistry());

describe.each(Object.entries(PATHS))("%s", (_name, path) => {
  it.each(["multiply", "height", "subtract"])("%s: 도장마다 그 도장의 깊이로 칠한다", (mode) => {
    const scales = [0.1, 0.9, 0.35, 0, 1, 0.35];
    const painted = marksOf(path, live(mode), scales.map((scale, index) => dab(index, scale)));
    const expected = scales.flatMap((scale, index) => marksOf(path, fixed(mode, scale), [dab(index)]));
    expect(painted.length).toBeGreaterThan(0);
    expect(painted).toEqual(expected);
    if (path.grain?.tile) expect(painted.every((mark) => Array.isArray(mark.texture))).toBe(true);
    // 깊이가 다르면 자국도 다르다(기준이 늘 같은 그림이면 위 비교가 뜻이 없다).
    expect(marksOf(path, live(mode), [dab(0, 0.1)])).not.toEqual(marksOf(path, live(mode), [dab(0, 0.9)]));
  });

  it("배율이 없는 도장은 앞 도장의 깊이를 물려받지 않고 설정의 깊이로 칠한다", () => {
    const dabs = [dab(0, 0.2), dab(1), dab(2, 0.6)];
    expect(marksOf(path, live("height"), dabs)).toEqual([
      ...marksOf(path, fixed("height", 0.2), [dab(0)]),
      ...marksOf(path, fixed("height", 1), [dab(1)]),
      ...marksOf(path, fixed("height", 0.6), [dab(2)]),
    ]);
  });

  it("표시가 없는 예전 컨트롤은 도장에 값이 적혀 있어도 그림이 그대로다", () => {
    const old: StudioBrushTextureSettingsV1 = { mode: "height", depth: DEPTH, invertForEraser: true, depthControl: { source: "pressure" } };
    expect(marksOf(path, old, [dab(0, 0.1), dab(1, 0.9)])).toEqual(marksOf(path, fixed("height", 1), [dab(0), dab(1)]));
  });
});

describe("재료 정체성이 있는 브러시", () => {
  const path: RenderPath = { settings: { depositPipeline: STUDIO_DYNAMIC_BRUSH_DEPOSIT_PIPELINE_CAUSAL_V2, tip: CUSTOM_TIP } };
  const identityOf = (brushId: string) => {
    const identity = resolveStudioDynamicBrushMaterialIdentity(brushId);
    if (!identity) throw new Error(`${brushId}의 재료 정체성을 찾지 못했습니다.`);
    return identity;
  };

  it("목탄 가루 다발도 도장의 깊이로 칠한다", () => {
    const input = { materialIdentity: identityOf("charcoal") };
    const dabs = Array.from({ length: 12 }, (_, index) => dab(index, 0.3));
    const plain = dabs.map(({ textureDepthScale: _scale, ...rest }) => rest);
    const painted = marksOf(path, live("multiply"), dabs, input);
    expect(painted.length).toBeGreaterThan(0);
    expect(painted).toEqual(marksOf(path, fixed("multiply", 0.3), plain, input));
    expect(painted).not.toEqual(marksOf(path, live("multiply"), plain, input));
  });

  it("흩뿌림 브러시가 시작점에 덧찍는 도장은 마지막이 아니라 첫 도장의 깊이를 쓴다", () => {
    const input = { materialIdentity: identityOf("splatter") };
    // 결이 1로 꽉 찬 자리에서는 깊이가 달라도 자국이 같으므로, 깊이를 타는 자리의 도장을 쓴다.
    const start = { ...dab(0), sourceX: 13, sourceY: 24, x: 13, y: 24 };
    const anchorOf = (scale: number) => {
      const marks = marksOf(path, fixed("multiply", scale), [start], input);
      expect(marks).toHaveLength(2);
      return marks[1];
    };
    expect(anchorOf(0.1)).not.toEqual(anchorOf(1));
    const painted = marksOf(path, live("multiply"), [{ ...start, textureDepthScale: 0.1 }, dab(1, 1)], input);
    expect(painted).toHaveLength(3);
    expect(painted[2]).toEqual(anchorOf(0.1));
  });
});
