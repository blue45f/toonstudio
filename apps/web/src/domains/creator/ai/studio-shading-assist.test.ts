import { describe, expect, it } from "vitest";

import {
  DEFAULT_SHADING_ASSIST_OPTIONS,
  buildStudioShadingAssistDraft,
  computeOpaqueSilhouetteDistanceField,
  normalizeShadingAssistOptions,
  shadingAssistLightVector,
} from "../studio-shading-assist";

import type { StudioImageDataLike } from "../studio-filters";

function makeImage(width: number, height: number, fill: number[]): StudioImageDataLike {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i += 1) data.set(fill, i * 4);
  return { data, width, height };
}

function maskAlphaAt(img: StudioImageDataLike, x: number, y: number): number {
  return img.data[(y * img.width + x) * 4 + 3]!;
}

describe("normalizeShadingAssistOptions", () => {
  it("기본값은 왼쪽 위 광원·2단 음영", () => {
    expect(normalizeShadingAssistOptions()).toEqual(DEFAULT_SHADING_ASSIST_OPTIONS);
    expect(DEFAULT_SHADING_ASSIST_OPTIONS.azimuthDeg).toBe(315);
    expect(DEFAULT_SHADING_ASSIST_OPTIONS.toneSteps).toBe(2);
  });

  it("범위를 벗어난 값은 클램프하고 방위각은 360으로 나눈 나머지로 만든다", () => {
    const opts = normalizeShadingAssistOptions({ strength: 250, coverage: -5, azimuthDeg: 450 });
    expect(opts.strength).toBe(100);
    expect(opts.coverage).toBe(0);
    expect(opts.azimuthDeg).toBe(90);
  });
});

describe("shadingAssistLightVector", () => {
  it("0°는 위, 90°는 오른쪽을 가리킨다(화면 공간)", () => {
    expect(shadingAssistLightVector(0)).toEqual([0, -1]);
    const [dx, dy] = shadingAssistLightVector(90);
    expect(dx).toBeCloseTo(1, 6);
    expect(dy).toBeCloseTo(0, 6);
  });
});

describe("buildStudioShadingAssistDraft", () => {
  it("왼쪽 광원이면 오른쪽 끝에 음영이 걸리고 왼쪽 끝은 걸리지 않는다", () => {
    const source = makeImage(8, 1, [200, 180, 160, 255]);
    const draft = buildStudioShadingAssistDraft(source, {
      azimuthDeg: 270,
      strength: 100,
      coverage: 50,
      softness: 0,
      toneSteps: 0,
    });
    expect(draft.status).toBe("created");
    if (draft.status !== "created") return;
    expect(maskAlphaAt(draft.mask, 0, 0)).toBe(0);
    expect(maskAlphaAt(draft.mask, 7, 0)).toBeGreaterThan(0);
    expect(draft.opaquePixelCount).toBe(8);
    expect(draft.coverageRatio).toBeGreaterThan(0);
    expect(draft.coverageRatio).toBeLessThanOrEqual(1);
  });

  it("위쪽 광원이면 아래쪽 행에 음영이 걸린다", () => {
    const source = makeImage(1, 8, [200, 180, 160, 255]);
    const draft = buildStudioShadingAssistDraft(source, {
      azimuthDeg: 0,
      strength: 100,
      coverage: 50,
      softness: 0,
      toneSteps: 0,
    });
    expect(draft.status).toBe("created");
    if (draft.status !== "created") return;
    expect(maskAlphaAt(draft.mask, 0, 0)).toBe(0);
    expect(maskAlphaAt(draft.mask, 0, 7)).toBeGreaterThan(0);
  });

  it("2단 음영에서는 마스크 알파가 0 또는 최대값만 나온다", () => {
    const source = makeImage(16, 1, [200, 180, 160, 255]);
    const draft = buildStudioShadingAssistDraft(source, {
      azimuthDeg: 270,
      strength: 80,
      toneSteps: 2,
    });
    expect(draft.status).toBe("created");
    if (draft.status !== "created") return;
    const alphas = new Set<number>();
    for (let x = 0; x < 16; x += 1) alphas.add(maskAlphaAt(draft.mask, x, 0));
    const max = Math.round(0.8 * 255);
    for (const a of alphas) expect(a === 0 || a === max).toBe(true);
  });

  it("투명 픽셀은 마스크 알파 0이고 미리보기에서도 원본 그대로다", () => {
    const source = makeImage(4, 1, [200, 180, 160, 255]);
    source.data[3] = 0; // 첫 픽셀 투명
    const draft = buildStudioShadingAssistDraft(source, { azimuthDeg: 270 });
    expect(draft.status).toBe("created");
    if (draft.status !== "created") return;
    expect(maskAlphaAt(draft.mask, 0, 0)).toBe(0);
    expect(Array.from(draft.preview.data.slice(0, 4))).toEqual([200, 180, 160, 0]);
    expect(draft.opaquePixelCount).toBe(3);
  });

  it("입력을 변형하지 않는다", () => {
    const source = makeImage(4, 4, [120, 130, 140, 255]);
    const before = Array.from(source.data);
    buildStudioShadingAssistDraft(source, { azimuthDeg: 90 });
    expect(Array.from(source.data)).toEqual(before);
  });

  it("전부 투명하면 no-opaque-pixels로 거부한다", () => {
    const draft = buildStudioShadingAssistDraft(makeImage(2, 2, [0, 0, 0, 0]));
    expect(draft.status).toBe("refused");
    if (draft.status === "refused") expect(draft.reason).toBe("no-opaque-pixels");
  });

  it("깨진 소스는 invalid-source로 거부한다", () => {
    const draft = buildStudioShadingAssistDraft({ data: new Uint8ClampedArray(4), width: 0, height: 0 });
    expect(draft.status).toBe("refused");
    if (draft.status === "refused") expect(draft.reason).toBe("invalid-source");
  });

  it("실루엣 거리 기반 3D 구면 볼륨·림라이트·곱하기(multiply)/선형 번(linear-burn) 합성을 지원한다", () => {
    const source = makeImage(8, 8, [220, 180, 150, 255]);
    const dist = computeOpaqueSilhouetteDistanceField(source.data, 8, 8);
    expect(dist[0]).toBe(1);
    expect(dist[3 * 8 + 3]).toBeGreaterThan(2);

    const normalDraft = buildStudioShadingAssistDraft(source, {
      azimuthDeg: 270,
      strength: 80,
      blendMode: "normal",
    });
    const multiplyDraft = buildStudioShadingAssistDraft(source, {
      azimuthDeg: 270,
      strength: 80,
      blendMode: "multiply",
      shadingModel: "spherical-volume",
      rimLightStrength: 75,
      rimLightWidthPx: 2,
    });
    expect(normalDraft.status).toBe("created");
    expect(multiplyDraft.status).toBe("created");
    if (normalDraft.status !== "created" || multiplyDraft.status !== "created") return;

    expect(multiplyDraft.rimLightPixelCount).toBeGreaterThan(0);
    // 왼쪽 광원 쪽 외곽(x=0, y=3)은 림라이트로 원본(220)보다 밝아진다
    expect(multiplyDraft.preview.data[(3 * 8 + 0) * 4]!).toBeGreaterThan(220);
    // 오른쪽 그림자 쪽(x=7, y=3)은 multiply 블렌드로 normal 합성보다 더 깊고 진한 음영을 만든다
    expect(multiplyDraft.preview.data[(3 * 8 + 7) * 4]!).toBeLessThan(
      normalDraft.preview.data[(3 * 8 + 7) * 4]!,
    );
  });
});

