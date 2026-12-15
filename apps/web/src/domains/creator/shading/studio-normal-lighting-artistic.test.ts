import { describe, expect, it } from "vitest";

import { createStudioMultiLightSurfaceRecipe, parseStudioMultiLightSurfaceRecipe, renderStudioMultiLightSurfaceCpuOracle } from "../workspace/multi-light-surface-provider";
import { createNormalLightingLight, DEFAULT_NORMAL_LIGHTING, normalLightingNormalMap, normalLightingRecipe, normalLightingSource } from "./studio-normal-lighting";

import type { StudioImageDataLike } from "../filter/filters";
import type { NormalLightingLight, NormalLightingSettings } from "./studio-normal-lighting";

const image: StudioImageDataLike = { width: 2, height: 1, data: new Uint8ClampedArray([80, 120, 170, 255, 40, 60, 90, 127]) };
function settings(patch: Partial<NormalLightingLight>): NormalLightingSettings {
  return { ...DEFAULT_NORMAL_LIGHTING, ambient: 0, lights: [{ ...createNormalLightingLight("key"), color: "#ffffff", ...patch }] };
}
function render(value: NormalLightingSettings, normals?: StudioImageDataLike) {
  return renderStudioMultiLightSurfaceCpuOracle({
    recipe: normalLightingRecipe(value, image.width, image.height, Boolean(normals)), source: normalLightingSource(image),
    ...(normals ? { normalMap: normalLightingNormalMap(image, normals, value.convention) } : {}),
  }).image.data;
}
const legacy = [
  { kind: "directional", fingerprint: "sha256:fc71607a7b3408d6b585b82bdcf757ad664df0907d1838a37ebac0565c5d1b50", bytes: [7,172,173,61,194,240,58,62,85,229,169,62,0,0,128,63,161,192,183,60,205,229,51,61,140,217,172,61,255,254,254,62] },
  { kind: "point", fingerprint: "sha256:42acdef4c86ba69c40d941efb865df22308ef88df88796ffc8cfb02d2c5cde13", bytes: [168,106,146,61,223,223,30,62,161,239,146,62,0,0,128,63,240,127,197,60,238,197,64,61,70,252,183,61,255,254,254,62] },
  { kind: "spot", fingerprint: "sha256:746708d4b9502b7af77c628686f34b042927539f3f82c5eda049c3c16f22a881", bytes: [77,185,4,61,175,224,152,61,37,255,30,62,0,0,128,63,240,127,197,60,238,197,64,61,70,252,183,61,255,254,254,62] },
] as const;

describe("명시 선택 후면광·림광의 계산 계약", () => {
  it.each(legacy)("$kind 기본값과 옛 문서의 출력·fingerprint는 기존 고정 표본과 같다", ({ kind, fingerprint, bytes }) => {
    const { backlightStrength: _back, rimStrength: _rim, rimPower: _power, ...oldLight } = createNormalLightingLight("key");
    const oldSettings = { ...DEFAULT_NORMAL_LIGHTING, lights: [{ ...oldLight, kind }] };
    const neutral = { ...oldSettings, lights: [{ ...oldLight, kind, backlightStrength: 0, rimStrength: 0, rimPower: 16 }] };
    const recipe = normalLightingRecipe(oldSettings, 2, 1, false);
    expect(recipe.fingerprint).toBe(fingerprint);
    expect(normalLightingRecipe(neutral, 2, 1, false)).toEqual(recipe);
    expect(recipe.lights[0]).not.toHaveProperty("artistic");
    const stored = new DataView(new Uint8Array(bytes).buffer);
    expect([...render(oldSettings)]).toEqual(Array.from({ length: 8 }, (_, index) => stored.getFloat32(index * 4, true)));
    expect(render(neutral)).toEqual(render(oldSettings));
  });
  it.each(["directional", "point", "spot"] as const)("%s 뒤쪽 광원은 후면광을 켰을 때만 평면을 밝힌다", (kind) => {
    const off = settings({ kind, elevation: -90, height: -65, x: 50, y: 50, targetX: 50, targetY: 50, cone: 85 });
    const on = { ...off, lights: off.lights.map((light) => ({ ...light, backlightStrength: 1 })) };
    expect([...render(off)].filter((_, index) => index % 4 !== 3)).toEqual([0, 0, 0, 0, 0, 0]);
    const lit = render(on);
    expect(lit[0]).toBeGreaterThan(0);
    expect(lit[4]).toBeGreaterThan(0);
    expect([lit[3], lit[7]]).toEqual([1, Math.fround(127 / 255)]);
    expect(lit.every(Number.isFinite)).toBe(true);
  });
  it("림광은 평면보다 가장자리를 밝히고 집중도를 높이면 띠가 좁아진다", () => {
    const normals = { width: 2, height: 1, data: new Uint8ClampedArray([128, 128, 255, 255, 238, 128, 191, 255]) };
    const low = settings({ elevation: -90, rimStrength: 1, rimPower: 1 });
    const high = settings({ elevation: -90, rimStrength: 1, rimPower: 8 });
    const broad = render(low, normals), narrow = render(high, normals);
    expect(broad[0]).toBeLessThan(0.0001);
    expect(broad[4]).toBeGreaterThan(0.45);
    expect(narrow[4]).toBeGreaterThan(0);
    expect(narrow[4]).toBeLessThan(broad[4]);
    expect([broad[3], broad[7]]).toEqual([1, Math.fround(127 / 255)]);
  });
  it("효과·방향 변경은 recipe 식별에 들어가며 직렬화 왕복한다", () => {
    const off = normalLightingRecipe(settings({ elevation: -35 }), 2, 1, false);
    const on = normalLightingRecipe(settings({ elevation: -35, backlightStrength: 0.6, rimStrength: 0.8, rimPower: 5 }), 2, 1, false);
    expect(on.fingerprint).not.toBe(off.fingerprint);
    expect(on.lights[0]?.artistic).toEqual({ backlightStrength: Math.fround(0.6), rimStrength: Math.fround(0.8), rimPower: 5 });
    expect(parseStudioMultiLightSurfaceRecipe(JSON.stringify(on))).toEqual(on);
    expect(parseStudioMultiLightSurfaceRecipe({ ...on, lights: off.lights })).toBeNull();
  });
  it.each([
    { backlightStrength: -1, rimStrength: 1, rimPower: 4 },
    { backlightStrength: 0, rimStrength: 2.01, rimPower: 4 },
    { backlightStrength: 0, rimStrength: 1, rimPower: 0 },
    { backlightStrength: 0, rimStrength: 1, rimPower: Number.POSITIVE_INFINITY },
    { backlightStrength: 0, rimStrength: 1, rimPower: 4, unknown: true },
  ])("잘못된 효과 범위·추가 필드는 공급자가 거절한다", (artistic) => {
    const { kind: _kind, version: _version, colorContract: _color, alphaContract: _alpha, fingerprint: _fingerprint, ...recipe } = normalLightingRecipe(DEFAULT_NORMAL_LIGHTING, 2, 1, false);
    expect(createStudioMultiLightSurfaceRecipe({ ...recipe, lights: recipe.lights.map((light) => ({ ...light, artistic })) }).status).toBe("rejected");
  });
});
