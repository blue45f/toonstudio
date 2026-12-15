// @vitest-environment jsdom

import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  isOptionalStudioOfflineAssetPath,
  STUDIO_OFFLINE_MAX_DOWNLOAD_BYTES,
  STUDIO_OFFLINE_MAX_RESOURCE_BYTES,
} from "@/shared/lib/studio-offline-protocol";
import { SqliteUnavailableError } from "../workspace/local-database";
import { StudioLocalDatabaseWorkerLockError } from "../workspace/local-database-worker-lock";
import { isStudioLocalDatabaseSoftDegradeError } from "../workspace/local-database-ownership";
import {
  getStudioRejectedStrokeRecords,
  recordStudioRejectedStroke,
  resetStudioRejectedStrokeRecovery,
  setStudioRejectedStrokeRestorer,
} from "../workspace/rejected-stroke-recovery";
import { resetStudioReliabilityStatus } from "../studio-reliability-status-store";
import { StudioReliabilityStatusRail } from "../StudioReliabilityStatusRail";
import { collectLoadedStudioResources } from "./studio-offline-client";

afterEach(() => {
  cleanup();
  resetStudioReliabilityStatus();
  resetStudioRejectedStrokeRecovery();
  vi.restoreAllMocks();
});

describe("오프라인 준비 오탐 방지 및 대용량/선택적 에셋 필터링", () => {
  it("대용량 3D/ML WASM 및 선택적 lazy 청크 경로를 정확히 식별하고 코어 번들은 제외하지 않는다", () => {
    expect(STUDIO_OFFLINE_MAX_RESOURCE_BYTES).toBe(8 * 1024 * 1024);
    expect(STUDIO_OFFLINE_MAX_DOWNLOAD_BYTES).toBe(32 * 1024 * 1024);

    expect(isOptionalStudioOfflineAssetPath("/assets/opencascade.full.wasm")).toBe(true);
    expect(isOptionalStudioOfflineAssetPath("/ort-wasm-simd-threaded.wasm")).toBe(true);
    expect(isOptionalStudioOfflineAssetPath("/models/mannequin.glb")).toBe(true);
    expect(isOptionalStudioOfflineAssetPath("/assets/chunk.js.br")).toBe(true);
    expect(isOptionalStudioOfflineAssetPath("/assets/chunk.js.gz")).toBe(true);

    expect(isOptionalStudioOfflineAssetPath("/")).toBe(false);
    expect(isOptionalStudioOfflineAssetPath("/assets/studio-core.js")).toBe(false);
    expect(isOptionalStudioOfflineAssetPath("/assets/studio-ui.css")).toBe(false);
  });

  it("collectLoadedStudioResources 는 선택적 WASM/GLB 와 8 MiB 초과 리소스를 코어 오프라인 목록에서 제외한다", () => {
    const origin = "https://www.toonstudio.cloud";
    const entries = [
      { name: `${origin}/assets/studio-core.js`, transferSize: 120_000, decodedBodySize: 280_000 },
      { name: `${origin}/assets/studio-ui.css`, transferSize: 32_000, decodedBodySize: 64_000 },
      { name: `${origin}/assets/opencascade.wasm`, transferSize: 65 * 1024 * 1024, decodedBodySize: 65 * 1024 * 1024 },
      { name: `${origin}/assets/ort-wasm-simd-threaded.wasm`, transferSize: 26 * 1024 * 1024, decodedBodySize: 26 * 1024 * 1024 },
      { name: `${origin}/assets/heavy-lazy.js`, transferSize: 9 * 1024 * 1024, decodedBodySize: 9 * 1024 * 1024 },
      { name: `${origin}/assets/stage.glb`, transferSize: 512_000, decodedBodySize: 512_000 },
      { name: "https://cdn.example.com/third-party.js", transferSize: 10_000, decodedBodySize: 10_000 },
    ] as unknown as PerformanceResourceTiming[];

    const collected = collectLoadedStudioResources(entries, origin);
    expect(collected).toEqual([
      "/assets/studio-core.js",
      "/assets/studio-ui.css",
    ]);
  });
});

