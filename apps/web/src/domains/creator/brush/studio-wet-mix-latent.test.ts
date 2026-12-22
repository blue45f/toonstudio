/**
 * 혼색 브러시의 `latent-pigment`(물감 농도로 섞는 표 고속 경로) 방식과 Worker 프로토콜 시험.
 * 표는 이 방식의 첫 획에서만 굽는다는 것도 확인하므로 이 파일은 다른 시험과 모듈 상태를 나누지 않는다.
 */
import { describe, expect, it } from "vitest";

import { isPaintPigmentTableBaked } from "./stroke-sandbox/pigment/paint-pigment-mixer";
import { assertStudioRetouchWorkerRequest } from "../workspace/retouch-worker-protocol";
import { applyStudioRetouchWorkerRequest } from "../workspace/retouch-worker-runtime";

import { wetMixStroke, type WetMixSettings } from "./studio-wet-mix";
import { STUDIO_WET_MIX_MODELS } from "./studio-wet-mix-model";

function flatImage(w: number, h: number, rgba: readonly [number, number, number, number]): Uint8ClampedArray {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let index = 0; index < w * h; index += 1) data.set(rgba, index * 4);
  return data;
}

function settings(overrides: Partial<WetMixSettings> = {}): WetMixSettings {
  return {
    radiusPx: 6,
    hardness: 1,
    strength: 1,
    wetness: 0.5,
    pickup: 1,
    paintColor: { r: 0, g: 0x50, b: 0xdc },
    ...overrides,
  };
}

const YELLOW = [255, 0xe0, 0, 255] as const;
const STROKE = [{ x: 4, y: 16 }, { x: 28, y: 16 }];
const greenness = (data: Uint8ClampedArray, offset: number): number => data[offset + 1] - (data[offset] + data[offset + 2]) / 2;

/** 0~255 sRGB → OKLab 채도와 색상각(도). 채도 0.05 언저리면 눈에 회색으로 보인다. */
function chromaAndHue(rgb: readonly number[]): { chroma: number; hue: number } {
  const [r, g, b] = rgb.map((value) => (value <= 0.04045 * 255 ? value / 255 / 12.92 : ((value / 255 + 0.055) / 1.055) ** 2.4));
  const long = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const middle = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const short = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const a = 1.9779984951 * long - 2.428592205 * middle + 0.4505937099 * short;
  const yellow = 0.0259040371 * long + 0.7827717662 * middle - 0.808675766 * short;
  return { chroma: Math.hypot(a, yellow), hue: (Math.atan2(yellow, a) * 180 / Math.PI + 360) % 360 };
}

/** 바닥색 위에 물감을 한 번 찍어 반반 섞은 색. 탭 한 번은 도장 하나라 얹는 색이 그대로 남는다. */
function halfMix(floor: string, paint: string): readonly number[] {
  const channels = (code: string): readonly [number, number, number] => [
    Number.parseInt(code.slice(1, 3), 16), Number.parseInt(code.slice(3, 5), 16), Number.parseInt(code.slice(5, 7), 16),
  ];
  const [r, g, b] = channels(paint);
  const data = wetMixStroke(flatImage(32, 32, [...channels(floor), 255]), 32, 32, [{ x: 16, y: 16 }],
    settings({ paintColor: { r, g, b }, mixModel: "latent-pigment" }));
  return [...data.subarray((16 * 32 + 16) * 4, (16 * 32 + 16) * 4 + 3)];
}

