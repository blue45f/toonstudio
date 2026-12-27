import { describe, expect, it } from "vitest";

import type { StudioCheckpointStorage } from "../studio-checkpoints";
import {
  buildStudioSessionResumeFromProject,
  clearStudioSessionResume,
  readStudioSessionResume,
  studioResumeWorkKey,
  writeStudioSessionResume,
} from "./studio-session-resume";

function createMemoryStorage(): StudioCheckpointStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
  };
}

function createThrowingStorage(): StudioCheckpointStorage {
  return {
    getItem: () => { throw new Error("SecurityError"); },
    setItem: () => { throw new Error("QuotaExceededError"); },
    removeItem: () => { throw new Error("SecurityError"); },
  };
}

describe("studio-session-resume", () => {
  it("작품별 컷·줌·스크롤·도구·펜 굵기·색을 저장하고 다시 읽으며 범위를 정규화한다", () => {
    const storage = createMemoryStorage();
    const keyA = studioResumeWorkKey("work-alpha");
    const keyB = studioResumeWorkKey("work-beta");

    const saved = writeStudioSessionResume({
      workKey: keyA,
      lastPageId: "page-3",
      zoom: 12.5,
      scrollLeft: -40,
      scrollTop: 482.7,
      activeTool: "hand",
      penSize: 0.1,
      penColor: "#AA3311",
      savedAt: "2026-12-27T05:00:00.000Z",
    }, storage);

    expect(saved).toEqual({
      workKey: "work-alpha",
      lastPageId: "page-3",
      zoom: 8,
      scrollLeft: 0,
      scrollTop: 483,
      activeTool: "hand",
      penSize: 0.5,
      penColor: "#aa3311",
      savedAt: "2026-12-27T05:00:00.000Z",
    });
    expect(readStudioSessionResume(keyA, storage)).toEqual(saved);
    expect(readStudioSessionResume(keyB, storage)).toBeNull();
    expect(clearStudioSessionResume(keyA, storage)).toBe(true);
    expect(readStudioSessionResume(keyA, storage)).toBeNull();
  });

  it("손상된 JSON, 잘못된 버전, 저장소 예외에서 안전하게 null/false를 반환한다", () => {
    const storage = createMemoryStorage();
    storage.data.set("toonstudio-studio-session-resume:broken", "{not-json");
    expect(readStudioSessionResume("broken", storage)).toBeNull();

    storage.data.set("toonstudio-studio-session-resume:stale", JSON.stringify({
      version: 99, lastPageId: "page-1", savedAt: "2026-12-27T05:00:00.000Z",
    }));
    expect(readStudioSessionResume("stale", storage)).toBeNull();

    const throwing = createThrowingStorage();
    expect(readStudioSessionResume("work-a", throwing)).toBeNull();
    expect(writeStudioSessionResume({ workKey: "work-a", lastPageId: "page-1" }, throwing)).toBeNull();
    expect(clearStudioSessionResume("work-a", throwing)).toBe(false);
    expect(writeStudioSessionResume({ workKey: "work-a", lastPageId: "   " }, storage)).toBeNull();
  });

  it("프로젝트 스냅샷에서 미연결 기본값을 꾸미지 않고 실제 측정·기존 값만 합친다", () => {
    const minimal = buildStudioSessionResumeFromProject(
      "work-minimal",
      {
        currentPageId: "page-2",
        pagesList: [{ id: "page-1" }, { id: "page-2" }],
      },
    );
    expect(minimal).toEqual({
      workKey: "work-minimal",
      lastPageId: "page-2",
    });

    const existing = {
      workKey: "work-1",
      lastPageId: "page-1",
      zoom: 1.5,
      scrollLeft: 120,
      scrollTop: 340,
      activeTool: "select" as const,
      penSize: 12,
      penColor: "#224488",
      savedAt: "2026-12-27T04:00:00.000Z",
    };

    const next = buildStudioSessionResumeFromProject(
      "work-1",
      {
        currentPageId: "page-2",
        pagesList: [{ id: "page-1" }, { id: "page-2" }],
      },
      existing,
      { scrollLeft: 15, scrollTop: 920 },
    );

    expect(next).toEqual({
      workKey: "work-1",
      lastPageId: "page-2",
      zoom: 1.5,
      scrollLeft: 15,
      scrollTop: 920,
      activeTool: "select",
      penSize: 12,
      penColor: "#224488",
    });
    expect(buildStudioSessionResumeFromProject("work-1", { pagesList: [] })).toBeNull();
    expect(studioResumeWorkKey(undefined)).toBe("local-studio-work");

    const sharedPrefix = "a".repeat(165);
    const keyDoc1 = studioResumeWorkKey(`${sharedPrefix}-doc-1`);
    const keyDoc2 = studioResumeWorkKey(`${sharedPrefix}-doc-2`);
    expect(keyDoc1).not.toBe(keyDoc2);
    expect(keyDoc1.length).toBeLessThanOrEqual(160);
    expect(keyDoc2.length).toBeLessThanOrEqual(160);
  });
});