describe("다중 탭 OPFS 점유 소프트 디그레이드 및 비차단 거절 획 일괄 복구", () => {
  it("Web Locks/OPFS 점유 오류는 경고 배너 대신 메모리 폴백으로 소프트 디그레이드한다", () => {
    const lock = new StudioLocalDatabaseWorkerLockError("lock-unavailable", "owned by another tab");
    expect(isStudioLocalDatabaseSoftDegradeError(lock)).toBe(true);
    expect(
      isStudioLocalDatabaseSoftDegradeError(
        new SqliteUnavailableError("DedicatedWorker ownership lock failed", { cause: lock }),
      ),
    ).toBe(true);
    expect(isStudioLocalDatabaseSoftDegradeError(new Error("unexpected schema corruption"))).toBe(false);
  });

  it("StudioReliabilityStatusRail 은 거절된 획을 중앙 차단 없이 우하단 44px 터치 타깃의 일괄 복구/닫기 카드로 표시한다", async () => {
    const restoredIds: string[] = [];
    setStudioRejectedStrokeRestorer((record) => {
      restoredIds.push(record.id);
      return { status: "restored", recordId: record.id, restoredStrokeId: record.stroke.id };
    });

    recordStudioRejectedStroke({
      pageId: "page-1",
      stroke: {
        id: "stroke-a",
        type: "draw",
        kind: "freehand",
        mode: "pen",
        points: [1, 2, 3, 4],
        stroke: "#111111",
        strokeWidth: 4,
        opacity: 1,
      },
      provider: "WebGPU 라이브 잉크",
      reason: "timeout",
    });
    recordStudioRejectedStroke({
      pageId: "page-1",
      stroke: {
        id: "stroke-b",
        type: "draw",
        kind: "freehand",
        mode: "pen",
        points: [5, 6, 7, 8],
        stroke: "#111111",
        strokeWidth: 4,
        opacity: 1,
      },
      provider: "WebGPU 라이브 잉크",
      reason: "timeout",
    });

    const { container } = render(<StudioReliabilityStatusRail />);

    const card = container.querySelector('[data-studio-rejected-stroke-actions="true"]');
    expect(card).toBeTruthy();

    const restoreAllBtn = container.querySelector<HTMLButtonElement>("[data-studio-rejected-stroke-restore-all]");
    const dismissAllBtn = container.querySelector<HTMLButtonElement>("[data-studio-rejected-stroke-dismiss-all]");
    expect(restoreAllBtn).toBeTruthy();
    expect(dismissAllBtn).toBeTruthy();
    expect(restoreAllBtn?.textContent).toContain("모두 복구");
    expect(dismissAllBtn?.textContent).toContain("모두 닫기");
    expect(restoreAllBtn?.className).toContain("min-h-11");
    expect(dismissAllBtn?.className).toContain("min-h-11");

    if (restoreAllBtn) fireEvent.click(restoreAllBtn);
    await waitFor(() => {
      expect(restoredIds).toEqual(["stroke-b", "stroke-a"]);
      expect(getStudioRejectedStrokeRecords()).toHaveLength(0);
    });

    recordStudioRejectedStroke({
      pageId: "page-1",
      stroke: {
        id: "stroke-c",
        type: "draw",
        kind: "freehand",
        mode: "pen",
        points: [2, 2, 6, 6],
        stroke: "#111111",
        strokeWidth: 4,
        opacity: 1,
      },
      provider: "WebGPU 라이브 잉크",
      reason: "timeout",
    });
    const dismissAfterRecord = await waitFor(() => {
      const btn = container.querySelector<HTMLButtonElement>("[data-studio-rejected-stroke-dismiss-all]");
      expect(btn).toBeTruthy();
      return btn;
    });
    if (dismissAfterRecord) fireEvent.click(dismissAfterRecord);
    await waitFor(() => {
      expect(getStudioRejectedStrokeRecords()).toHaveLength(0);
    });
  });
});
