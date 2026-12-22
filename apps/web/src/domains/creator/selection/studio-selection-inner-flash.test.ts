import { describe, expect, it } from "vitest";

import {
  computeStudioSelectionInnerFlashCoverage,
  planStudioSelectionInnerFlashLines,
  planStudioSelectionInnerFlashMask,
  type StudioSelectionInnerFlashLine,
} from "./studio-selection-inner-flash";
import {
  clampStudioSelectionInnerFlashSlider,
  isStudioSelectionInnerFlashGeometry,
  isStudioSelectionInnerFlashOptions,
  nextStudioSelectionInnerFlashSeed,
  STUDIO_SELECTION_INNER_FLASH_DEFAULTS,
  STUDIO_SELECTION_INNER_FLASH_MAX_SEED,
  STUDIO_SELECTION_INNER_FLASH_RANGES,
  STUDIO_SELECTION_INNER_FLASH_SLIDER_KEYS,
  type StudioSelectionInnerFlashOptions,
} from "./studio-selection-inner-flash-options";

import { buildSelectionMaskPlan, emptyPixelSelection, type PixelSelection } from "../studio-selection-tools";

const DEFAULTS = STUDIO_SELECTION_INNER_FLASH_DEFAULTS;

const flashWith = (patch: Partial<StudioSelectionInnerFlashOptions>): StudioSelectionInnerFlashOptions => ({ ...DEFAULTS, ...patch });

/** 열·행 범위(양끝 포함)를 255 로 채운 마스크. hole 은 같은 형식으로 0 을 다시 칠한다. */
function rectMask(width: number, height: number, cols: [number, number], rows: [number, number], hole?: { cols: [number, number]; rows: [number, number] }) {
  const alpha = new Uint8ClampedArray(width * height);
  for (let y = rows[0]; y <= rows[1]; y += 1) for (let x = cols[0]; x <= cols[1]; x += 1) alpha[y * width + x] = 255;
  if (hole) for (let y = hole.rows[0]; y <= hole.rows[1]; y += 1) for (let x = hole.cols[0]; x <= hole.cols[1]; x += 1) alpha[y * width + x] = 0;
  return alpha;
}

/** 원판 마스크. aa 면 경계 1px 를 거리로 부드럽게, 아니면 중심 거리 r 이하만 255. */
function discMask(width: number, height: number, discs: readonly (readonly [number, number, number])[], aa: boolean) {
  const alpha = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let value = 0;
      for (const [cx, cy, r] of discs) {
        const distance = Math.sqrt((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2);
        value = Math.max(value, aa ? Math.min(1, Math.max(0, r + 0.5 - distance)) : distance <= r ? 1 : 0);
      }
      alpha[y * width + x] = Math.round(255 * value);
    }
  }
  return alpha;
}

function fnv1a(bytes: ArrayLike<number>): string {
  let h = 0x811c9dc5;
  for (let index = 0; index < bytes.length; index += 1) h = Math.imul(h ^ bytes[index], 0x01000193);
  return (h >>> 0).toString(16);
}

const paintedCount = (coverage: Uint8ClampedArray) => coverage.reduce((count, value) => count + (value > 0 ? 1 : 0), 0);
/** 선 끝점(배정밀도 바이트)의 지문. */
const lineFingerprint = (lines: readonly StudioSelectionInnerFlashLine[]) =>
  fnv1a(new Uint8Array(new Float64Array(lines.flatMap((line) => [line.startX, line.startY, line.endX, line.endY])).buffer));
const lineLength = (line: StudioSelectionInnerFlashLine) => Math.sqrt((line.endX - line.startX) ** 2 + (line.endY - line.startY) ** 2);