describe("wetMixStroke 의 latent-pigment 방식", () => {
  it("다른 방식만 쓰면 혼합표를 굽지 않고, 이 방식의 첫 획에서 굽는다", () => {
    wetMixStroke(flatImage(32, 32, YELLOW), 32, 32, STROKE, settings());
    wetMixStroke(flatImage(32, 32, YELLOW), 32, 32, STROKE, settings({ mixModel: "spectral-wgm" }));
    wetMixStroke(flatImage(32, 32, YELLOW), 32, 32, STROKE, settings({ mixModel: "ryb" }));
    expect(isPaintPigmentTableBaked()).toBe(false);
    wetMixStroke(flatImage(32, 32, YELLOW), 32, 32, STROKE, settings({ mixModel: "latent-pigment" }));
    expect(isPaintPigmentTableBaked()).toBe(true);
  });

  it("방식을 생략하면 명시적 lerp 와 바이트 단위로 같다(기본값 유지)", () => {
    const implicit = wetMixStroke(flatImage(32, 32, YELLOW), 32, 32, STROKE, settings());
    const explicit = wetMixStroke(flatImage(32, 32, YELLOW), 32, 32, STROKE, settings({ mixModel: "lerp" }));
    expect(Buffer.from(implicit).equals(Buffer.from(explicit))).toBe(true);
  });

  it("혼색율 0 은 현재 색만 얹으므로 lerp 와 바이트 단위로 같다", () => {
    const lerp = wetMixStroke(flatImage(32, 32, YELLOW), 32, 32, STROKE, settings({ wetness: 0, mixModel: "lerp" }));
    const latent = wetMixStroke(flatImage(32, 32, YELLOW), 32, 32, STROKE, settings({ wetness: 0, mixModel: "latent-pigment" }));
    expect(Buffer.from(latent).equals(Buffer.from(lerp))).toBe(true);
  });

  it("혼색율 1 로 평평한 바닥을 지나가면 바닥색이 그대로 남는다(무손실 끝점)", () => {
    const data = flatImage(32, 32, [120, 64, 200, 255]);
    wetMixStroke(data, 32, 32, STROKE, settings({ wetness: 1, mixModel: "latent-pigment" }));
    expect(Buffer.from(data).equals(Buffer.from(flatImage(32, 32, [120, 64, 200, 255])))).toBe(true);
  });

  it("노랑 바닥에 파랑을 한 번 찍어 반반 섞으면 lerp 보다 초록 쪽이다(안료다운 방향)", () => {
    // 탭 한 번 = 도장 1개: 머금은 색 = 바닥(노랑), 얹는 색 = 섞는 방식(파랑, 노랑, 0.5). 두 방식의 덮임은 같다.
    const tap = [{ x: 16, y: 16 }];
    const lerp = wetMixStroke(flatImage(32, 32, YELLOW), 32, 32, tap, settings({ mixModel: "lerp" }));
    const latent = wetMixStroke(flatImage(32, 32, YELLOW), 32, 32, tap, settings({ mixModel: "latent-pigment" }));
    const centre = (16 * 32 + 16) * 4;
    expect(latent[centre + 3]).toBe(255);
    expect(latent[centre + 1]).toBeGreaterThan(latent[centre]);
    expect(latent[centre + 1]).toBeGreaterThan(latent[centre + 2]);
    expect(greenness(latent, centre)).toBeGreaterThan(greenness(lerp, centre));
  });

  it.each([
    ["#fcd300", "#002185", 120, 150], ["#fdd835", "#2a6fdb", 125, 155], ["#ffe000", "#0091c8", 125, 155],
  ] as const)("노랑 바닥 %s 에 파랑 %s 을 반반 섞으면 회청록이 아니라 맑은 초록이 된다", (yellow, blue, from, to) => {
    const { chroma, hue } = chromaAndHue(halfMix(yellow, blue));
    expect(chroma).toBeGreaterThan(0.1);
    expect(hue).toBeGreaterThan(from);
    expect(hue).toBeLessThan(to);
  });

  it("흰 바닥에 파랑을 섞으면 단순 평균보다 맑은 옅은 파랑이 된다", () => {
    const tint = chromaAndHue(halfMix("#ffffff", "#1e40af"));
    const average = chromaAndHue([(255 + 0x1e) / 2, (255 + 0x40) / 2, (255 + 0xaf) / 2]);
    expect(tint.chroma).toBeGreaterThan(average.chroma);
    expect(tint.hue).toBeLessThan(265);
  });

  it("결정적이다 — 같은 입력은 같은 바이트를 낸다", () => {
    const first = wetMixStroke(flatImage(32, 32, YELLOW), 32, 32, STROKE, settings({ mixModel: "latent-pigment" }));
    const second = wetMixStroke(flatImage(32, 32, YELLOW), 32, 32, STROKE, settings({ mixModel: "latent-pigment" }));
    expect(Buffer.from(first).equals(Buffer.from(second))).toBe(true);
  });
});

describe("리터치 Worker 프로토콜과 런타임", () => {
  function request(mixModel: unknown) {
    return {
      kind: "wet-mix" as const,
      data: flatImage(16, 16, YELLOW),
      w: 16,
      h: 16,
      points: [{ x: 2, y: 8 }, { x: 14, y: 8 }],
      settings: { ...settings({ radiusPx: 4 }), mixModel },
    };
  }

  it("패널이 고르는 네 방식과 생략을 받고, 그 밖의 값은 거부한다", () => {
    for (const model of [...STUDIO_WET_MIX_MODELS, undefined]) {
      expect(() => assertStudioRetouchWorkerRequest(request(model))).not.toThrow();
    }
    for (const model of ["kubelka", "LERP", 3, null]) {
      expect(() => assertStudioRetouchWorkerRequest(request(model))).toThrow("혼색 모델이 올바르지 않아요.");
    }
  });

  it("Worker 단일 실행 런타임의 잠재 안료 결과는 직접 호출과 같다", () => {
    const typed = { ...request(undefined), settings: settings({ radiusPx: 4, mixModel: "latent-pigment" }) };
    const viaRuntime = applyStudioRetouchWorkerRequest(typed);
    const direct = request(undefined);
    wetMixStroke(direct.data, 16, 16, direct.points, settings({ radiusPx: 4, mixModel: "latent-pigment" }));
    expect(viaRuntime.kind).toBe("wet-mix");
    expect(Buffer.from(viaRuntime.data).equals(Buffer.from(direct.data))).toBe(true);
  });
});
