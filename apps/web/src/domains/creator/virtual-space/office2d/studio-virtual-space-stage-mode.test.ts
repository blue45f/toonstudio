// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  STUDIO_VIRTUAL_STAGE_STORAGE_KEY,
  applyStudioVirtualStageSearch,
  normalizeStudioVirtualStageKind,
  readStudioVirtualPreferredEngineMode,
  readStudioVirtualStageMode,
  resolveStudioVirtualStageKind,
  writeStudioVirtualPreferredEngineMode,
} from "./studio-virtual-space-stage-mode";

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => vi.restoreAllMocks());

describe("studio-virtual-space-stage-mode (순수 2D 단일화 및 저작 권한 가드)", () => {
  it("표시 enum 밖의 쓰기와 저장소 거부가 문서 상태를 만들지 않는다", () => {
    const write = vi.spyOn(Storage.prototype, "setItem");
    // @ts-expect-error 런타임 경계는 타입이 없는 호출자도 검증한다.
    expect(writeStudioVirtualPreferredEngineMode("project-document")).toBe(false);
    // @ts-expect-error 3D 모드 쓰기는 컴파일·런타임 모두 거부한다.
    expect(writeStudioVirtualPreferredEngineMode("3d")).toBe(false);
    expect(write).not.toHaveBeenCalled();
    localStorage.setItem(STUDIO_VIRTUAL_STAGE_STORAGE_KEY, "unknown");
    expect(readStudioVirtualPreferredEngineMode()).toBe("2d");
    write.mockImplementation(() => { throw new Error("storage denied"); });
    expect(writeStudioVirtualPreferredEngineMode("2d")).toBe(false);
    expect(readStudioVirtualPreferredEngineMode()).toBe("2d");
  });

  it("과거 3d 저장값이나 ?stage=3d·비권한 ?stage=legacy 쿼리가 있어도 항상 순수 2D로 정규화한다", () => {
    expect(readStudioVirtualPreferredEngineMode()).toBe("2d");
    expect(readStudioVirtualStageMode("")).toBe("2d");

    localStorage.setItem(STUDIO_VIRTUAL_STAGE_STORAGE_KEY, "3d");
    expect(readStudioVirtualPreferredEngineMode()).toBe("2d");
    expect(readStudioVirtualStageMode("")).toBe("2d");
    expect(readStudioVirtualStageMode("?stage=3d")).toBe("2d");
    expect(readStudioVirtualPreferredEngineMode("?stage=3d")).toBe("2d");

    // 저작 권한이 없으면 ?stage=legacy 우회도 차단한다.
    expect(readStudioVirtualStageMode("?stage=legacy")).toBe("2d");
    expect(readStudioVirtualStageMode("?stage=legacy", { authoringMode: false })).toBe("2d");
    expect(readStudioVirtualStageMode("?stage=legacy", { authoringMode: true })).toBe("legacy");

    expect(readStudioVirtualStageMode("?stage=2d")).toBe("2d");
    expect(writeStudioVirtualPreferredEngineMode("2d")).toBe(true);
    expect(localStorage.getItem(STUDIO_VIRTUAL_STAGE_STORAGE_KEY)).toBe("2d");
    expect(readStudioVirtualPreferredEngineMode()).toBe("2d");
  });

  it("applyStudioVirtualStageSearch와 resolveStudioVirtualStageKind는 비권한 3D/legacy 경로를 모두 office2d로 차단한다", () => {
    expect(applyStudioVirtualStageSearch("", "2d")).toBe("");
    expect(applyStudioVirtualStageSearch("?stage=3d", "2d")).toBe("");

    const fromLegacy = applyStudioVirtualStageSearch("?stage=legacy", "2d");
    expect(fromLegacy).toBe("");
    expect(resolveStudioVirtualStageKind({ engineMode: "2d", authoringMode: false, search: "?stage=3d" })).toBe("office2d");
    expect(resolveStudioVirtualStageKind({ engineMode: "2d", authoringMode: false, search: "?stage=legacy" })).toBe("office2d");
    expect(resolveStudioVirtualStageKind({ engineMode: "2d", authoringMode: false, search: fromLegacy })).toBe("office2d");
    expect(resolveStudioVirtualStageKind({ engineMode: "2d", authoringMode: true, search: "" })).toBe("legacy");
    expect(normalizeStudioVirtualStageKind("three")).toBe("office2d");
    expect(normalizeStudioVirtualStageKind("legacy")).toBe("legacy");

    // 다른 쿼리 파라미터는 보존한다.
    expect(applyStudioVirtualStageSearch("?place=skyport&stage=legacy", "2d")).toBe("?place=skyport");
    expect(applyStudioVirtualStageSearch("?place=skyport&stage=3d", "2d")).toBe("?place=skyport");
  });
});