const DISC = { width: 160, height: 160, mask: discMask(160, 160, [[80, 80, 60]], true) };
const RECT = { width: 400, height: 200, mask: rectMask(400, 200, [50, 349], [40, 159]) };
const RECT_HOLE = { width: 400, height: 200, mask: rectMask(400, 200, [50, 349], [40, 159], { cols: [150, 249], rows: [80, 119] }) };
const FULL = { width: 200, height: 100, mask: new Uint8ClampedArray(200 * 100).fill(255) };

const discGeometry = (flash: StudioSelectionInnerFlashOptions = DEFAULTS) => ({ width: DISC.width, height: DISC.height, flash });
/** 원판 중심에서 잰 경계까지의 안쪽 거리. */
const discDepth = (index: number) => 60 - Math.sqrt(((index % 160) + 0.5 - 80) ** 2 + (Math.floor(index / 160) + 0.5 - 80) ** 2);

describe("안쪽 플래시 설정 값", () => {
  it("범위 안의 값만 받아들이고, 슬라이더 값을 맞추고, 다음 모양 번호는 끝에서 0 으로 돈다", () => {
    expect(isStudioSelectionInnerFlashOptions(DEFAULTS)).toBe(true);
    for (const key of STUDIO_SELECTION_INNER_FLASH_SLIDER_KEYS) {
      const { min, max } = STUDIO_SELECTION_INNER_FLASH_RANGES[key];
      expect(isStudioSelectionInnerFlashOptions({ ...DEFAULTS, [key]: min }), `${key} min`).toBe(true);
      expect(isStudioSelectionInnerFlashOptions({ ...DEFAULTS, [key]: max }), `${key} max`).toBe(true);
      expect(isStudioSelectionInnerFlashOptions({ ...DEFAULTS, [key]: Number.NaN }), `${key} NaN`).toBe(false);
      expect(isStudioSelectionInnerFlashOptions({ ...DEFAULTS, [key]: Infinity }), `${key} Infinity`).toBe(false);
      expect(isStudioSelectionInnerFlashOptions({ ...DEFAULTS, [key]: min - 0.5 }), `${key} below`).toBe(false);
      expect(isStudioSelectionInnerFlashOptions({ ...DEFAULTS, [key]: max + 0.5 }), `${key} above`).toBe(false);
      expect(isStudioSelectionInnerFlashOptions({ ...DEFAULTS, [key]: String(DEFAULTS[key]) }), `${key} string`).toBe(false);
      const missing: Record<string, number> = { ...DEFAULTS };
      delete missing[key];
      expect(isStudioSelectionInnerFlashOptions(missing), `${key} missing`).toBe(false);
    }
    expect(isStudioSelectionInnerFlashOptions(flashWith({ seed: 0 }))).toBe(true);
    expect(isStudioSelectionInnerFlashOptions(flashWith({ seed: STUDIO_SELECTION_INNER_FLASH_MAX_SEED }))).toBe(true);
    for (const seed of [-1, 1.5, 2 ** 32]) expect(isStudioSelectionInnerFlashOptions(flashWith({ seed })), `seed ${seed}`).toBe(false);
    expect(isStudioSelectionInnerFlashOptions(null)).toBe(false);
    expect(isStudioSelectionInnerFlashOptions("flash")).toBe(false);

    expect(clampStudioSelectionInnerFlashSlider("density", 999)).toBe(50);
    expect(clampStudioSelectionInnerFlashSlider("density", Number.NaN)).toBe(12);
    expect(clampStudioSelectionInnerFlashSlider("lineWidthPx", 0)).toBe(0.5);
    expect(nextStudioSelectionInnerFlashSeed(1)).toBe(2);
    expect(nextStudioSelectionInnerFlashSeed(0xffffffff)).toBe(0);
  });

  it("크기는 1..8192 정수이면서 16,777,216 픽셀 이하여야 한다", () => {
    expect(isStudioSelectionInnerFlashGeometry({ width: 4096, height: 4096, flash: DEFAULTS })).toBe(true);
    for (const [width, height] of [[0, 10], [1.5, 10], [8193, 10], [4097, 4097]] as const) {
      expect(isStudioSelectionInnerFlashGeometry({ width, height, flash: DEFAULTS }), `${width}x${height}`).toBe(false);
    }
    expect(isStudioSelectionInnerFlashGeometry({ width: 10, height: 10, flash: flashWith({ density: 0 }) })).toBe(false);
  });

  it("마스크 계획은 페더 없이 뒤집기만 반영하고, 쓸 선택이 없으면 null 이다", () => {
    const selection: PixelSelection = {
      subpaths: [{ mode: "add", points: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.2 }, { x: 0.5, y: 0.9 }] }],
      featherPx: 3,
      invert: false,
    };
    const plans = new Set<string>();
    for (const [flipX, flipY] of [[false, false], [true, false], [false, true], [true, true]] as const) {
      const plan = planStudioSelectionInnerFlashMask(selection, { width: 37, height: 29 }, { flipX, flipY });
      expect(plan).toEqual(buildSelectionMaskPlan({ ...selection, featherPx: 0 }, 37, 29, { flipX, flipY }));
      expect(plan?.featherPx).toBe(0);
      plans.add(JSON.stringify(plan));
    }
    expect(plans.size).toBe(4);
    expect(planStudioSelectionInnerFlashMask(emptyPixelSelection(), { width: 37, height: 29 })).toBeNull();
  });
});

