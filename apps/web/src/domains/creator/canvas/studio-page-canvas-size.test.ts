import { describe, expect, it, vi } from "vitest";
import {
  applyStudioPageCanvasSize, studioPageCanvasSize, studioPageCanvasSizeError, studioPageCanvasWidth,
} from "./studio-page-canvas-size";
import { parseStudioProjectFile, serializeStudioProjectFile } from "../project/project-file";
import { assertStudioAutosaveReaderSupported, parseStudioAutosave, serializeStudioAutosave } from "../studio-autosave";
import { appendPageState, createBlankPage, duplicatePageState, insertBlankPageAt } from "../workspace/pages";
import type { PageState } from "../project/page-state";
import { summarizeStudioHistorySnapshot } from "../workspace/pages-history-command-journal";
import { buildStudioProjectThumbnailSvg, studioProjectThumbnailFingerprint } from "../project/project-thumbnail";
import { studioCanvasHeightPresets } from "./studio-canvas-size";
import { resolveStudioCanvasPresetSize } from "./studio-canvas-preset-size";
import {
  computeStudioMinimapClickScrollTarget, projectStudioHostClientPointToDocument, resolveStudioHostCanvasInsertionTarget,
} from "../cuttoon-edit/studio-host-view-and-resize-helpers";

const legacy: PageState = { id: "legacy", elements: [], canvasH: 1080, bg: "#fff", bgGrad: null };
const wide = { ...legacy, id: "wide", canvasW: 1920 };

describe("페이지 대지 크기 명령과 저장", () => {
  it("폭이 없던 원고와 큰 기존 높이를 변경하지 않고 읽는다", () => {
    expect(studioPageCanvasWidth(legacy)).toBe(720);
    expect(studioPageCanvasSize(wide)).toEqual({ width: 1920, height: 1080 });
    expect(studioPageCanvasSize({ canvasH: 48_000 })).toEqual({ width: 720, height: 48_000 });
    expect(studioPageCanvasSizeError({ width: 720, height: 48_000 })).not.toBeNull();
  });

  it.each([
    { width: 99, height: 1080 }, { width: 4001, height: 1080 },
    { width: 720.5, height: 1080 }, { width: Number.NaN, height: 1080 },
    { width: 720, height: 99 }, { width: 720, height: 30_001 },
    { width: 720, height: 1080.5 }, { width: 720, height: Number.POSITIVE_INFINITY },
  ])("잘못된 치수 $width × $height 를 보정 없이 거부한다", (size) => {
    const commit = vi.fn(() => true), reportError = vi.fn();
    expect(applyStudioPageCanvasSize({ page: legacy, size, disabled: false, commit, reportError })).toBe(false);
    expect(commit).not.toHaveBeenCalled();
    expect(reportError).toHaveBeenCalledOnce();
  });

  it("높이가 소수이거나 한도를 넘는 예전 페이지도 크기를 그대로 두는 일은 막지 않는다", () => {
    const commit = vi.fn(() => true), reportError = vi.fn();
    for (const canvasH of [1460.37, 48_000]) {
      expect(applyStudioPageCanvasSize({ page: { ...legacy, canvasH }, size: { width: 720, height: canvasH }, disabled: false, commit, reportError })).toBe(true);
    }
    expect(commit).not.toHaveBeenCalled();
    expect(reportError).not.toHaveBeenCalled();
  });

  it("직접 적용은 치수만 한 번 커밋하고 요소 좌표와 원본 객체를 유지한다", () => {
    const elements = [{ id: "draw", type: "draw", points: [17, 29, 33, 45] }];
    const page = { ...legacy, elements };
    const commit = vi.fn(() => true);
    expect(applyStudioPageCanvasSize({ page, size: { width: 1920, height: 1080 }, disabled: false, commit, reportError: vi.fn() })).toBe(true);
    expect(commit).toHaveBeenCalledExactlyOnceWith({ canvasW: 1920, canvasH: 1080 });
    expect(page.elements).toBe(elements);
    expect(page.elements[0]?.points).toEqual([17, 29, 33, 45]);
    expect(Object.hasOwn(page, "canvasW")).toBe(false);
  });

  it("기존 commit 거부와 조작 차단을 성공으로 바꾸지 않고 동일 치수는 빈 이력을 만들지 않는다", () => {
    const commit = vi.fn(() => false);
    const input = { page: legacy, size: { width: 1920, height: 1080 }, disabled: false, commit, reportError: vi.fn() };
    expect(applyStudioPageCanvasSize(input)).toBe(false);
    commit.mockClear();
    expect(applyStudioPageCanvasSize({ ...input, disabled: true })).toBe(false);
    expect(applyStudioPageCanvasSize({ ...input, size: { width: 720, height: 1080 } })).toBe(true);
    expect(commit).not.toHaveBeenCalled();
    const resized = { ...legacy, canvasW: 1920 };
    expect(summarizeStudioHistorySnapshot([legacy], 0).contentDigest)
      .not.toBe(summarizeStudioHistorySnapshot([resized], 0).contentDigest);
  });

  it("서로 다른 폭의 페이지를 프로젝트와 자동저장으로 왕복하며 legacy 기본값을 유지한다", () => {
    const original = { version: 2, pagesList: [legacy, wide, { ...legacy, id: "tall", canvasH: 48_000 }], currentPageId: "wide" };
    const reopened = parseStudioProjectFile(JSON.parse(serializeStudioProjectFile(original)));
    expect(reopened.version).toBe(7);
    expect(reopened.pagesList.map(studioPageCanvasWidth)).toEqual([720, 1920, 720]);
    expect(reopened.pagesList[0]).not.toHaveProperty("canvasW");
    expect(reopened.pagesList[2]?.canvasH).toBe(48_000);
    const autosave = serializeStudioAutosave({ version: 2, savedAt: "2026-12-10T00:00:00Z", pagesList: original.pagesList, currentPageId: "wide" });
    expect(JSON.parse(autosave)).toMatchObject({ kind: "studio-authoring-geometry-autosave", version: 7 });
    const restored = parseStudioAutosave(autosave);
    expect(restored?.currentPageId).toBe("wide");
    expect(restored?.pagesList.map(studioPageCanvasWidth)).toEqual([720, 1920, 720]);
    expect(() => assertStudioAutosaveReaderSupported(autosave)).not.toThrow();
    const future = JSON.stringify({ kind: "studio-authoring-geometry-autosave", version: 8, payload: { version: 8, pagesList: [wide] } });
    expect(() => assertStudioAutosaveReaderSupported(future)).toThrow();
    expect(parseStudioAutosave(future)).toBeNull();
  });

  it.each([
    { ...legacy, canvasW: 0 },
    { ...legacy, canvasW: "1920" },
    { ...legacy, elements: [{ type: "image", src: "procedural-svg:render/broken", proceduralSvg: {} }] },
    { ...legacy, elements: [{ type: "frame", editableFrame: {}, points: [0, 0, 1] }] },
  ])("손상된 새 편집 필드는 프로젝트와 복구 진입점 모두에서 거부한다", (page) => {
    const value = { version: 7 as const, savedAt: "2026-12-10T00:00:00Z", pagesList: [page] };
    expect(() => parseStudioProjectFile(value)).toThrow();
    expect(() => serializeStudioProjectFile(value)).toThrow();
    expect(() => serializeStudioAutosave(value)).toThrow();
    expect(parseStudioAutosave(JSON.stringify(value))).toBeNull();
  });

  it("추가·삽입·복제 페이지에 명시된 폭을 보존한다", () => {
    expect(createBlankPage(() => "old")).not.toHaveProperty("canvasW");
    expect(appendPageState([wide], () => "next", 1080, wide.canvasW).nextPages[1]?.canvasW).toBe(1920);
    expect(insertBlankPageAt([wide], 0, () => "insert", 1080, wide.canvasW)[0]?.canvasW).toBe(1920);
    expect(duplicatePageState(wide, () => "copy").canvasW).toBe(1920);
  });

  it("대표 썸네일의 폭과 지문을 실제 페이지 크기에 맞춘다", () => {
    expect(buildStudioProjectThumbnailSvg(wide)).toContain('viewBox="0 0 1920 720"');
    expect(studioProjectThumbnailFingerprint(wide)).not.toBe(studioProjectThumbnailFingerprint({ ...wide, canvasW: 720 }));
  });

  it("플랫폼 프리셋은 표기 픽셀을, 비율 프리셋은 현재 폭을 적용한다", () => {
    expect(resolveStudioCanvasPresetSize({ id: "webtoon-naver", label: "", hint: "", aspectW: 690, aspectH: 8000 }, 1920))
      .toEqual({ width: 690, height: 8000 });
    expect(resolveStudioCanvasPresetSize({ id: "ratio-only", label: "", hint: "", aspectW: 16, aspectH: 9 }, 1920))
      .toEqual({ width: 1920, height: 1080 });
    expect(studioCanvasHeightPresets(1920).find((preset) => preset.id === "square")?.height).toBe(1920);
  });
});

