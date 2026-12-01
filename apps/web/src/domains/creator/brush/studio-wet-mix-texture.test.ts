/**
 * 혼색 브러시의 물감 흐림·흐림 무작위·섞기 무작위(Procreate Brush Studio › Wet Mix › Blur·Blur Jitter·Wetness Jitter) 시험.
 *
 * 핸드북 공개 문구: Blur 는 붓이 캔버스 위 물감을 흐리는 양, Blur Jitter 는 도장마다 흐림 양의 무작위, Wetness Jitter 는 획 안에서
 * 물이 섞이는 양의 무작위다. 이 구현은 도장 발자국 안을 R/4 상자 흐림으로 흐리고(경도 감쇠 × 양), 무작위는 획 첫 점과 도장 순번의
 * 정수 해시로 정한다(Math.random 없음). 기본값 0 은 기존 혼색과 바이트가 같다.
 *
 * 같은 선택의 Dilution(희석 → 코어 solventDilution)·Charge(물감 양 → 도장당 소모)·Grade(결 깊이 → paperGrainDepth)와, 이 설정들이
 * Worker 요청 복사(`runStudioRetouchWorker` 의 cloneSafeRequest)를 거쳐도 빠지지 않는지도 본다. 처음 넣을 때 흐림 세 값이 그
 * 복사에서 빠져 실제 화면에서는 적용되지 않았다.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { runStudioRetouchWorker } from "../studio-retouch-worker-client";
import { assertStudioRetouchWorkerRequest } from "../studio-retouch-worker-protocol";
import { wetMixStroke, type WetMixSettings } from "./studio-wet-mix";
import {
  getStudioWetMixTexturePreference,
  getStudioWetMixTextureSettings,
  resetStudioWetMixTexturePreference,
  setStudioWetMixTexturePreference,
  STUDIO_WET_MIX_TEXTURE_DEFAULT,
  studioWetMixTextureSettings,
  subscribeStudioWetMixTexturePreference,
} from "./studio-wet-mix-texture";

const W = 64, H = 48;
const BASE: WetMixSettings = {
  radiusPx: 10, hardness: 0.6, strength: 0.5, wetness: 0.5, pickup: 0.5, paintColor: { r: 240, g: 200, b: 40 },
};

/** 왼쪽 반은 검정, 오른쪽 반은 흰색인 불투명 캔버스. */
function edgeCanvas(): Uint8ClampedArray {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) data.set(x < W / 2 ? [0, 0, 0, 255] : [255, 255, 255, 255], (y * W + x) * 4);
  }
  return data;
}

/** 왼쪽 빨강·오른쪽 파랑 캔버스. */
function twoColorCanvas(): Uint8ClampedArray {
  const data = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) data.set(x < W / 2 ? [220, 30, 30, 255] : [30, 40, 220, 255], (y * W + x) * 4);
  }
  return data;
}

const run = (data: Uint8ClampedArray, points: { x: number; y: number }[], settings: Partial<WetMixSettings>) =>
  Array.from(wetMixStroke(data, W, H, points, { ...BASE, ...settings }));

/** 회색 중간값(검정도 흰색도 아닌) 픽셀 수. */
const midTones = (pixels: number[]) => {
  let count = 0;
  for (let index = 0; index < pixels.length; index += 4) if (pixels[index]! > 40 && pixels[index]! < 215) count += 1;
  return count;
};

afterEach(() => resetStudioWetMixTexturePreference());

describe("혼색 물감 흐림·무작위 · 선택 저장소", () => {
  it("기본값은 0 이고, 일부만 바꾸며 0~1 로 자르고 숫자가 아니면 그대로 두며, 바뀔 때만 알린다", () => {
    expect(getStudioWetMixTexturePreference()).toEqual(STUDIO_WET_MIX_TEXTURE_DEFAULT);
    const listener = vi.fn();
    const unsubscribe = subscribeStudioWetMixTexturePreference(listener);
    setStudioWetMixTexturePreference({ blur: 2, wetnessJitter: -1 });
    expect(getStudioWetMixTexturePreference()).toEqual({ dilution: 0, charge: 0.5, grade: 0, blur: 1, blurJitter: 0, wetnessJitter: 0 });
    setStudioWetMixTexturePreference({ blurJitter: Number.NaN });
    setStudioWetMixTexturePreference({ blur: 1 });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    resetStudioWetMixTexturePreference();
    expect(getStudioWetMixTexturePreference()).toBe(STUDIO_WET_MIX_TEXTURE_DEFAULT);
  });
});

