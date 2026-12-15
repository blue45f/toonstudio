// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PlotrDocumentState } from "./story-beat-types";
import { createEmptyPlotrDocument } from "./story-beat-device-store";
import { useStoryDocumentReplacement } from "./use-story-document-replacement";

const backup = vi.hoisted(() => ({ save: vi.fn(), read: vi.fn() }));
vi.mock("./story-document-history", () => ({ saveStoryDocumentBackup: backup.save, readStoryDocumentBackup: backup.read }));
const original = { ...createEmptyPlotrDocument("project-a"), rawScript: "원래 대본" };
beforeEach(() => { backup.save.mockReset().mockResolvedValue(undefined); backup.read.mockReset().mockResolvedValue(original); });
afterEach(cleanup);

describe("파일 적용과 원본 백업의 경계", () => {
  it("백업 성공 후에만 새 대본을 적용하고 원본 백업을 유지한다", async () => {
    let document = original;
    const commit = vi.fn((update: (current: PlotrDocumentState) => PlotrDocumentState, guard?: () => boolean) => { if (guard?.() === false) return false; document = update(document); return true; });
    const hook = renderHook(() => useStoryDocumentReplacement(() => document, commit));
    await act(async () => { expect(await hook.result.current.replace((before) => ({ ...before, rawScript: "새 PDF 대본" }))).toBe(true); });
    expect(backup.save).toHaveBeenCalledWith(original); expect(document.rawScript).toBe("새 PDF 대본");
  });

  it("백업 실패와 commit 거절은 false이며 기존 원고를 유지한다", async () => {
    const commit = vi.fn(() => false);
    const hook = renderHook(() => useStoryDocumentReplacement(() => original, commit));
    backup.save.mockRejectedValueOnce(new Error("저장 공간 부족"));
    await act(async () => { expect(await hook.result.current.replace((before) => ({ ...before, rawScript: "새 대본" }))).toBe(false); });
    expect(commit).not.toHaveBeenCalled(); expect(hook.result.current.error).toBe("저장 공간 부족");
    await act(async () => { expect(await hook.result.current.replace((before) => ({ ...before, rawScript: "새 대본" }))).toBe(false); });
    expect(original.rawScript).toBe("원래 대본");
  });

  it("백업 중 취소·전환되면 commit하지 않고 다시 시도할 수 있다", async () => {
    let finish: (() => void) | undefined; backup.save.mockImplementationOnce(() => new Promise<void>((resolve) => { finish = resolve; }));
    let current = true; const commit = vi.fn(() => true);
    const hook = renderHook(() => useStoryDocumentReplacement(() => original, commit));
    let result: Promise<boolean> | undefined;
    act(() => { result = hook.result.current.replace((before) => ({ ...before, rawScript: "취소될 대본" }), () => current); });
    current = false;
    await act(async () => { finish?.(); expect(await result).toBe(false); });
    expect(commit).not.toHaveBeenCalled();
    current = true;
    await act(async () => { expect(await hook.result.current.replace((before) => ({ ...before, rawScript: "다시 불러온 대본" }), () => current)).toBe(true); });
  });

  it("시작 전에 무효한 대상은 백업도 변경도 하지 않는다", async () => {
    const commit = vi.fn(() => true);
    const hook = renderHook(() => useStoryDocumentReplacement(() => original, commit));
    await act(async () => { expect(await hook.result.current.replace((before) => before, () => false)).toBe(false); });
    expect(backup.save).not.toHaveBeenCalled(); expect(commit).not.toHaveBeenCalled();
  });
});
