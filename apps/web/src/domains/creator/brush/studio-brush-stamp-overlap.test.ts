/**
 * 한 점에 도장이 몇 번 겹쳐 묻는지의 어림이 실제 팁 그림을 끌어 센 값과 맞는지 본다. 세는 쪽은 팁 지도를 획 방향으로 돌려
 * 결마다 잉크를 더하는 느린 방법이고, 모듈의 지름길(가로결·세로결과 납작함)은 쓰지 않는다.
 */
import { describe, expect, it } from "vitest";

import {
  normalizeStudioBrushDynamicsSettings,
  studioBrushDynamicsSettingsForBrushId,
  type StudioBrushDynamicsSettings,
} from "./studio-brush-dynamics";
import { studioBrushStampOverlap } from "./studio-brush-stamp-overlap";
import {
  buildStudioBrushTipAlphaMap,
  encodeStudioBrushTipAlphaMapBase64,
  type StudioBrushTipSettings,
} from "./studio-brush-tip-stamp";
import { linearizeStudioDryMediaKernelDepositionAlpha } from "./studio-dry-media-kernel-tip";

const STAMP = { size: 20, opacity: 1, flow: 0.8, spacing: 2, scatter: 0, angle: 0, roundness: 1 };
const settingsOf = (patch: StudioBrushDynamicsSettings) =>
  normalizeStudioBrushDynamicsSettings({ tipLayers: [], dualBrush: { enabled: false }, grain: { amount: 0 }, ...patch });

/** 획에 수직인 결마다 한 도장이 남기는 길이를 재고, 잉크가 묻는 결에 무게를 두어 평균한 겹침 수. */
function countedOverlap(alphaAt: (x: number, y: number) => number, stamp: typeof STAMP, direction: number): number {
  const turn = ((direction - stamp.angle) * Math.PI) / 180, steps = 240;
  let squares = 0, total = 0;
  for (let i = 0; i < steps; i += 1) {
    const across = (2 * (i + 0.5)) / steps - 1;
    let inked = 0;
    for (let j = 0; j < steps; j += 1) {
      const along = (2 * (j + 0.5)) / steps - 1;
      const x = along * Math.cos(turn) - across * Math.sin(turn);
      const y = (along * Math.sin(turn) + across * Math.cos(turn)) / stamp.roundness;
      if (Math.abs(x) <= 1 && Math.abs(y) <= 1) inked += alphaAt(x, y) / steps;
    }
    squares += inked * inked;
    total += inked;
  }
  return ((squares / total) * stamp.size) / stamp.spacing;
}

const mapAt = (tip: unknown) => {
  const { size, alphas } = buildStudioBrushTipAlphaMap(tip);
  const cell = (at: number) => Math.min(size - 1, Math.floor(((at + 1) / 2) * size));
  return (x: number, y: number) => alphas[cell(y) * size + cell(x)]!;
};

/** 세로 살이 넷인 갈퀴 팁. 가로로 끌면 살마다 조금씩, 세로로 끌면 살 아래만 여러 번 겹친다. */
const RAKE: StudioBrushTipSettings = {
  shape: "hard", softness: 0, alphaMapSize: 32,
  alphaMapBase64: encodeStudioBrushTipAlphaMapBase64(Uint8Array.from({ length: 32 * 32 }, (_, i) => (i % 8 < 2 ? 255 : 0))),
};