describe("혼색 물감 다루기 · 코어 설정으로 옮기기", () => {
  it("기본값은 이 선택을 넣기 전 호스트가 넘기던 설정(물감 소모 0.06, 희석·결·흐림 0)과 같다", () => {
    expect(getStudioWetMixTextureSettings()).toEqual({
      loadDepletion: 0.06, solventDilution: 0, paperGrainDepth: 0, blur: 0, blurJitter: 0, wetnessJitter: 0,
    });
  });

  it("물감 양은 많을수록 덜 소모하고(1 이면 0, 0 이면 0.24), 희석·결 깊이는 코어의 희석·종이 결 깊이로 간다", () => {
    const settingsFor = (patch: Partial<typeof STUDIO_WET_MIX_TEXTURE_DEFAULT>) =>
      studioWetMixTextureSettings({ ...STUDIO_WET_MIX_TEXTURE_DEFAULT, ...patch });
    expect(settingsFor({ charge: 1 }).loadDepletion).toBe(0);
    expect(settingsFor({ charge: 0 }).loadDepletion).toBeCloseTo(0.24, 12);
    expect(settingsFor({ charge: 0.75 }).loadDepletion).toBeCloseTo(0.015, 12);
    expect(settingsFor({ dilution: 0.4, grade: 0.7 })).toMatchObject({ solventDilution: 0.4, paperGrainDepth: 0.7 });
  });

  it("물감 양이 적으면 긴 획 끝이 옅어지고, 많으면 끝까지 진하다", () => {
    const blank = () => new Uint8ClampedArray(W * H * 4);
    const tailAlpha = (charge: number) => {
      const out = Array.from(wetMixStroke(blank(), W, H, [{ x: 4, y: 24 }, { x: 60, y: 24 }], {
        ...BASE, strength: 0.5, ...studioWetMixTextureSettings({ ...STUDIO_WET_MIX_TEXTURE_DEFAULT, charge }),
      }));
      return out[(24 * W + 58) * 4 + 3]!;
    };
    expect(tailAlpha(0)).toBeLessThan(tailAlpha(1) * 0.6);
  });
});

describe("혼색 물감 다루기 · Worker 요청이 설정을 끝까지 전달", () => {
  const along = [{ x: 32, y: 4 }, { x: 32, y: 44 }];
  const viaClient = async (data: Uint8ClampedArray, settings: WetMixSettings) => Array.from((await runStudioRetouchWorker(
    { kind: "wet-mix", data, w: W, h: H, points: along, settings }, { executionMode: "direct" },
  )).data);

  it("흐림·흐림 무작위·섞기 무작위·희석·결 깊이를 담은 요청 결과가 코어를 직접 부른 결과와 같다", async () => {
    const settings: WetMixSettings = {
      ...BASE, strength: 0.4, wetness: 0.8, pickup: 0.6,
      blur: 0.9, blurJitter: 0.5, wetnessJitter: 0.7, solventDilution: 0.5, paperGrainDepth: 0.6, loadDepletion: 0.1,
    };
    const direct = Array.from(wetMixStroke(edgeCanvas(), W, H, along, settings));
    expect(await viaClient(edgeCanvas(), settings)).toEqual(direct);
    // 설정이 실제로 결과를 바꿨는지(빠지면 기본 혼색과 같아진다).
    expect(direct).not.toEqual(Array.from(wetMixStroke(edgeCanvas(), W, H, along, { ...BASE, strength: 0.4, wetness: 0.8, pickup: 0.6, loadDepletion: 0.1 })));
  });

  it("희석·결 깊이도 0~1 만 받는다", () => {
    const request = (settings: Partial<WetMixSettings>) => ({
      kind: "wet-mix", data: new Uint8ClampedArray(4 * 4 * 4), w: 4, h: 4, points: [{ x: 1, y: 1 }], settings: { ...BASE, ...settings },
    });
    expect(() => assertStudioRetouchWorkerRequest(request({ solventDilution: 1, paperGrainDepth: 0 }))).not.toThrow();
    expect(() => assertStudioRetouchWorkerRequest(request({ solventDilution: 1.5 }))).toThrow();
    expect(() => assertStudioRetouchWorkerRequest(request({ paperGrainDepth: -0.2 }))).toThrow();
  });
});

