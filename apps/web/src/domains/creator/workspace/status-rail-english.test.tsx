// @vitest-environment jsdom

/** 영어 화면의 상태 점·안전 모드·저장과 GPU 알림·획 복구에, 엔진이 만든 말까지 한국어가 남지 않는지 지킨다. */

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { hangulOnScreen, showStudioIn } from "../__fixtures__/studio-english-screen.test-support";
import { createStudioAutosaveBusyRetry, resetStudioAutosaveBusyRetryBackoff } from "../storage/autosave-busy-retry";
import {
  configureStudioStorageRecovery,
  reclaimStudioStorage,
  reportStudioAutosaveFailure,
  reportStudioSaveAuthorityDegraded,
  resetStudioStorageRecoveryRuntime,
} from "../storage/storage-recovery-runtime";
import { recordStudioDrawingStabilityCounts, resetStudioDrawingStabilityTelemetryForTests } from "../studio-cuttoon-editor/studio-cuttoon-drawing-stability-telemetry";
import { enterStudioSafeMode, resetStudioReliabilityStatus } from "../studio-reliability-status-store";
import { StudioReliabilityStatusRail } from "../StudioReliabilityStatusRail";

import {
  recordStudioRejectedStroke,
  resetStudioRejectedStrokeRecovery,
  setStudioRejectedStrokeRestorer,
  STUDIO_REJECTED_STROKE_RECOVERY_LIMIT,
} from "./rejected-stroke-recovery";
import { restoreStudioRejectedStrokeIntoDocument, studioRejectedLiveSurfaceMessage } from "./rejected-stroke-recovery-host";
import { disposeStudioSafeModeRuntime, ensureStudioSafeModeRuntime } from "./safe-mode-runtime";

import type { DrawEl } from "../studio-element-model";
import type { StudioOpfsRecoveryRuntime } from "../studio-opfs-recovery-runtime";

const HANGUL = /[가-힣]/u;
const line = (id: string) => ({
  id, type: "draw", kind: "freehand", mode: "pen", points: [0, 0, 10, 10, 20, 18], pressures: [0.5, 0.5, 0.5], stroke: "#111827", strokeWidth: 6,
}) as unknown as DrawEl;
const settle = () => act(async () => { for (let i = 0; i < 12; i += 1) await Promise.resolve(); });

beforeEach(() => showStudioIn("en"));
afterEach(() => {
  cleanup();
  disposeStudioSafeModeRuntime();
  resetStudioStorageRecoveryRuntime();
  resetStudioAutosaveBusyRetryBackoff();
  resetStudioRejectedStrokeRecovery();
  resetStudioDrawingStabilityTelemetryForTests();
  resetStudioReliabilityStatus();
  showStudioIn("ko");
});

/** 상태 점을 눌러 자세한 상태까지 펼친 화면에 한글이 없는지 본다. */
function expectEnglishRail() {
  const chip = document.querySelector<HTMLElement>("[data-studio-reliability-chip]")!;
  if (chip.getAttribute("aria-expanded") !== "true") fireEvent.click(chip);
  expect(document.getElementById("studio-reliability-detail")).not.toBeNull();
  expect(hangulOnScreen(document.body)).toEqual([]);
}

