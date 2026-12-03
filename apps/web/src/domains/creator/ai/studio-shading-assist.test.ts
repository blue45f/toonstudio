import { describe, expect, it } from "vitest";

import {
  DEFAULT_SHADING_ASSIST_OPTIONS,
  buildStudioShadingAssistDraft,
  computeOpaqueSilhouetteDistanceField,
  normalizeShadingAssistOptions,
  sampleStudioShadingLineWalls,
  shadingAssistLightVector,
  type StudioShadingNormalField,
} from "../studio-shading-assist";
import { countStudioShadingLineParts } from "../shading/studio-shading-lineart-barrier";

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

/** 반지름 r 구의 앞면 법선 필드(Y 위). 구 밖은 (0, 0, 1). */
function sphereField(size: number, radius: number): StudioShadingNormalField {
  const normals = new Float32Array(size * size * 3);
  const center = (size - 1) / 2;
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const nx = (x - center) / radius;
      const ny = (center - y) / radius;
      const inside = nx * nx + ny * ny < 1;
      normals.set(inside ? [nx, ny, Math.sqrt(1 - nx * nx - ny * ny)] : [0, 0, 1], (y * size + x) * 3);
    }
  }
  return { width: size, height: size, normals };
}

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

describe("buildStudioShadingAssistDraft — AI 입체(depth)·빛 레이어(REA 9회차)", () => {
  it("형태 필드가 없으면 depth 모델은 geometry-required로 거절한다", () => {
    const draft = buildStudioShadingAssistDraft(makeImage(4, 4, [200, 180, 160, 255]), { shadingModel: "depth" });
    expect(draft.status).toBe("refused");
    if (draft.status === "refused") expect(draft.reason).toBe("geometry-required");
  });

  it("구 법선에서 경계 50·부드러움 0이면 명암 경계가 N·L = 0에 놓이고 광원 반대쪽만 그림자다", () => {
    const size = 33;
    const source = makeImage(size, size, [200, 180, 160, 255]);
    const field = sphereField(size, 15);
    // 오른쪽(90°) 낮은 광원(고도 0): N·L = nx라 경계는 세로 지름이다.
    const draft = buildStudioShadingAssistDraft(source, {
      shadingModel: "depth", azimuthDeg: 90, elevationDeg: 0, coverage: 50, softness: 0, toneSteps: 0, strength: 100,
    }, field);
    expect(draft.status).toBe("created");
    if (draft.status !== "created") return;
    expect(maskAlphaAt(draft.mask, 16 + 6, 16)).toBe(0);
    expect(maskAlphaAt(draft.mask, 16 - 6, 16)).toBe(255);
    // 위쪽(0°) 광원이면 아래(화면 y가 큰 쪽)가 그림자다(Y 위 규약).
    const fromTop = buildStudioShadingAssistDraft(source, {
      shadingModel: "depth", azimuthDeg: 0, elevationDeg: 0, coverage: 50, softness: 0, toneSteps: 0, strength: 100,
    }, field);
    if (fromTop.status !== "created") throw new Error("초안 없음");
    expect(maskAlphaAt(fromTop.mask, 16, 16 - 6)).toBe(0);
    expect(maskAlphaAt(fromTop.mask, 16, 16 + 6)).toBe(255);
  });

  it("셀 단차를 지키고 투명 픽셀은 그대로이며, 원본과 필드 크기가 달라도 같은 위치를 읽는다", () => {
    const size = 33;
    const source = makeImage(size * 2, size * 2, [200, 180, 160, 255]);
    source.data[3] = 0;
    const draft = buildStudioShadingAssistDraft(source, {
      shadingModel: "depth", azimuthDeg: 90, elevationDeg: 0, toneSteps: 3, strength: 90,
    }, sphereField(size, 15));
    if (draft.status !== "created") throw new Error("초안 없음");
    const levels = new Set<number>();
    for (let index = 0; index < size * size * 4; index += 1) levels.add(draft.mask.data[index * 4 + 3] ?? 0);
    for (const level of levels) expect([0, Math.round(0.5 * 0.9 * 255), Math.round(0.9 * 255)]).toContain(level);
    expect(maskAlphaAt(draft.mask, 0, 0)).toBe(0);
    expect(Array.from(draft.preview.data.slice(0, 4))).toEqual([200, 180, 160, 0]);
    expect(maskAlphaAt(draft.mask, 66 - 12, 33)).toBe(0);
    expect(maskAlphaAt(draft.mask, 12, 33)).toBeGreaterThan(0);
  });

  it("빛 레이어를 켜면 림·하이라이트는 빛 버퍼에만 있고 미리보기는 그림자만 합성한다", () => {
    const size = 33;
    const source = makeImage(size, size, [200, 180, 160, 255]);
    const options = {
      shadingModel: "depth" as const, azimuthDeg: 315, elevationDeg: 40, rimLightStrength: 80, rimLightWidthPx: 6,
      lightStrength: 100, rimLightColor: [250, 240, 200] as const,
    };
    const withLight = buildStudioShadingAssistDraft(source, { ...options, lightLayer: true }, sphereField(size, 15));
    const withoutLight = buildStudioShadingAssistDraft(source, options, sphereField(size, 15));
    if (withLight.status !== "created" || withoutLight.status !== "created") throw new Error("초안 없음");
    expect(withLight.light).toBeDefined();
    expect(withoutLight.light).toBeUndefined();
    expect(Array.from(withLight.preview.data)).toEqual(Array.from(withoutLight.preview.data));
    expect(withLight.rimLightPixelCount).toBeGreaterThan(0);
    // 왼쪽 위 가장자리(광원 쪽)에 빛, 오른쪽 아래(반대쪽)에는 빛이 없다.
    const light = withLight.light;
    if (!light) throw new Error("빛 버퍼 없음");
    expect(maskAlphaAt(light, 16 - 9, 16 - 9)).toBeGreaterThan(0);
    expect(maskAlphaAt(light, 16 + 9, 16 + 9)).toBe(0);
    expect(Array.from(light.data.slice(((16 - 9) * size + (16 - 9)) * 4, ((16 - 9) * size + (16 - 9)) * 4 + 3))).toEqual([250, 240, 200]);
  });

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

  it("옵션 정규화가 depth·빛 레이어·빛 세기·고도를 통과시키고 자른다", () => {
    const opts = normalizeShadingAssistOptions({ shadingModel: "depth", lightLayer: true, lightStrength: 140, elevationDeg: 120 });
    expect([opts.shadingModel, opts.lightLayer, opts.lightStrength, opts.elevationDeg]).toEqual(["depth", true, 100, 85]);
    expect(normalizeShadingAssistOptions({ lightLayer: false }).lightLayer).toBeUndefined();
  });
});