describe("혼색 물감 흐림·무작위 · 혼색 코어", () => {
  const across = [{ x: 8, y: 24 }, { x: 56, y: 24 }];
  const along = [{ x: 32, y: 4 }, { x: 32, y: 44 }];

  it("세 값이 0 이면 키가 없을 때와 바이트가 같다", () => {
    expect(run(twoColorCanvas(), across, { blur: 0, blurJitter: 0, wetnessJitter: 0 })).toEqual(run(twoColorCanvas(), across, {}));
  });

  it("섞기 무작위는 도장마다 혼색율을 흔들고, 같은 획은 같은 결과다", () => {
    const plain = run(twoColorCanvas(), across, {});
    const jittered = run(twoColorCanvas(), across, { wetnessJitter: 1 });
    expect(jittered).not.toEqual(plain);
    expect(run(twoColorCanvas(), across, { wetnessJitter: 1 })).toEqual(jittered);
  });

  it("물감 흐림은 붓 아래 경계를 부드럽게 하고, 흐림 무작위는 도장마다 덜 흐린다", () => {
    const thin = { strength: 0.02, wetness: 1, pickup: 1 };
    const sharp = midTones(run(edgeCanvas(), along, thin));
    const blurred = midTones(run(edgeCanvas(), along, { ...thin, blur: 1 }));
    expect(blurred).toBeGreaterThan(sharp + 60);
    const jittered = run(edgeCanvas(), along, { ...thin, blur: 1, blurJitter: 1 });
    expect(jittered).toEqual(run(edgeCanvas(), along, { ...thin, blur: 1, blurJitter: 1 }));
    expect(midTones(jittered)).toBeLessThan(blurred);
    expect(midTones(jittered)).toBeGreaterThan(sharp);
  });

  it("투명한 곳은 흐려도 숨은 색이 번지지 않는다", () => {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let index = 0; index < W * H; index += 1) data.set([255, 0, 255, 0], index * 4);
    for (let y = 0; y < H; y += 1) for (let x = 0; x < W / 2; x += 1) data.set([10, 200, 10, 255], (y * W + x) * 4);
    const result = run(data, along, { strength: 0.02, wetness: 1, pickup: 1, blur: 1 });
    for (let index = 0; index < result.length; index += 4) {
      if (result[index + 3]! > 8) expect(result[index]).toBeLessThan(60);
    }
  });
});

describe("혼색 물감 흐림·무작위 · Worker 요청 검증", () => {
  const request = (settings: Partial<WetMixSettings>) => ({
    kind: "wet-mix", data: new Uint8ClampedArray(4 * 4 * 4), w: 4, h: 4, points: [{ x: 1, y: 1 }], settings: { ...BASE, ...settings },
  });

  it("0~1 의 세 값은 받고 범위 밖은 거부한다", () => {
    expect(() => assertStudioRetouchWorkerRequest(request({ blur: 0.5, blurJitter: 1, wetnessJitter: 0 }))).not.toThrow();
    expect(() => assertStudioRetouchWorkerRequest(request({ blur: 2 }))).toThrow();
    expect(() => assertStudioRetouchWorkerRequest(request({ wetnessJitter: -0.1 }))).toThrow();
  });
});
