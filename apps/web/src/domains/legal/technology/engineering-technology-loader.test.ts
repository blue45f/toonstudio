// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  TECHNOLOGY_SUMMARY_INDEX,
  searchTechnologySummary,
} from "./engineering-technology-index";
import {
  loadTechnologyDataset,
  mergePublishedStoryChapters,
  mergePublishedStoryGuides,
  readTechnologyDatasetSync,
  resetTechnologyLoaderCache,
} from "./engineering-technology-loader";

afterEach(() => {
  resetTechnologyLoaderCache();
  vi.restoreAllMocks();
});

describe("engineering-technology-loader & summary index", () => {
  it("경량 색인은 15 KiB 미만이며 챕터·플레이북 요약 검색을 제공한다", () => {
    expect(new TextEncoder().encode(JSON.stringify(TECHNOLOGY_SUMMARY_INDEX)).length).toBeLessThan(15 * 1024);
    expect(TECHNOLOGY_SUMMARY_INDEX.atlasTotalCount).toBeGreaterThan(100);
    expect(TECHNOLOGY_SUMMARY_INDEX.storyChapterCount).toBeGreaterThan(30);
    expect(TECHNOLOGY_SUMMARY_INDEX.seminarLessonCount).toBeGreaterThan(20);
    expect(TECHNOLOGY_SUMMARY_INDEX.chapters.length).toBe(
      TECHNOLOGY_SUMMARY_INDEX.storyChapterCount,
    );

    const hits = searchTechnologySummary("skp");
    expect(hits.some((hit) => hit.kind === "chapter" && hit.id === "skp-model-import")).toBe(true);
    expect(searchTechnologySummary("   ")).toEqual([]);
  });

  it("동일 데이터셋에 대한 동시 fetch 요청을 캐시로 중복 제거한다", async () => {
    const sample = { entries: [] };
    const fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      json: async () => sample,
    } as Response);

    const [first, second] = await Promise.all([
      loadTechnologyDataset("atlas", { skipSync: true }),
      loadTechnologyDataset("atlas", { skipSync: true }),
    ]);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(fetchSpy).toHaveBeenCalledWith("/technology-data/atlas.json", {
      credentials: "same-origin",
    });
    expect(first).toEqual(sample);
    expect(second).toBe(first);
  });

  it("HTTP 오류 시 오류를 던지고 캐시를 오염시키지 않아 재시도할 수 있다", async () => {
    const fetchSpy = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce({ ok: false, status: 503 } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ principles: [], dossiers: [], benchmarkGroups: [], aiWorkbench: [], filmCuts: [], seminarModules: [], reuseBlueprints: [] }),
      } as Response);

    await expect(
      loadTechnologyDataset("playbook", { skipSync: true }),
    ).rejects.toThrow("503");

    const retried = await loadTechnologyDataset("playbook", { skipSync: true });
    expect(retried.dossiers).toEqual([]);
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("Vitest 환경에서는 추출된 JSON 파일들을 동기로 읽을 수 있다", () => {
    const story = readTechnologyDatasetSync("story");
    expect(story && mergePublishedStoryChapters(story).length).toBe(TECHNOLOGY_SUMMARY_INDEX.storyChapterCount);
    expect(story && mergePublishedStoryGuides(story).length).toBe(TECHNOLOGY_SUMMARY_INDEX.storyGuideCount);
    expect(readTechnologyDatasetSync("playbook")?.dossiers.length).toBe(TECHNOLOGY_SUMMARY_INDEX.playbookDossierCount);
    expect(readTechnologyDatasetSync("field-notes")?.fieldNotes.length).toBe(TECHNOLOGY_SUMMARY_INDEX.fieldNoteCount);
    expect(readTechnologyDatasetSync("atlas")?.entries.length).toBe(
      TECHNOLOGY_SUMMARY_INDEX.atlasTotalCount,
    );
    expect(readTechnologyDatasetSync("seminar-curriculum")?.lessons.length).toBe(
      TECHNOLOGY_SUMMARY_INDEX.seminarLessonCount,
    );
  });
});
