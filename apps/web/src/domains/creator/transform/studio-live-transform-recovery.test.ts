import { readFileSync } from "node:fs";

import { afterEach, describe, expect, it, vi } from "vitest";

import {
  retainStudioKonvaTransformCleanupRecovery,
  studioKonvaDrawTransformRecoveryPendingForElement,
} from "./studio-live-transform-recovery";
import * as dragLayer from "../workspace/single-object-drag-layer";

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("캔버스와 변형 도구의 복구 상태", () => {
  it("문서 레이어에서 변형 어댑터 전체를 정적으로 가져오지 않는다", () => {
    const documentLayer = readFileSync(new URL("../canvas/StudioCanvasViewportDocumentLayer.tsx", import.meta.url), "utf8");
    const recovery = readFileSync(new URL("./studio-live-transform-recovery.ts", import.meta.url), "utf8");
    expect(documentLayer).toContain('from "../transform/studio-live-transform-recovery"');
    expect(documentLayer).not.toContain('from "../studio-live-transform-gesture-konva"');
    expect(recovery).not.toContain('from "../studio-live-transform-gesture-konva"');
  });

  it("한 요소에 남은 정리 작업만 다시 시도하고 완료된 다른 요소는 바로 풀어 준다", () => {
    vi.useFakeTimers();
    const retry = vi.fn().mockImplementationOnce(() => { throw new Error("아직 복구 중"); });
    const done = vi.fn();
    retainStudioKonvaTransformCleanupRecovery("a", retry);
    retainStudioKonvaTransformCleanupRecovery("a", done);
    retainStudioKonvaTransformCleanupRecovery("b", done);

    expect(studioKonvaDrawTransformRecoveryPendingForElement("a")).toBe(true);
    expect(studioKonvaDrawTransformRecoveryPendingForElement("b")).toBe(true);
    expect(studioKonvaDrawTransformRecoveryPendingForElement("c")).toBe(false);
    expect(vi.getTimerCount()).toBe(1);
    vi.advanceTimersByTime(16);
    expect(studioKonvaDrawTransformRecoveryPendingForElement("a")).toBe(true);
    expect(studioKonvaDrawTransformRecoveryPendingForElement("b")).toBe(false);
    vi.advanceTimersByTime(31);
    expect(retry).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(retry).toHaveBeenCalledTimes(2);
    expect(done).toHaveBeenCalledTimes(2);
    expect(studioKonvaDrawTransformRecoveryPendingForElement("a")).toBe(false);
    expect(vi.getTimerCount()).toBe(0);

    retainStudioKonvaTransformCleanupRecovery("c", done);
    vi.advanceTimersByTime(16);
    expect(studioKonvaDrawTransformRecoveryPendingForElement("c")).toBe(false);
  });

  it("변형 정리가 끝나도 드래그 레이어가 복구 중인 요소는 차단한다", () => {
    vi.useFakeTimers();
    const pending = vi.spyOn(dragLayer, "studioSingleObjectDragLayerRecoveryPendingForElement")
      .mockImplementation((elementId) => elementId === "stroke");
    retainStudioKonvaTransformCleanupRecovery("stroke", vi.fn());
    vi.advanceTimersByTime(16);
    expect(studioKonvaDrawTransformRecoveryPendingForElement("stroke")).toBe(true);
    expect(studioKonvaDrawTransformRecoveryPendingForElement("other")).toBe(false);
    pending.mockReturnValue(false);
    expect(studioKonvaDrawTransformRecoveryPendingForElement("stroke")).toBe(false);
  });
});
