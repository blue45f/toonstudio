/**
 * 혼색 브러시의 물감 흐림·흐림 무작위·섞기 무작위(Procreate Brush Studio › Wet Mix › Blur·Blur Jitter·Wetness Jitter) 시험.
 *
 * 핸드북 공개 문구: Blur 는 붓이 캔버스 위 물감을 흐리는 양, Blur Jitter 는 도장마다 흐림 양의 무작위, Wetness Jitter 는 획 안에서
 * 물이 섞이는 양의 무작위다. 이 구현은 도장 발자국 안을 R/4 상자 흐림으로 흐리고(경도 감쇠 × 양), 무작위는 획 첫 점과 도장 순번의
 * 정수 해시로 정한다(Math.random 없음). 기본값 0 은 기존 혼색과 바이트가 같다.
 */
import { afterEach, describe, expect, it, vi } from "vitest";

import { assertStudioRetouchWorkerRequest } from "../studio-retouch-worker-protocol";
import { wetMixStroke, type WetMixSettings } from "./studio-wet-mix";
import {
  getStudioWetMixTexturePreference,
  resetStudioWetMixTexturePreference,
  setStudioWetMixTexturePreference,
  STUDIO_WET_MIX_TEXTURE_DEFAULT,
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
    expect(getStudioWetMixTexturePreference()).toEqual({ blur: 1, blurJitter: 0, wetnessJitter: 0 });
    setStudioWetMixTexturePreference({ blurJitter: Number.NaN });
    setStudioWetMixTexturePreference({ blur: 1 });
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    resetStudioWetMixTexturePreference();
    expect(getStudioWetMixTexturePreference()).toBe(STUDIO_WET_MIX_TEXTURE_DEFAULT);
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
