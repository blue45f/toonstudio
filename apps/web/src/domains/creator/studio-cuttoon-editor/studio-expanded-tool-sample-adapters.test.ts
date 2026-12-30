// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { isDeferredEcosystemModule, loadEcosystemModule, type StudioEcosystemLoaderId } from "./studio-ecosystem-lazy-registry";
import { STUDIO_EXPANDED_TOOL_COMMIT_EVENT } from "./studio-expanded-tool-live-adapters";
import {
  EXPANDED_ENGINE_SAMPLE_ADAPTER_IDS,
  getExpandedEngineSampleAdapter,
  runExpandedEngineSampleAdapter,
  type ExpandedSampleParamMap,
} from "./studio-expanded-tool-sample-adapters";

// 엔진 15종 예시 실행(REA 14회차): 실제 엔진 모듈을 예시 데이터로 실행하되, 작업 사본·commit 이벤트에는 아무것도 쓰지 않고
// 사용자 컷·레이어에 반영했다고 말하지 않는다.

const CLAIMS_APPLIED = /반영했어요|적용했어요|복원했어요|커밋했어요|바인딩했어요|실스토어|활성 컷/u;

async function loadEngine(loaderId: StudioEcosystemLoaderId): Promise<Record<string, unknown>> {
  const mod = await loadEcosystemModule(loaderId);
  if (isDeferredEcosystemModule(mod)) throw new Error(`${loaderId}: 지연 모듈이라 실행할 수 없어요`);
  return mod;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function runExample(loaderId: StudioEcosystemLoaderId, params: ExpandedSampleParamMap = {}) {
  const report = runExpandedEngineSampleAdapter(loaderId, await loadEngine(loaderId), params);
  expect(report.status, report.errorMessage).toBe("ok");
  expect(report.jsonPreview.length).toBeLessThanOrEqual(1400);
  const result: unknown = JSON.parse(report.jsonPreview);
  if (!isRecord(result)) throw new Error("예시 결과가 객체가 아니에요.");
  return { result, summary: report.summaryValues };
}

function decodeAlpha(value: unknown): number[] {
  if (typeof value !== "string" || !/^[a-f0-9]{512}$/u.test(value)) {
    throw new Error("16×16 예시의 알파 값이 올바르지 않아요.");
  }
  return Array.from({ length: 256 }, (_, index) => Number.parseInt(value.slice(index * 2, index * 2 + 2), 16));
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("확장 도구 엔진 예시 실행 어댑터", () => {
  it("15종 모두 실제 엔진 모듈을 예시 데이터로 실행하고, 작업 사본·commit 이벤트에는 아무것도 쓰지 않는다", async () => {
    expect(EXPANDED_ENGINE_SAMPLE_ADAPTER_IDS).toHaveLength(15);
    const modules = new Map<StudioEcosystemLoaderId, Record<string, unknown>>();
    for (const loaderId of EXPANDED_ENGINE_SAMPLE_ADAPTER_IDS) modules.set(loaderId, await loadEngine(loaderId));

    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const events: Event[] = [];
    const onEvent = (event: Event) => events.push(event);
    window.addEventListener(STUDIO_EXPANDED_TOOL_COMMIT_EVENT, onEvent);
    try {
      for (const [loaderId, mod] of modules) {
        const report = runExpandedEngineSampleAdapter(loaderId, mod);
        expect(report.status, `${loaderId}: ${report.errorMessage ?? ""}`).toBe("ok");
        expect(typeof mod[report.invokedExportName ?? ""], `${loaderId}가 알린 함수가 모듈에 있어야 해요`).toBe("function");
        expect(report.summary?.[0], loaderId).toMatch(/^studio\.expandedToolSample\./u);
      }
    } finally {
      window.removeEventListener(STUDIO_EXPANDED_TOOL_COMMIT_EVENT, onEvent);
    }
    expect(setItem).not.toHaveBeenCalled();
    expect(events).toEqual([]);
    expect(localStorage.length).toBe(0);
  }, 20_000);

  it("선 전체를 단순화하고 허용 오차에 따라 실제로 남은 점과 제거한 점 수를 돌려준다", async () => {
    const id = "vector-surgery-engine";
    expect(getExpandedEngineSampleAdapter(id)?.controls.map(control => control.key)).toEqual(["tolerancePx"]);
    const fine = await runExample(id, { tolerancePx: 1 });
    const coarse = await runExample(id, { tolerancePx: 8 });
    expect(fine.result.originalPoints).toEqual([0, 0, 12, 3, 24, 1, 36, 4, 48, 0, 60, 2]);
    expect(fine.result.simplifiedPoints).toEqual(fine.result.originalPoints);
    expect(coarse.result.originalPoints).toEqual(fine.result.originalPoints);
    expect(coarse.result.simplifiedPoints).toEqual([0, 0, 60, 2]);
    expect(coarse.summary).toMatchObject({ tolerancePx: 8, removedVertices: 4 });
  });

  it("목록에 있는 모든 선폭 프리셋으로 원본 엔진의 좌우 폭을 보여 준다", async () => {
    const id = "variable-width-tool-engine";
    const control = getExpandedEngineSampleAdapter(id)?.controls.find(item => item.key === "presetId");
    if (control?.kind !== "select") throw new Error("선폭 프리셋이 없어요.");
    const { WEBTOON_WIDTH_PROFILE_PRESETS, applyWidthProfilePreset } = await import("../vector/studio-variable-width-tool");
    const presets = new Set<string>();
    for (const { value } of control.options) {
      const preset = WEBTOON_WIDTH_PROFILE_PRESETS.find(item => item.id === value);
      if (!preset) throw new Error(`엔진에 없는 프리셋 ${value}`);
      const { result } = await runExample(id, { presetId: value, baseWidthPx: 14 });
      const expected = applyWidthProfilePreset(preset, 14).map(({ t, leftWidthPx, rightWidthPx }) => ({ t, leftWidthPx, rightWidthPx }));
      expect(result).toMatchObject({ presetId: value, baseWidthPx: 14, samples: expected });
      presets.add(JSON.stringify(result.samples));
    }
    expect(presets.size).toBe(control.options.length);
    expect(presets.size).toBeGreaterThanOrEqual(4);
  });

  it("평면 도형에서 무한한 바깥 면을 빼고 4px 틈새를 닫을 때만 면이 늘어난다", async () => {
    const id = "planar-shape-builder-engine";
    expect(getExpandedEngineSampleAdapter(id)?.controls.map(control => control.key)).toEqual(["gapClosePx"]);
    for (const [gapClosePx, faceCount] of [["0", 2], ["2", 2], ["5", 3], ["12", 3]] as const) {
      const { result, summary } = await runExample(id, { gapClosePx });
      expect(summary.faceCount).toBe(faceCount);
      expect(result.faceCount).toBe(faceCount);
      expect(result.polygons).toHaveLength(faceCount);
      if (!Array.isArray(result.polygons)) throw new Error("영역의 꼭짓점이 없어요.");
      for (const polygon of result.polygons) {
        expect(polygon.length).toBeGreaterThanOrEqual(6);
        expect(polygon.length % 2).toBe(0);
        expect(polygon.every(Number.isFinite)).toBe(true);
      }
    }
  });

  it("반복 횟수는 PatchMatch가 실제로 한 단계에서 수행한 횟수와 일치한다", async () => {
    for (const iterations of [1, 6]) {
      const { result, summary } = await runExample("patchmatch-inpaint-engine", { iterations, patchRadius: 2 });
      expect(result).toMatchObject({
        iterationsPerLevel: iterations, stats: { holePixelCount: 2, patchRadius: 2 },
        filledRgba: [210, 210, 210, 255, 210, 210, 210, 255],
      });
      expect(summary.iterations).toBe(iterations);
    }
  });

  it("겹친 두 사각형의 불리언 연산마다 다른 마스크가 나오고 페더를 주면 경계가 부드러워진다", async () => {
    const id = "vector-mask-engine";
    for (const [operation, area] of [["union", 112], ["subtract", 48], ["intersect", 16], ["exclude", 96]] as const) {
      const { result } = await runExample(id, { operation, featherPx: 0 });
      const alpha = decodeAlpha(result.alphaHex);
      expect(alpha.filter(n => n === 255)).toHaveLength(area);
      expect(alpha.every(n => n === 0 || n === 255)).toBe(true);
      expect(alpha[3 * 16 + 3]).toBe(operation === "intersect" ? 0 : 255);
      expect(alpha[7 * 16 + 7]).toBe(operation === "union" || operation === "intersect" ? 255 : 0);
    }
    const blurred = await runExample(id, { operation: "union", featherPx: 2 });
    expect(decodeAlpha(blurred.result.alphaHex).some(n => n > 0 && n < 255)).toBe(true);
  });

  it("톤의 선 수와 농도, 무늬별 알파 값이 16×16 엔진 렌더 결과와 일치한다", async () => {
    const id = "screentone-live-mask-engine";
    const { createLiveScreentoneMaskLayer, renderLiveScreentoneToRgba } = await import("../screentone/studio-screentone-live-mask");
    const lineControl = getExpandedEngineSampleAdapter(id)?.controls.find(control => control.key === "lpi");
    expect(lineControl).toMatchObject({ kind: "range", max: 60 });
    const patterns = new Set<unknown>();
    for (const [spotShape, kind] of [["circle", "dot"], ["line", "line"], ["noise", "sand"]] as const) {
      const { result, summary } = await runExample(id, { lpi: 40, densityPct: 65, spotShape });
      const layer = createLiveScreentoneMaskLayer({
        params: { kind, lines: 40, density: 65 },
        selection: { kind: "rect", x: 0, y: 0, width: 16, height: 16, canvasWidth: 16, canvasHeight: 16 },
      });
      const expected = renderLiveScreentoneToRgba(layer);
      expect(decodeAlpha(result.alphaHex)).toEqual(Array.from(expected.data).filter((_, index) => index % 4 === 3));
      expect(result.moire).toEqual(expected.moire);
      expect(summary).toMatchObject({ lpi: 40, densityPct: 65, spotShape });
      patterns.add(result.alphaHex);
    }
    expect(patterns.size).toBe(3);
  });

  it("퍼포밍 트랙에 좌표와 양방향 회전 각도가 남는다", async () => {
    const { result, summary } = await runExample("live-performing-recorder-engine");
    expect(summary.keyCount).toBe(4);
    expect(result.motionKeyframes).toMatchObject([
      { atSeconds: 0, values: { x: 0, y: 0, rotationDeg: 0 } },
      { atSeconds: 0.25, values: { x: 24, y: -6, rotationDeg: 1.2 } },
      { atSeconds: 0.6, values: { x: 64, y: -14, rotationDeg: -0.8 } },
      { atSeconds: 1, values: { x: 96, y: 0, rotationDeg: 0 } },
    ]);
  });

  it("클릭 통과를 꺼도 레퍼런스의 불투명도와 흑백 설정을 유지한다", async () => {
    for (const clickThrough of [true, false]) {
      const { result, summary } = await runExample("reference-pro-overlay-engine", { opacityPct: 35, grayscale: true, clickThrough });
      expect(result.cssProjection).toEqual({ opacity: 0.35, filter: "grayscale(100%)", pointerEvents: clickThrough ? "none" : "auto" });
      expect(summary.opacityPct).toBe(35);
    }
  });

  it("Rive 어댑터는 고른 조이스틱·스크롤·SFX 값으로 예시 상태머신을 계산한다", async () => {
    const report = runExpandedEngineSampleAdapter("planned-rive-state-machine", await loadEngine("planned-rive-state-machine"), {
      joystickX: 80, joystickY: -50, scrollPct: 75, voicePct: 60, sfxTrigger: "impact_sfx",
    });
    expect(report.status).toBe("ok");
    expect(report.summaryValues).toMatchObject({ x: "0.8", y: "-0.5", scrollPct: 75, sfxTrigger: "impact_sfx" });
    expect(report.jsonPreview).toContain("impact_sfx");
  });

  it("이름·설명·요약 문구는 예시 데이터로 실행했다고만 말하고 사용자 컷·레이어에 반영했다고 하지 않는다", async () => {
    for (const loaderId of EXPANDED_ENGINE_SAMPLE_ADAPTER_IDS) {
      const adapter = getExpandedEngineSampleAdapter(loaderId);
      expect(adapter, loaderId).toBeDefined();
      if (!adapter) continue;
      expect(`${adapter.title[1]} ${adapter.description[1]}`, loaderId).not.toMatch(CLAIMS_APPLIED);
      expect(adapter.description[1], loaderId).toMatch(/예시/u);
      const report = runExpandedEngineSampleAdapter(loaderId, await loadEngine(loaderId));
      expect(report.summary?.[1] ?? "", loaderId).not.toMatch(CLAIMS_APPLIED);
    }
  }, 20_000);

  it("어댑터가 없는 도구나 실행 중 예외는 오류 보고로 돌려준다", () => {
    const missing = runExpandedEngineSampleAdapter("head-mixer-3d-panel", {});
    expect(missing).toMatchObject({ status: "error", invokedExportName: null, summary: null });
    const thrown = runExpandedEngineSampleAdapter("patchmatch-inpaint-engine", {});
    expect(thrown.status).toBe("error");
    expect(thrown.errorMessage).toBeTruthy();
  });

  it("어댑터 소스는 800줄 이하이고 저장소·이벤트에 쓰는 코드와 금지 패턴이 없다", () => {
    const src = readFileSync(resolve(__dirname, "./studio-expanded-tool-sample-adapters.ts"), "utf8");
    expect(src.split("\n").length).toBeLessThanOrEqual(800);
    expect(src).not.toMatch(/\.setItem\(|\.removeItem\(|dispatchEvent\(|writeExpandedLiveWorkspace|commitExpandedLiveWorkspace/u);
    expect(src).not.toContain("@ts-ignore");
    expect(src).not.toContain("@ts-nocheck");
    expect(src).not.toContain("eslint-disable");
    expect(src).not.toMatch(/:\s*any\b/u);
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });
});