describe("변경된 폭의 입력·삽입·미니맵 좌표", () => {
  it("축소된 대지에서 화면 좌표를 실제 원고 좌표로 바꾼다", () => {
    const input = { clientX: 730, clientY: 290, hostRect: { left: 10, top: 20, width: 960, height: 540 }, canvasWidth: 1920, canvasHeight: 1080, canvasFlipH: false, canvasRotation: 0 as const };
    expect(projectStudioHostClientPointToDocument(input)).toEqual({ x: 1440, y: 540 });
    expect(projectStudioHostClientPointToDocument({ ...input, canvasFlipH: true })).toEqual({ x: 480, y: 540 });
  });

  it("회전된 대지 중앙과 전체 대지 삽입 한계가 1920 폭을 유지한다", () => {
    expect(projectStudioHostClientPointToDocument({ clientX: 280, clientY: 500, hostRect: { left: 10, top: 20, width: 540, height: 960 }, canvasWidth: 1920, canvasHeight: 1080, canvasFlipH: false, canvasRotation: 90 }))
      .toEqual({ x: 960, y: 540 });
    expect(resolveStudioHostCanvasInsertionTarget({ selected: null, canvasWidth: 1920, canvasHeight: 1080, activePageId: "wide", masterEditMode: false, getVisiblePlacement: () => null }))
      .toMatchObject({ center: { x: 960, y: 540 }, placement: { bounds: { x: 0, y: 0, width: 1920, height: 1080 } } });
  });

  it("미니맵 중간 클릭을 실제 페이지 가운데로 맞춘다", () => {
    expect(computeStudioMinimapClickScrollTarget({ clientX: 60, clientY: 33.75, rect: { left: 0, top: 0, width: 120, height: 67.5 }, canvasWidth: 1920, canvasHeight: 1080, canvasFlipH: false, canvasRotation: 0, scale: 1, viewportWidth: 400, viewportHeight: 200 }))
      .toEqual({ scrollLeft: 760, scrollTop: 440 });
  });
});