describe("buildStudioShadingAssistDraft — 실루엣 선 벽(REA 10회차)", () => {
  /** 가로 띠 둘이 붙은 한 덩어리(같은 색). 선 벽은 그 사이 한 줄이다(벽 해상도는 원본의 절반). */
  function stackedBands(): { source: StudioImageDataLike; walls: { data: Uint8Array; width: number; height: number } } {
    const source = makeImage(24, 20, [120, 140, 200, 255]);
    const walls = { data: new Uint8Array(12 * 10), width: 12, height: 10 };
    for (let x = 0; x < 12; x += 1) walls.data[5 * 12 + x] = 1;
    return { source, walls };
  }
  const options = { shadingModel: "spherical-volume", azimuthDeg: 0, coverage: 55, softness: 20, toneSteps: 0, rimLightStrength: 40, blendMode: "multiply" } as const;

  it("선 벽이 없거나 세기가 0이면 지금과 바이트까지 같고 입력은 그대로다", () => {
    const { source, walls } = stackedBands();
    const before = new Uint8ClampedArray(source.data);
    const plain = buildStudioShadingAssistDraft(source, options);
    const zero = buildStudioShadingAssistDraft(source, options, null, { ...walls, strength: 0 });
    const flat = buildStudioShadingAssistDraft(source, { ...options, shadingModel: "linear" }, null, walls);
    const flatPlain = buildStudioShadingAssistDraft(source, { ...options, shadingModel: "linear" });
    if (plain.status !== "created" || zero.status !== "created" || flat.status !== "created" || flatPlain.status !== "created") throw new Error("초안 없음");
    expect(fnv(zero.mask.data)).toBe(fnv(plain.mask.data));
    expect(fnv(zero.preview.data)).toBe(fnv(plain.preview.data));
    expect(fnv(flat.mask.data)).toBe(fnv(flatPlain.mask.data));
    buildStudioShadingAssistDraft(source, options, null, walls);
    expect(source.data).toEqual(before);
  });

  it("선 벽이 있으면 벽 양쪽 부위가 각각 들려 위쪽 부위 아래 가장자리에도 그림자가 생긴다", () => {
    const { source, walls } = stackedBands();
    const plain = buildStudioShadingAssistDraft(source, options);
    const parts = buildStudioShadingAssistDraft(source, options, null, walls);
    if (plain.status !== "created" || parts.status !== "created") throw new Error("초안 없음");
    // 위쪽 광원: 위 부위의 아래 가장자리(벽 바로 위, y=9)가 벽 없을 때보다 더 어둡다.
    expect(maskAlphaAt(parts.mask, 12, 9)).toBeGreaterThan(maskAlphaAt(plain.mask, 12, 9));
    expect(fnv(parts.mask.data)).not.toBe(fnv(plain.mask.data));
  });

  it("부위 나누기 세기 β가 0에서 첫 칸(0.01)으로 움직여도 그림자·림이 뛰지 않는다(β에 연속)", () => {
    const { source, walls } = stackedBands();
    const lit = { ...options, rimLightStrength: 60, lightLayer: true } as const;
    const zero = buildStudioShadingAssistDraft(source, lit, null, { ...walls, strength: 0 });
    const first = buildStudioShadingAssistDraft(source, lit, null, { ...walls, strength: 0.01 });
    const full = buildStudioShadingAssistDraft(source, lit, null, { ...walls, strength: 1 });
    if (zero.status !== "created" || first.status !== "created" || full.status !== "created" || !zero.light || !first.light || !full.light) throw new Error("초안 없음");
    const maxDiff = (a: Uint8ClampedArray, b: Uint8ClampedArray) => a.reduce((max, value, index) => Math.max(max, Math.abs(value - (b[index] ?? 0))), 0);
    expect(maxDiff(first.light.data, zero.light.data)).toBeLessThanOrEqual(8);
    expect(maxDiff(first.mask.data, zero.mask.data)).toBeLessThanOrEqual(8);
    // β = 1에서는 부위 테두리 림이 실제로 달라진다(섞기가 아무 일도 안 하는 것이 아니다).
    expect(maxDiff(full.light.data, zero.light.data)).toBeGreaterThan(8);
  });
});

