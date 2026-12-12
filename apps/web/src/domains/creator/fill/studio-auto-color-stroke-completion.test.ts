import { describe, expect, it, vi } from "vitest";
import type { SetStateAction } from "react";

import type { El } from "../studio-element-model";
import { cloneStudioAutoColorHintsWorkerRequest } from "../studio-auto-color-hints-worker-protocol";
import type { StudioAutoColorHintRgba } from "../studio-auto-color-hints";
import type { StudioAutoColorCanvasSeedHit } from "../studio-auto-color-hints-canvas-seed";
import { finishStudioAutoColorCanvasStroke } from "./studio-auto-color-canvas-stroke";
import { createStudioAutoColorPreviewHit, finishStudioAutoColorStroke } from "./studio-auto-color-stroke-completion";
import { createStudioAutoColorStrokeHintsState, ingestStudioAutoColorStrokeHints, resetStudioAutoColorStrokeHints } from "./studio-auto-color-stroke-hints";

const color: StudioAutoColorHintRgba = [190, 40, 20, 255];
const changedColor: StudioAutoColorHintRgba = [0, 80, 190, 255];
const image: Extract<El, { type: "image" }> = { id: "line", type: "image", src: "line.png", x: 10, y: 20, width: 100, height: 100, rotation: 0 };
const input = { image, pixelWidth: 100, pixelHeight: 100, nonce: 11 };