describe("안쪽 플래시 덮임 계산", () => {
  it("선택 밖에는 칠하지 않고 마스크 알파를 넘지 않는다", () => {
    for (const [name, sample] of Object.entries({ DISC, RECT_HOLE, FULL })) {
      for (const flash of [
        DEFAULTS,
        flashWith({ lineWidthPx: 32, lengthPercent: 100, offsetJitter: 60 }),
        // 경계 쪽 끝이 가장 굵으면 부드러운 가장자리 픽셀에도 진한 선이 닿는다.
        flashWith({ taperPosition: 0, lineWidthPx: 8 }),
      ]) {
        const coverage = computeStudioSelectionInnerFlashCoverage(sample.mask, { width: sample.width, height: sample.height, flash });
        expect(paintedCount(coverage), name).toBeGreaterThan(0);
        for (let index = 0; index < coverage.length; index += 1) {
          if (coverage[index] > sample.mask[index] || (coverage[index] > 0 && sample.mask[index] === 0)) {
            throw new Error(`${name}: ${index} 칸이 선택 밖이거나 알파보다 진해요 (${coverage[index]} > ${sample.mask[index]})`);
          }
        }
      }
    }
  });

  it("같은 입력은 같은 바이트, 다른 모양 번호는 다른 그림이고 고정 지문과 같다", () => {
    const first = computeStudioSelectionInnerFlashCoverage(DISC.mask, discGeometry());
    expect(computeStudioSelectionInnerFlashCoverage(DISC.mask, discGeometry())).toEqual(first);
    expect(computeStudioSelectionInnerFlashCoverage(DISC.mask, discGeometry(flashWith({ seed: 2 })))).not.toEqual(first);
    // 고정 지문: 이 값이 바뀌면 같은 설정의 그림이 바뀐 것이다. 계산 규칙을 일부러 바꿀 때만 새 값으로 고친다.
    const mask = rectMask(64, 48, [8, 55], [6, 41]);
    const geometry = { width: 64, height: 48, flash: DEFAULTS };
    const golden = computeStudioSelectionInnerFlashCoverage(mask, geometry);
    expect(planStudioSelectionInnerFlashLines(mask, geometry)).toHaveLength(19);
    expect(paintedCount(golden)).toBe(225);
    expect(fnv1a(golden)).toBe("56191f68");
  });

  it("겹치는 굵은 선·경계 쪽이 굵은 선·시작 위치 무작위도 고정 지문과 같다", () => {
    // 겹친 곳은 큰 값, 선 끝까지 훑는 범위, 시작 위치에 쓰는 해시 칸을 지킨다. 계산 규칙을 일부러 바꿀 때만 새 값으로 고친다.
    const discPrint = (patch: Partial<StudioSelectionInnerFlashOptions>) =>
      fnv1a(computeStudioSelectionInnerFlashCoverage(DISC.mask, discGeometry(flashWith(patch))));
    expect(discPrint({ density: 50, lineWidthPx: 32, lengthPercent: 100 })).toBe("9e0fc403");
    expect(discPrint({ taperPosition: 0, lineWidthPx: 8 })).toBe("6c1a512d");
    const shifted = planStudioSelectionInnerFlashLines(RECT.mask, { width: RECT.width, height: RECT.height, flash: flashWith({ offsetJitter: 60 }) });
    expect(shifted).toHaveLength(102);
    expect(lineFingerprint(shifted)).toBe("5f034429");
  });

  it("1MP 를 넘는 캔버스는 깊이를 줄여 재고, 잘린 끝 블록은 선택 밖으로 본다", () => {
    // 1601×1203 은 2×2 블록으로 줄어 오른쪽·아래 끝 블록이 잘리고, 작은 원판이 그 끝에 닿는다.
    const geometry = { width: 1601, height: 1203, flash: DEFAULTS };
    const mask = discMask(1601, 1203, [[800, 600, 500], [1500, 1100, 120]], true);
    expect(planStudioSelectionInnerFlashLines(mask, geometry)).toHaveLength(455);
    expect(fnv1a(computeStudioSelectionInnerFlashCoverage(mask, geometry))).toBe("7aeeef7f");
  });

  it("알파가 문턱값 128 이면 선택으로 본다", () => {
    const half = new Uint8ClampedArray(64 * 64).fill(128);
    expect(paintedCount(computeStudioSelectionInnerFlashCoverage(half, { width: 64, height: 64, flash: DEFAULTS }))).toBeGreaterThan(0);
  });

  it("선택에 틈이 있으면 그 앞에서 멈추고 건너편 조각으로 넘어가지 않는다", () => {
    // 4px 띠와 넓은 사각형이 1px 틈(x=14)으로 나뉜 선택. 틈을 메우면 같은 자리의 선이 안쪽 깊이 들어간다.
    const whole = rectMask(120, 80, [10, 109], [10, 69]);
    const split = whole.map((alpha, index) => (index % 120 === 14 ? 0 : alpha));
    const geometry = { width: 120, height: 80, flash: flashWith({ lengthPercent: 100, lengthJitter: 0 }) };
    const fromBand = (mask: Uint8ClampedArray) => planStudioSelectionInnerFlashLines(mask, geometry).filter((line) => line.edgeX < 14);
    expect(fromBand(whole).some((line) => line.endX > 30)).toBe(true);
    const stopped = fromBand(split);
    expect(stopped.length).toBeGreaterThan(0);
    for (const line of stopped) expect(line.endX).toBeLessThan(15);
  });

  it("마술봉으로 고른 듯 구멍이 많은 선택도 고정 지문과 같다", () => {
    const speckled = new Uint8ClampedArray(96 * 96);
    let state = 7;
    for (let index = 0; index < speckled.length; index += 1) {
      state = (Math.imul(state, 1_103_515_245) + 12_345) >>> 0;
      speckled[index] = (state >>> 16) % 100 < 70 ? 255 : 0;
    }
    const lines = planStudioSelectionInnerFlashLines(speckled, { width: 96, height: 96, flash: flashWith({ lengthPercent: 100, lengthJitter: 0 }) });
    expect(lines).toHaveLength(182);
    expect(lineFingerprint(lines)).toBe("cacbefe7");
  });

  it("빈 선택과 1~2px 짜리 가는 띠는 선이 없다", () => {
    const geometry = { width: 64, height: 64, flash: DEFAULTS };
    expect(paintedCount(computeStudioSelectionInnerFlashCoverage(new Uint8ClampedArray(64 * 64), geometry))).toBe(0);
    expect(paintedCount(computeStudioSelectionInnerFlashCoverage(new Uint8ClampedArray(64 * 64).fill(127), geometry))).toBe(0);
    for (const thickness of [1, 2]) {
      const bar = rectMask(64, 64, [10, 53], [30, 29 + thickness]);
      expect(planStudioSelectionInnerFlashLines(bar, geometry), `${thickness}px`).toEqual([]);
      expect(paintedCount(computeStudioSelectionInnerFlashCoverage(bar, geometry)), `${thickness}px`).toBe(0);
    }
  });

  it("원판에서 선은 가운데를 향하고 간격은 경계 100px 당 밀도만큼이다", () => {
    const lines = planStudioSelectionInnerFlashLines(DISC.mask, discGeometry());
    const errors = lines.map((line) => {
      const dx = line.endX - line.startX;
      const dy = line.endY - line.startY;
      const cx = 80 - line.edgeX;
      const cy = 80 - line.edgeY;
      const cosine = (dx * cx + dy * cy) / (Math.sqrt(dx * dx + dy * dy) * Math.sqrt(cx * cx + cy * cy));
      return (Math.acos(Math.min(1, cosine)) * 180) / Math.PI;
    });
    expect(Math.max(...errors)).toBeLessThanOrEqual(8);
    expect(errors.reduce((sum, value) => sum + value, 0) / errors.length).toBeLessThanOrEqual(3);
    const expected = (2 * Math.PI * 60 * 12) / 100;
    expect(lines.length).toBeGreaterThanOrEqual(expected * 0.85);
    expect(lines.length).toBeLessThanOrEqual(expected * 1.15);
  });

  it("사각형 긴 변 가운데의 선은 가운데까지 거리의 45% 다", () => {
    const lines = planStudioSelectionInnerFlashLines(RECT.mask, { width: RECT.width, height: RECT.height, flash: flashWith({ lengthJitter: 0, offsetJitter: 0 }) });
    const topMiddle = lines.filter((line) => line.edgeY === 40.5 && line.edgeX > 150 && line.edgeX < 250);
    expect(topMiddle.length).toBeGreaterThanOrEqual(5);
    for (const line of topMiddle) expect(Math.abs(line.endY - line.edgeY - 27)).toBeLessThanOrEqual(1);
  });

  it("시작 위치 무작위는 선 길이에 비례해 안쪽으로 민다", () => {
    const flash = flashWith({ lengthJitter: 0, offsetJitter: 60 });
    const insets = planStudioSelectionInnerFlashLines(RECT.mask, { width: RECT.width, height: RECT.height, flash })
      .filter((line) => line.edgeY === 40.5 && line.edgeX > 150 && line.edgeX < 250)
      .map((line) => line.startY - line.edgeY);
    expect(insets.length).toBeGreaterThanOrEqual(5);
    // 길이 27px 의 0~60% 를 고르게 쓰므로 평균은 8.1px 근처다.
    const mean = insets.reduce((sum, value) => sum + value, 0) / insets.length;
    expect(mean).toBeGreaterThan(8.1 * 0.6);
    expect(mean).toBeLessThan(8.1 * 1.4);
  });

  it("떨어진 섬마다 제 크기에 맞는 길이로 그 섬의 가운데까지만 간다", () => {
    const mask = discMask(480, 320, [[60, 60, 25], [300, 190, 120]], false);
    const near = (line: StudioSelectionInnerFlashLine, x: number, y: number, radius: number) => Math.sqrt((line.edgeX - x) ** 2 + (line.edgeY - y) ** 2) <= radius;
    const islands = (lengthPercent: number, offsetJitter = 0) => {
      const lines = planStudioSelectionInnerFlashLines(mask, { width: 480, height: 320, flash: flashWith({ lengthPercent, lengthJitter: 0, offsetJitter }) });
      return { small: lines.filter((line) => near(line, 60, 60, 30)), big: lines.filter((line) => near(line, 300, 190, 125)) };
    };
    const mean = (lines: readonly StudioSelectionInnerFlashLine[]) => lines.reduce((sum, line) => sum + lineLength(line), 0) / lines.length;
    const atDefault = islands(45);
    expect(atDefault.small.length).toBeGreaterThan(0);
    expect(mean(atDefault.small)).toBeGreaterThanOrEqual(11.25 * 0.85);
    expect(mean(atDefault.small)).toBeLessThanOrEqual(11.25 * 1.15);
    expect(mean(atDefault.big)).toBeGreaterThanOrEqual(54 * 0.85);
    expect(mean(atDefault.big)).toBeLessThanOrEqual(54 * 1.15);
    const full = islands(100);
    expect(full.small.length).toBeGreaterThan(0);
    expect(full.big.length).toBeGreaterThan(0);
    for (const line of full.small) expect(Math.sqrt((line.endX - 60) ** 2 + (line.endY - 60) ** 2)).toBeLessThanOrEqual(5);
    for (const line of full.big) expect(Math.sqrt((line.endX - 300) ** 2 + (line.endY - 190) ** 2)).toBeLessThanOrEqual(15);
    // 시작 위치를 끝까지 밀어도 가운데 능선을 넘어 반대쪽으로 가지 않는다.
    const pushed = islands(100, 100);
    expect(pushed.small.length).toBeGreaterThan(0);
    for (const line of pushed.small) expect(Math.sqrt((line.endX - 60) ** 2 + (line.endY - 60) ** 2)).toBeLessThanOrEqual(5);
  });

  it("구멍 둘레에서도 선이 나와 구멍에서 멀어지는 쪽으로 뻗는다", () => {
    const lines = planStudioSelectionInnerFlashLines(RECT_HOLE.mask, { width: RECT_HOLE.width, height: RECT_HOLE.height, flash: DEFAULTS });
    const ring = lines.filter((line) => line.edgeX > 148 && line.edgeX < 252 && line.edgeY > 78 && line.edgeY < 122);
    expect(ring.length).toBeGreaterThanOrEqual(10);
    for (const line of ring) {
      expect((line.endX - line.startX) * (line.edgeX - 200) + (line.endY - line.startY) * (line.edgeY - 100)).toBeGreaterThan(0);
    }
  });

  it("캔버스 전체 선택은 캔버스 가장자리에서 선을 낸다", () => {
    const lines = planStudioSelectionInnerFlashLines(FULL.mask, { width: FULL.width, height: FULL.height, flash: DEFAULTS });
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      expect([0.5, 199.5].includes(line.edgeX) || [0.5, 99.5].includes(line.edgeY), `${line.edgeX},${line.edgeY}`).toBe(true);
    }
  });

  it("밀도·굵기·길이·가장 굵은 곳이 바라는 쪽으로 그림을 바꾼다", () => {
    const run = (patch: Partial<StudioSelectionInnerFlashOptions>) => computeStudioSelectionInnerFlashCoverage(DISC.mask, discGeometry(flashWith(patch)));
    expect(paintedCount(run({ density: 24 }))).toBeGreaterThan(paintedCount(run({ density: 6 })));
    expect(paintedCount(run({ lineWidthPx: 6 }))).toBeGreaterThan(paintedCount(run({ lineWidthPx: 1 })));
    const deepest = (coverage: Uint8ClampedArray) => coverage.reduce((max, value, index) => (value > 0 ? Math.max(max, discDepth(index)) : max), 0);
    expect(deepest(run({ lengthPercent: 60 }))).toBeGreaterThan(deepest(run({ lengthPercent: 20 })));
    const bandSum = (coverage: Uint8ClampedArray, from: number, to: number) => coverage.reduce((sum, value, index) => {
      const depth = discDepth(index);
      return depth >= from && depth < to ? sum + value : sum;
    }, 0);
    const edgeHeavy = run({ lengthJitter: 0, taperPosition: 0 });
    const innerHeavy = run({ lengthJitter: 0, taperPosition: 100 });
    expect(bandSum(edgeHeavy, 0, 2)).toBeGreaterThan(bandSum(innerHeavy, 0, 2));
    expect(bandSum(innerHeavy, 22, 27)).toBeGreaterThan(bandSum(edgeHeavy, 22, 27));
  });

  it("굵기·가장 굵은 곳은 선 배치를, 길이 설정은 고른 경계 점을 바꾸지 않는다", () => {
    const plan = (patch: Partial<StudioSelectionInnerFlashOptions>) => planStudioSelectionInnerFlashLines(DISC.mask, discGeometry(flashWith(patch)));
    expect(plan({ lineWidthPx: 8, taperPosition: 70 })).toEqual(plan({ lineWidthPx: 1 }));
    const edges = (lines: readonly StudioSelectionInnerFlashLine[]) => lines.map((line) => [line.edgeX, line.edgeY]);
    expect(edges(plan({ lengthPercent: 30 }))).toEqual(edges(plan({ lengthPercent: 80 })));
    for (const line of plan({ offsetJitter: 0 })) expect([line.startX, line.startY]).toEqual([line.edgeX, line.edgeY]);
    const shifted = planStudioSelectionInnerFlashLines(RECT.mask, { width: RECT.width, height: RECT.height, flash: flashWith({ offsetJitter: 60 }) });
    const inset = shifted.reduce((sum, line) => sum + Math.sqrt((line.startX - line.edgeX) ** 2 + (line.startY - line.edgeY) ** 2), 0) / shifted.length;
    expect(inset).toBeGreaterThan(3);
  });

  it("선 개수·작업량 상한에서 멈춘다", () => {
    const geometry = discGeometry();
    expect(planStudioSelectionInnerFlashLines(DISC.mask, geometry, { maxLines: 3, workBudget: Infinity })).toHaveLength(3);
    expect(paintedCount(computeStudioSelectionInnerFlashCoverage(DISC.mask, geometry, { maxLines: 3, workBudget: Infinity })))
      .toBeLessThan(paintedCount(computeStudioSelectionInnerFlashCoverage(DISC.mask, geometry)));
    // 작업량 상한에 걸리면 뒤에 오는 짧은 선도 고르지 않아, 남는 선은 섞은 순서의 앞부분이다.
    const wide = { width: 200, height: 200, flash: flashWith({ lengthPercent: 100, lineWidthPx: 20, lengthJitter: 100 }) };
    const wideMask = discMask(200, 200, [[100, 100, 90]], true);
    const all = planStudioSelectionInnerFlashLines(wideMask, wide, { maxLines: 20_000, workBudget: Infinity });
    const capped = planStudioSelectionInnerFlashLines(wideMask, wide, { maxLines: 20_000, workBudget: 60_000 });
    expect(capped.length).toBeGreaterThan(0);
    expect(capped.length).toBeLessThan(all.length);
    expect(capped).toEqual(all.slice(0, capped.length));
    expect(planStudioSelectionInnerFlashLines(DISC.mask, geometry, { maxLines: 20_000, workBudget: 0 })).toEqual([]);
    expect(paintedCount(computeStudioSelectionInnerFlashCoverage(DISC.mask, geometry, { maxLines: 20_000, workBudget: 0 }))).toBe(0);
  });

  it("마스크 크기가 다르거나 설정이 범위 밖이면 거절한다", () => {
    expect(() => computeStudioSelectionInnerFlashCoverage(new Uint8ClampedArray(10), discGeometry())).toThrow(RangeError);
    expect(() => computeStudioSelectionInnerFlashCoverage(DISC.mask, discGeometry(flashWith({ density: 0 })))).toThrow(RangeError);
  });
});