describe("sampleStudioShadingLineWalls — 미리보기·커밋 같은 벽", () => {
  it("1024에서 320으로 줄여도 2px 사선 벽이 끊기지 않아 부위가 합쳐지지 않는다(최대 풀링)", () => {
    const size = 1024;
    const data = new Uint8Array(size * size);
    for (let y = 0; y < size; y += 1) for (let t = 0; t < 2; t += 1) data[y * size + 200 + Math.floor(0.3 * y) + t] = 1;
    const work = { data, width: size, height: size };
    expect(countStudioShadingLineParts(new Uint8Array(size * size).fill(1), data, size, size, 100)).toBe(2);
    const preview = sampleStudioShadingLineWalls(work, 320, 320);
    if (!preview) throw new Error("표본 없음");
    expect(countStudioShadingLineParts(new Uint8Array(320 * 320).fill(1), preview, 320, 320, 10)).toBe(2);
  });

  it("같은 크기면 그대로이고, 키울 때는 가장 가까운 표본이다", () => {
    const walls = { data: Uint8Array.from([1, 0, 0, 1]), width: 2, height: 2 };
    expect(Array.from(sampleStudioShadingLineWalls(walls, 2, 2) ?? [])).toEqual([1, 0, 0, 1]);
    expect(Array.from(sampleStudioShadingLineWalls(walls, 4, 2) ?? [])).toEqual([1, 1, 0, 0, 0, 0, 1, 1]);
    expect(Array.from(sampleStudioShadingLineWalls(walls, 1, 1) ?? [])).toEqual([1]);
    expect(sampleStudioShadingLineWalls({ data: new Uint8Array(1), width: 2, height: 2 }, 1, 1)).toBeNull();
  });
});