describe("영어 화면의 상태 줄", () => {
  it("아무 일이 없을 때와 드로잉 보호가 일했을 때의 자세한 상태를 영어로 보인다", () => {
    render(<StudioReliabilityStatusRail />);
    expect(screen.getByRole("button", { name: "Saving, GPU, and storage · All good" })).toBeTruthy();
    expectEnglishRail();
    act(() => recordStudioDrawingStabilityCounts({ tailSpikesSuppressed: 2, palmTouchesIsolated: 1, interruptedStrokesSalvaged: 1, coalescedSamplesDecimated: 40 }));
    expect(screen.getByText("Stray tails fixed: 2 · Broken strokes saved: 1 · Palm touches blocked: 1 · Extra points merged: 40")).toBeTruthy();
    expectEnglishRail();
  });

  it("GPU가 끊겼다가 돌아올 때와 끝내 못 쓸 때의 알림을 영어로 보인다", async () => {
    const waiting: (() => void)[] = [];
    let time = 0;
    let back = false;
    const clock = { now: () => (time += 1), schedule: (run: () => void) => waiting.push(run), cancel: () => undefined };
    const runtime = ensureStudioSafeModeRuntime({ clock, subscribeDeviceLoss: () => () => undefined, acquireDevice: async () => (back ? {} : null), permanentDemotionThreshold: 2 });
    render(<StudioReliabilityStatusRail />);
    runtime.announceGpuLoss("device-removed");
    await settle();
    expect(screen.getAllByText("The GPU renderer you chose isn't available right now").length).toBeGreaterThan(0);
    expectEnglishRail();
    back = true;
    while (waiting.length > 0) { act(() => waiting.shift()!()); await settle(); }
    expect(screen.getAllByText("GPU acceleration is back on").length).toBeGreaterThan(0);
    expectEnglishRail();
    runtime.announceGpuLoss("device-removed");
    await settle();
    expect(screen.getAllByText("The GPU renderer you chose can't be used in this session").length).toBeGreaterThan(0);
    expectEnglishRail();
  });

  it("저장이 막히거나 실패한 까닭을 영어로 보이고, 한국어로만 적힌 까닭은 보이지 않는다", async () => {
    vi.useFakeTimers();
    try {
      render(<StudioReliabilityStatusRail />);
      const retry = createStudioAutosaveBusyRetry({ isCurrent: () => true, requestRetry: vi.fn() });
      act(() => retry.schedule());
      expect(screen.getAllByText("Waiting for another save to finish").length).toBeGreaterThan(0);
      expectEnglishRail();
      retry.dispose();
    } finally {
      vi.useRealTimers();
    }
    await act(() => reportStudioAutosaveFailure(new Error("원고를 저장하지 못했습니다.")));
    expect(screen.getByText("Unknown error — export your work to a file to be safe.")).toBeTruthy();
    expectEnglishRail();
    act(() => reportStudioSaveAuthorityDegraded(new AggregateError([new Error("disk detached"), new Error("한국어 까닭")])));
    expect(screen.getByText("disk detached — your work is only in this tab's memory. Export it to a file to be safe.")).toBeTruthy();
    expectEnglishRail();
  });

  it.each<[string, (() => Promise<{ removedPaths: string[]; freedBytes: number }>) | null]>([
    ["비우기 성공", async () => ({ removedPaths: ["a"], freedBytes: 1_200_000 })],
    ["비울 것 없음", async () => ({ removedPaths: [], freedBytes: 0 })],
    ["비우기 실패", () => Promise.reject(new Error("한국어 까닭"))],
    ["저장소 열기 실패", null],
  ])("저장 공간 %s 알림을 영어로 보인다", async (_name, cleanup) => {
    configureStudioStorageRecovery({
      createRuntime: async () => (cleanup ? { cleanupQuota: cleanup, installPageHideFlush: () => () => undefined } as unknown as StudioOpfsRecoveryRuntime : null),
      pageHideTarget: null,
      now: () => 1,
    });
    render(<StudioReliabilityStatusRail />);
    act(() => enterStudioSafeMode("storage-pressure", 1));
    await act(() => reclaimStudioStorage());
    expect(document.querySelector('[data-studio-reliability-signal="storage"]')?.textContent).toBeTruthy();
    expectEnglishRail();
  });

  it("보관한 획의 엔진 이름과 복구하지 못한 까닭을 영어로 보인다", () => {
    render(<StudioReliabilityStatusRail />);
    act(() => {
      for (let i = 0; i <= STUDIO_REJECTED_STROKE_RECOVERY_LIMIT; i += 1) {
        recordStudioRejectedStroke({ stroke: line(`stroke-${i}`), pageId: "page-1", provider: ["WebGPU 라이브 잉크", "페이지 동기화", "포인터 세션 복구", "선택한 렌더러 입력 준비"][i % 4]!, reason: ["준비 중 보관한 원본 입력이에요.", "device-lost", "렌더러가 적은 까닭"][i % 3]!, at: i });
      }
      setStudioRejectedStrokeRestorer((record) => restoreStudioRejectedStrokeIntoDocument(record, "page-2", () => true));
    });
    expect(document.querySelectorAll("[data-studio-rejected-stroke-notice]")).toHaveLength(STUDIO_REJECTED_STROKE_RECOVERY_LIMIT);
    fireEvent.click(screen.getAllByRole("button", { name: "Restore stroke" })[0]!);
    expect(document.querySelector("[data-studio-rejected-stroke-outcome]")?.textContent).toBe("This stroke is from another page. Go to that page and restore it there.");
    expectEnglishRail();
  });

  it("획의 미리보기가 멈췄다는 안내도 영어이고, 한국어 설명을 붙이지 않는다", () => {
    for (const salvaged of [true, false]) {
      const message = studioRejectedLiveSurfaceMessage("WebGPU 라이브 잉크", "GPU 연결이 끊겼습니다.", salvaged);
      expect(message).toMatch(/^WebGPU live ink isn't available anymore/u);
      expect(message).not.toMatch(HANGUL);
    }
  });
});