describe("도장 겹침 수", () => {
  it("둥근 팁은 부드러움과 무관하게 꽉 찬 타원으로 세고, 끄는 방향과 납작함을 따른다", () => {
    const disc = (x: number, y: number) => (Math.hypot(x, y) <= 1 ? 1 : 0);
    for (const softness of [0, 0.9]) for (const roundness of [1, 0.4, 0.15]) for (const direction of [0, 25, 60, 90, -135]) {
      const stamp = { ...STAMP, roundness, angle: 10 };
      const counted = countedOverlap(disc, stamp, direction);
      const guessed = studioBrushStampOverlap(settingsOf({ tip: { shape: "round", softness } }), stamp, direction);
      expect(Math.abs(guessed / counted - 1), `납작 ${roundness}, 방향 ${direction}`).toBeLessThan(0.03);
    }
  });

  it.each<[string, StudioBrushTipSettings]>([
    ["단단한 팁", { shape: "hard", softness: 0.2 }], ["붓결 팁", { shape: "bristle", softness: 0.2 }],
    ["거친 팁", { shape: "grain", softness: 0.2 }], ["갈퀴 팁", RAKE],
  ])("%s을 실제로 끌어 센 겹침과 두 축에서 맞는다", (_name, tip) => {
    const alphaAt = mapAt(tip), settings = settingsOf({ tip });
    for (const roundness of [1, 0.5]) for (const direction of [0, 90, 180]) {
      const stamp = { ...STAMP, roundness };
      const counted = countedOverlap(alphaAt, stamp, direction);
      expect(Math.abs(studioBrushStampOverlap(settings, stamp, direction) / counted - 1), `${roundness}/${direction}`).toBeLessThan(0.06);
    }
  });

  it("갈퀴를 살 방향으로 끌면 빈틈까지 평균한 값의 세 배 넘게 겹친다", () => {
    const settings = settingsOf({ tip: RAKE });
    const sideways = studioBrushStampOverlap(settings, STAMP, 0), lengthwise = studioBrushStampOverlap(settings, STAMP, 90);
    expect(sideways).toBeCloseTo((STAMP.size / STAMP.spacing) * 0.25, 5);
    expect(lengthwise).toBeGreaterThan(sideways * 3);
  });

  it("덧팁은 함께 찍힌 만큼 더하고, 듀얼 브러시와 질감은 렌더러가 쓰는 지도로 센다", () => {
    const tip = { shape: "round", softness: 0.5 } as const;
    const plain = studioBrushStampOverlap(settingsOf({ tip }), STAMP, 0);
    const layer = { tip: { shape: "round", softness: 0 }, scale: 0.8, opacity: 0.5, offsetX: 0, offsetY: 0, angle: 0, roundness: 1 } as const;
    expect(studioBrushStampOverlap(settingsOf({ tip, tipLayers: [layer] }), STAMP, 0)).toBeCloseTo(plain * 1.4, 6);
    const hard = { shape: "hard", softness: 0 } as const;
    const dualOf = (blendMode: "multiply" | "screen") => studioBrushStampOverlap(
      settingsOf({ tip: hard, dualBrush: { enabled: true, tip: RAKE, blendMode, sizeRatio: 1 } }), STAMP, 0,
    );
    const single = studioBrushStampOverlap(settingsOf({ tip: hard }), STAMP, 0);
    expect(dualOf("multiply")).toBeLessThan(single * 0.5);
    expect(dualOf("screen")).toBeGreaterThan(single);
    // 질감을 켜면 둥근 팁도 부드러운 지도로 찍힌다.
    expect(studioBrushStampOverlap(settingsOf({ tip, grain: { amount: 0.5 } }), STAMP, 0)).toBeLessThan(plain * 0.9);
  });

  it("흩뿌릴수록 줄고, 한자리에 찍는 수와 촘촘함에 비례한다", () => {
    const settings = settingsOf({ tip: { shape: "round" } });
    const base = studioBrushStampOverlap(settings, STAMP, 0);
    expect(studioBrushStampOverlap(settings, { ...STAMP, scatter: 10 }, 0)).toBeLessThan(base * 0.7);
    expect(studioBrushStampOverlap(settings, { ...STAMP, spacing: 1 }, 0)).toBeCloseTo(base * 2, 6);
    expect(studioBrushStampOverlap({ ...settings, stampsPerPosition: 3 }, STAMP, 0)).toBeCloseTo(base * 3, 6);
    for (const broken of [{ ...STAMP, size: 0 }, { ...STAMP, spacing: 0 }, { ...STAMP, roundness: 0 }]) {
      expect(Number.isFinite(studioBrushStampOverlap(settings, broken, 0))).toBe(true);
    }
  });

  it.each(["chalk", "charcoal", "pastel", "oil-pastel"] as const)("%s 은 렌더러가 도장 하나를 몇 번 겹쳐 그리는지까지 센다", (id) => {
    const settings = studioBrushDynamicsSettingsForBrushId(id);
    if (!settings?.dryMediaKernelProgram) throw new Error(`${id} 설정에 건식 재료 표시가 없다`);
    const { dryMediaKernelProgram: _program, ...withoutProgram } = settings;
    const counted = studioBrushStampOverlap(settings, STAMP, 0) / studioBrushStampOverlap(withoutProgram, STAMP, 0);
    const drawn = Math.log(1 - linearizeStudioDryMediaKernelDepositionAlpha(id, 0.2)) / Math.log(1 - 0.2);
    expect(Math.abs(counted / drawn - 1)).toBeLessThan(0.15);
  });

  it("크레용은 종이 결에 걸리는 양이 따로 있어 도장 그대로 센다", () => {
    const settings = studioBrushDynamicsSettingsForBrushId("crayon");
    if (!settings?.dryMediaKernelProgram) throw new Error("크레용 설정에 건식 재료 표시가 없다");
    const { dryMediaKernelProgram: _program, ...withoutProgram } = settings;
    expect(studioBrushStampOverlap(settings, STAMP, 0)).toBe(studioBrushStampOverlap(withoutProgram, STAMP, 0));
  });
});