describe("자동채색 힌트 획 완료", () => {
  it("탭은 누를 때 미리보기만 만들고 손을 뗄 때 정확히 한 번 완료한다", () => {
    const preview = createStudioAutoColorPreviewHit({ x: 10, y: 10 }, 11);
    const down = ingestStudioAutoColorStrokeHints(createStudioAutoColorStrokeHintsState(), [preview], color);
    expect(down.seeds).toHaveLength(1);
    expect(down.completedRevision).toBe(0);
    const finish = finishStudioAutoColorStroke({ ...input, documentPoints: [20, 30], eventType: "pointerup" });
    const up = ingestStudioAutoColorStrokeHints(down, finish.hits, changedColor);
    expect(up.seeds).toHaveLength(1);
    expect(up.seeds[0]).toMatchObject({ x: 10, y: 10, color });
    expect(up.pending).toBeNull();
    expect(up.completedRevision).toBe(1);
    expect(ingestStudioAutoColorStrokeHints(up, finish.hits, color)).toBe(up);
  });

  it("소수점 탭과 가장자리에서 완료한 힌트가 Worker의 정수 픽셀 계약을 만족한다", () => {
    const finish = finishStudioAutoColorStroke({
      ...input, documentPoints: [20.45, 30.9, 110, 120], eventType: "pointerup",
    });
    const state = ingestStudioAutoColorStrokeHints(createStudioAutoColorStrokeHintsState(), finish.hits, color);
    const decoded = cloneStudioAutoColorHintsWorkerRequest({
      image: { width: 100, height: 100, data: new Uint8ClampedArray(100 * 100 * 4) },
      seeds: state.seeds,
    });
    expect(decoded.seeds.map(seed => [seed.x, seed.y])).toEqual([[10, 10], [99, 99]]);
    expect(state.completedRevision).toBe(1);
  });

  it("드래그의 전체 표본은 down 한 점을 대체하고 한 번만 완료한다", () => {
    const down = ingestStudioAutoColorStrokeHints(createStudioAutoColorStrokeHintsState(),
      [createStudioAutoColorPreviewHit({ x: 10, y: 10 }, 11)], color);
    const finish = finishStudioAutoColorStroke({ ...input, documentPoints: [20, 30, 40, 30, 70, 30], eventType: "pointerup" });
    const up = ingestStudioAutoColorStrokeHints(down, finish.hits, color);
    expect(up.seeds.map(seed => [seed.x, seed.y])).toEqual([[10, 10], [30, 10], [60, 10]]);
    expect(up.completedRevision).toBe(1);
    expect(finish.nonce).toBe(14);
  });

  it("정본 캔버스 어댑터의 cancel은 미리보기만 없애고 뒤늦은 up도 적용하지 않는다", () => {
    let state = ingestStudioAutoColorStrokeHints(createStudioAutoColorStrokeHintsState(),
      [createStudioAutoColorPreviewHit({ x: 10, y: 10 }, 11)], color);
    let batchCount = 0;
    const port: Parameters<typeof finishStudioAutoColorCanvasStroke>[0] = {
      autoColorScribbleStrokeRef: { current: { points: [20, 30, 40, 30], lastDocX: 40, lastDocY: 30 } },
      autoColorPlanImageSizeRef: { current: { width: 100, height: 100 } },
      autoColorCanvasSeedNonceRef: { current: 11 },
      selected: image, autoColorScribbleCanvasArmed: true,
      setAutoColorCanvasSeedHit: vi.fn(),
      setAutoColorCanvasSeedHits(value: SetStateAction<StudioAutoColorCanvasSeedHit[] | null>) {
        if (typeof value === "function") throw new Error("테스트는 실제 종료 표본 배열을 받아야 해요.");
        if (value) { batchCount += 1; state = ingestStudioAutoColorStrokeHints(state, value, color); }
      },
    };
    expect(finishStudioAutoColorCanvasStroke(port, "pointercancel")).toBe(true);
    expect(port.autoColorScribbleStrokeRef.current).toBeNull();
    expect(state.seeds).toHaveLength(0);
    expect(state.completedRevision).toBe(0);
    expect(finishStudioAutoColorCanvasStroke(port, "pointerup")).toBe(false);
    const late = finishStudioAutoColorStroke({ ...input, documentPoints: [20, 30], eventType: "pointerup" });
    expect(ingestStudioAutoColorStrokeHints(state, late.hits, color)).toBe(state);
    expect(batchCount).toBe(1);
  });

  it("힌트 도구를 끈 뒤의 종료는 취소 표식만 내고 실제 펜의 후속 finish를 가로채지 않는다", () => {
    const batches: (readonly StudioAutoColorCanvasSeedHit[])[] = [];
    const port: Parameters<typeof finishStudioAutoColorCanvasStroke>[0] = {
      autoColorScribbleStrokeRef: { current: { points: [20, 30, 40, 30], lastDocX: 40, lastDocY: 30 } },
      autoColorPlanImageSizeRef: { current: { width: 100, height: 100 } },
      autoColorCanvasSeedNonceRef: { current: 11 },
      selected: image, autoColorScribbleCanvasArmed: false, setAutoColorCanvasSeedHit: vi.fn(),
      setAutoColorCanvasSeedHits(value: SetStateAction<StudioAutoColorCanvasSeedHit[] | null>) {
        if (typeof value === "function") throw new Error("종료 표본 배열이 필요해요.");
        if (value) batches.push(value);
      },
    };
    expect(finishStudioAutoColorCanvasStroke(port, "pointerup")).toBe(false);
    expect(port.autoColorScribbleStrokeRef.current).toBeNull();
    expect(batches).toHaveLength(1);
    expect(batches[0]?.map(hit => hit.phase)).toEqual(["cancelled"]);
  });

  it("선화 전환 뒤 늦은 종료를 거절하고 새 선화에서 시작한 획은 받는다", () => {
    const down = ingestStudioAutoColorStrokeHints(createStudioAutoColorStrokeHintsState(),
      [createStudioAutoColorPreviewHit({ x: 10, y: 10 }, 11)], color);
    const reset = resetStudioAutoColorStrokeHints(down, [], true);
    const old = finishStudioAutoColorStroke({ ...input, documentPoints: [20, 30], eventType: "pointerup" });
    expect(ingestStudioAutoColorStrokeHints(reset, old.hits, color)).toBe(reset);
    const next = ingestStudioAutoColorStrokeHints(reset, [createStudioAutoColorPreviewHit({ x: 20, y: 10 }, 15)], color);
    const finish = finishStudioAutoColorStroke({ ...input, nonce: 15, documentPoints: [30, 30], eventType: "pointerup" });
    const accepted = ingestStudioAutoColorStrokeHints(next, finish.hits, color);
    expect(accepted.completedRevision).toBe(1);
    expect(accepted.seeds).toHaveLength(1);
  });

  it("기존 phase 없는 표본은 수동 힌트로 보존하고 자동 완료로 세지 않는다", () => {
    const hits: StudioAutoColorCanvasSeedHit[] = [{ x: 1, y: 2, nonce: 3 }, { x: 5, y: 8, nonce: 4 }];
    const next = ingestStudioAutoColorStrokeHints(createStudioAutoColorStrokeHintsState(), hits, color);
    expect(next.seeds).toHaveLength(2);
    expect(next.completedRevision).toBe(0);
    expect(ingestStudioAutoColorStrokeHints(next, hits, color)).toBe(next);
  });
});