function fnv(bytes: Uint8ClampedArray): string {
  let hash = 0x811c9dc5;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return hash.toString(16).padStart(8, "0");
}

function regressionFixture(): StudioImageDataLike {
  const width = 12;
  const height = 10;
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const inDisc = Math.hypot(x - 4.5, y - 4.5) <= 4;
      const inBar = x >= 6 && x <= 10 && y >= 3 && y <= 8;
      if (inDisc || inBar) data.set([(x * 23) % 256, (y * 37) % 256, 180, inBar && !inDisc ? 200 : 255], (y * width + x) * 4);
    }
  }
  return { data, width, height };
}

describe("buildStudioShadingAssistDraft — 빛 레이어(REA 9회차)", () => {
  it("평면·실루엣에서 빛 레이어를 켜면 실루엣 림이 미리보기 대신 빛 버퍼로 간다", () => {
    const source = makeImage(8, 8, [220, 180, 150, 255]);
    const options = { azimuthDeg: 270, strength: 80, blendMode: "multiply" as const, shadingModel: "spherical-volume" as const, rimLightStrength: 75, rimLightWidthPx: 2 };
    const layered = buildStudioShadingAssistDraft(source, { ...options, lightLayer: true });
    if (layered.status !== "created" || !layered.light) throw new Error("빛 버퍼 없음");
    expect(layered.preview.data[(3 * 8 + 0) * 4]).toBe(220);
    expect(maskAlphaAt(layered.light, 0, 3)).toBeGreaterThan(0);
    expect(maskAlphaAt(layered.light, 7, 3)).toBe(0);
  });

  it("빛 레이어를 끄면 REA 9 이전 엔진과 바이트까지 같은 결과다(회귀)", () => {
    // 기대 해시는 바꾸기 전 엔진(git 9ec301e0의 studio-shading-assist.ts)으로 같은 입력을 돌려 얻었다.
    const silhouette = buildStudioShadingAssistDraft(regressionFixture(), {
      shadingModel: "spherical-volume", rimLightStrength: 60, rimLightWidthPx: 3, blendMode: "multiply", coverage: 55, softness: 30, toneSteps: 3, azimuthDeg: 300,
    });
    const linear = buildStudioShadingAssistDraft(regressionFixture(), {
      shadingModel: "linear", blendMode: "linear-burn", strength: 70, coverage: 40, softness: 10, toneSteps: 0, azimuthDeg: 135, rimLightStrength: 25,
    });
    if (silhouette.status !== "created" || linear.status !== "created") throw new Error("초안 없음");
    expect([fnv(silhouette.mask.data), fnv(silhouette.preview.data), silhouette.shadedPixelCount, silhouette.rimLightPixelCount]).toEqual(["e608a5af", "84065b39", 36, 32]);
    expect([fnv(linear.mask.data), fnv(linear.preview.data), linear.shadedPixelCount, linear.rimLightPixelCount]).toEqual(["e10084dd", "84c1c87f", 29, 31]);
    expect(silhouette.light).toBeUndefined();
  });

  it("옵션 정규화가 빛 레이어를 통과시킨다", () => {
    expect(normalizeShadingAssistOptions({ lightLayer: true }).lightLayer).toBe(true);
    expect(normalizeShadingAssistOptions({ lightLayer: false }).lightLayer).toBeUndefined();
  });
});
