// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearPlotrMemoryStoreForTest,
  createPlotrDocumentFromTemplate,
} from "./story-beat-device-store";
import { isStoryRasterDataUrl } from "./story-image-model";
import {
  applyCutCanvasRegionEdit,
  buildSyntheticCutRgbaBuffer,
  colorizeCutLineartOnDevice,
} from "./story-cut-canvas-edit-engine";
import {
  addGlobalMovieSubtitle,
  buildMovieTimelineFromDocument,
  buildMovieTimelineSrt,
  mergeMovieClipWithNext,
  splitMovieClipAtMidpoint,
  totalMovieTimelineDurationSec,
} from "./story-movie-timeline";
import type { HandDrawnContiPageDraft } from "./story-hand-drawn-conti-analysis";
import { adjustContiPageCutRect } from "./story-hand-drawn-conti-geometry";
import { encodeProceduralContiPngDataUrl } from "./story-local-conti-rasterizer";
import { deriveBlockingToCutSpec } from "./story-atelier-presets-and-blocking";
import { STORY_ASSET_DRAG_MIME } from "./StoryCutCardItem";
import { PlotrStoryAtelierWorkbench } from "./StoryBeatStoryAtelierWorkbench";

vi.mock("../../workspace/local-database-runtime", () => {
  const store = new Map<string, string>();
  return {
    resetFailedStudioLocalDatabaseOwnership: async () => false,
    acquireStudioLocalDatabase: async () => ({
      asAsyncKeyValueStore: (ns: string) => ({
        get: async (key: string) => store.get(`${ns}/${key}`) ?? null,
        set: async (key: string, value: string) => {
          store.set(`${ns}/${key}`, value);
        },
      }),
    }),
  };
});

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  clearPlotrMemoryStoreForTest();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("Wave 2 — UI 슬림화(점진적 노출·마스터/디테일) 및 4대 심화 기능(선화 채색·영역 편집·3D 컷어웨이·무비 타임라인)", () => {
  it("1) 초기 0컷 화면 과밀 은닉, 4단계 집중 보기 필터, 비선택 컷 슬림 모드 및 소재 드래그 앤 드롭 참조가 동작한다", async () => {
    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-wave2-slim-ui" />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("story-save-state").getAttribute("data-state")).toBe("saved"),
    );

    // 초기 0컷 상태에서는 후반 패널들이 자동 은닉되어 첫 화면 과밀이 사라진다.
    expect(screen.queryByTestId("story-post-output-disclosure")).toBeNull();
    expect(screen.queryByTestId("story-3d-blocking-strip")).toBeNull();
    expect(screen.queryByTestId("story-movie-timeline-panel")).toBeNull();

    // 샘플 적용 후 선택된 1컷만 상세 편집이고 나머지 비선택 컷은 슬림 요약(data-compact="true")이다.
    fireEvent.click(screen.getByTestId("plotr-template-rofan"));
    const cutList = await screen.findByTestId("plotr-cut-strip-list");
    await waitFor(() =>
      expect(screen.getByTestId("plotr-template-rofan").closest("fieldset")?.disabled).toBe(false),
    );
    const cards = Array.from(cutList.children) as HTMLElement[];
    expect(cards.length).toBeGreaterThanOrEqual(4);
    expect(cards[0]?.getAttribute("data-compact")).toBe("false");
    expect(cards[1]?.getAttribute("data-compact")).toBe("true");
    // 비선택 컷들이 프롬프트 textarea를 중복 렌더링하지 않아 1개만 마운트된다.
    expect(screen.getAllByTestId(/^story-scene-prompt-textarea-/)).toHaveLength(1);

    // 상단 소재 칩을 비선택 2번 컷 카드로 드래그 앤 드롭하면 참조가 연결된다.
    const propChip = screen.getAllByTestId(/^plotr-asset-chip-/)[2]!;
    const propAssetId = propChip.getAttribute("data-testid")!.replace("plotr-asset-chip-", "");
    const secondCard = cards[1]!;
    fireEvent.drop(secondCard, {
      dataTransfer: {
        getData: (mime: string) =>
          mime === STORY_ASSET_DRAG_MIME ? propAssetId : `story-asset:${propAssetId}`,
      },
    });
    expect(screen.getByTestId("plotr-status-notice").textContent).toContain("드래그해 연결했어요");

    // 4단계 집중 보기 필터 전환: 04 채색·무비·출력 선택 시 대본 입력이 숨고 출력/무비가 바로 열린다.
    fireEvent.click(screen.getByTestId("story-stage-filter-output"));
    expect(screen.queryByTestId("plotr-script-textarea")).toBeNull();
    expect(screen.getByTestId("story-movie-timeline-panel")).toBeTruthy();
    expect(
      (screen.getByTestId("story-post-output-disclosure") as HTMLDetailsElement).open,
    ).toBe(true);
    fireEvent.click(screen.getByTestId("story-stage-filter-all"));
    expect(screen.getByTestId("plotr-script-textarea")).toBeTruthy();
  });

  it("2) 1클릭 선화 자동 채색 및 영역 마스킹 인페인팅(바깥 픽셀 100% 보존)·배경 투명화·좌우 반전이 동작한다", () => {
    const baseDoc = createPlotrDocumentFromTemplate("proj-wave2-canvas", "rofan");
    const cut = baseDoc.cuts[0]!;

    // 1클릭 선화 자동 채색
    const coloredDoc = colorizeCutLineartOnDevice(baseDoc, cut.id, { inkThreshold: 96 });
    const coloredImg = coloredDoc.cuts[0]!.generatedImage!;
    expect(coloredImg.origin).toBe("rendered");
    expect(coloredImg.model).toBe("local-lineart-autocolor");
    expect(isStoryRasterDataUrl(coloredImg.dataUrl)).toBe(true);

    // 마퀴 영역 인페인팅: 선택 사각형(0.3..0.7, 0.3..0.7) 바깥 픽셀은 단 1바이트도 바뀌지 않는다.
    const srcBuf = buildSyntheticCutRgbaBuffer(coloredDoc, coloredDoc.cuts[0]!, {
      width: 60,
      height: 80,
    });
    const region = { x: 0.3, y: 0.3, width: 0.4, height: 0.4 };
    const inpainted = applyCutCanvasRegionEdit({
      doc: coloredDoc,
      cutId: cut.id,
      operation: "inpaint-region",
      region,
      instructionKo: "금빛 시계 광원 강조",
      sourceBuffer: srcBuf,
    });
    expect(inpainted.nextDocument.cuts[0]!.sourceImages).toHaveLength(1);

    let insideChanged = 0;
    for (let y = 0; y < srcBuf.height; y += 1) {
      for (let x = 0; x < srcBuf.width; x += 1) {
        const idx = (y * srcBuf.width + x) * 4;
        const inBox =
          x >= Math.floor(region.x * srcBuf.width) &&
          x < Math.ceil((region.x + region.width) * srcBuf.width) &&
          y >= Math.floor(region.y * srcBuf.height) &&
          y < Math.ceil((region.y + region.height) * srcBuf.height);
        const same =
          srcBuf.pixels[idx] === inpainted.outputBuffer.pixels[idx] &&
          srcBuf.pixels[idx + 1] === inpainted.outputBuffer.pixels[idx + 1] &&
          srcBuf.pixels[idx + 2] === inpainted.outputBuffer.pixels[idx + 2];
        if (!inBox) {
          expect(same).toBe(true);
        } else if (!same) {
          insideChanged += 1;
        }
      }
    }
    expect(insideChanged).toBeGreaterThan(20);

    // 전경 분리(배경 투명화): 모서리 배경 알파는 0, 중앙 인물 알파는 255
    const bgRemoved = applyCutCanvasRegionEdit({
      doc: coloredDoc,
      cutId: cut.id,
      operation: "remove-bg",
      sourceBuffer: srcBuf,
    });
    expect(bgRemoved.outputBuffer.pixels[3]).toBe(0);

    // 좌우 반전: cameraSide(left <-> right) 전환
    const leftDoc = {
      ...coloredDoc,
      cuts: coloredDoc.cuts.map((c, i) => (i === 0 ? { ...c, cameraSide: "left" as const } : c)),
    };
    const flipped = applyCutCanvasRegionEdit({
      doc: leftDoc,
      cutId: cut.id,
      operation: "flip-h",
      sourceBuffer: srcBuf,
    });
    expect(flipped.nextDocument.cuts[0]!.cameraSide).toBe("right");
  });

  it("3) 3D 실내 벽·천장 숨기기(컷어웨이), 손그림 컷 경계 조정, 무비 타임라인 자르기·전역 자막·SRT 생성이 동작한다", () => {
    const derived = deriveBlockingToCutSpec({
      actors: [
        { id: "actor-a", labelKo: "세레나", x: 110, z: 74 },
        { id: "actor-b", labelKo: "카시안", x: 245, z: 74 },
      ],
      cameraAzimuthDeg: -28,
      cameraElevationDeg: 12,
      focalLengthMm: 35,
      roomPreset: "room-studio",
      hiddenSurfaces: ["ceiling", "south"],
    });
    expect(derived.cutawaySummaryKo).toContain("실내 원룸 · 작업실");
    expect(derived.cutawaySummaryKo).toContain("천장 숨김");
    expect(derived.cameraShot).toContain("앞쪽 벽 숨김");

    // 손그림 컷 경계 박스 미세 조정 클램핑
    const page: HandDrawnContiPageDraft = {
      pageId: "p1",
      fileName: "p1.png",
      pageDataUrl: encodeProceduralContiPngDataUrl({
        width: 32,
        height: 48,
        skyTop: { r: 240, g: 240, b: 245 },
        skyBottom: { r: 230, g: 230, b: 238 },
        ground: { r: 220, g: 220, b: 230 },
        subject: { r: 40, g: 45, b: 60 },
        accent: { r: 20, g: 24, b: 36 },
        framing: "bust",
      }),
      width: 100,
      height: 150,
      grid: { width: 10, height: 15, data: new Uint8ClampedArray(150) },
      sensitivity: 50,
      cuts: [{ id: "c1", order: 0, rect: { x: 0.1, y: 0.1, width: 0.8, height: 0.3 }, inkRatio: 0.2, source: "auto" }],
    };
    const resized = adjustContiPageCutRect(page, "c1", { height: 0.45 });
    expect(resized.cuts[0]?.rect.height).toBeCloseTo(0.45, 3);
    expect(resized.cuts[0]?.source).toBe("manual");

    // 무비 타임라인: 4컷 → 첫 클립 자르기(5개) → 다시 붙이기(4개) → 전역 자막 추가 → .srt 출력
    const doc = createPlotrDocumentFromTemplate("proj-movie", "rofan");
    const initialTl = buildMovieTimelineFromDocument(doc, 4);
    const baseCount = initialTl.clips.length;
    const splitTl = splitMovieClipAtMidpoint(initialTl, initialTl.clips[0]!.id);
    expect(splitTl.clips).toHaveLength(baseCount + 1);
    const mergedTl = mergeMovieClipWithNext(splitTl, splitTl.clips[0]!.id);
    expect(mergedTl.clips).toHaveLength(baseCount);
    expect(totalMovieTimelineDurationSec(mergedTl)).toBeGreaterThan(8);

    const withGlobalSub = addGlobalMovieSubtitle(mergedTl, {
      startSec: 0,
      endSec: 7.5,
      textKo: "두 컷에 걸쳐 흐르는 오프닝 독백",
    });
    const srt = buildMovieTimelineSrt(withGlobalSub);
    expect(srt).toContain("00:00:00,000 --> 00:00:07,500");
    expect(srt).toContain("[전역] 두 컷에 걸쳐 흐르는 오프닝 독백");
  });

  it("4) UI 모달 Escape 닫기 및 마인드맵 키보드 단축키(Ctrl+Z 되돌리기 · 방향키 이동 · Delete 삭제)가 동작한다", async () => {
    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-wave2-shortcuts" />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("story-save-state").getAttribute("data-state")).toBe("saved"),
    );

    // 손그림 드로어 Escape 닫기
    fireEvent.click(screen.getByTestId("story-open-hand-drawn-conti-btn"));
    const contiDrawer = screen.getByTestId("story-hand-drawn-conti-drawer");
    fireEvent.keyDown(contiDrawer, { key: "Escape" });
    expect(screen.queryByTestId("story-hand-drawn-conti-drawer")).toBeNull();

    // 샘플 적용 후 부분 편집 모달 열기 → 선택 영역 인페인팅 → Escape 닫기
    fireEvent.click(screen.getByTestId("plotr-template-rofan"));
    await screen.findByTestId("plotr-cut-strip-list");
    await waitFor(() =>
      expect(screen.getByTestId("plotr-template-rofan").closest("fieldset")?.disabled).toBe(false),
    );
    const openEditBtn = screen.getAllByTestId(/^story-open-region-edit-/)[0]!;
    const cutId = openEditBtn.getAttribute("data-testid")!.replace("story-open-region-edit-", "");
    fireEvent.click(openEditBtn);
    const editDrawer = screen.getByTestId(`story-cut-quick-edit-drawer-${cutId}`);
    fireEvent.click(within(editDrawer).getByTestId(`story-region-inpaint-btn-${cutId}`));
    expect(screen.getByTestId("plotr-status-notice").textContent).toContain("선택 영역만 부분 재생성");
    fireEvent.keyDown(editDrawer, { key: "Escape" });
    expect(screen.queryByTestId(`story-cut-quick-edit-drawer-${cutId}`)).toBeNull();

    // 마인드맵 단축키: Delete 삭제 후 Ctrl+Z 되돌리기
    fireEvent.click(screen.getByRole("button", { name: "장면 지도 열기" }));
    await act(async () => {
      await vi.dynamicImportSettled();
    });
    const spatial = await screen.findByTestId("plotr-spatial-board-view");
    fireEvent.click(within(spatial).getByTestId("mindmap-sync-from-story-btn"));
    const beforeCount = within(spatial).getAllByTestId(/^spatial-node-/).length;
    fireEvent.click(within(within(spatial).getAllByTestId(/^spatial-node-/)[1]!).getAllByRole("button")[0]!);
    fireEvent.keyDown(spatial, { key: "Delete" });
    expect(within(spatial).getAllByTestId(/^spatial-node-/).length).toBe(beforeCount - 1);
    fireEvent.keyDown(spatial, { key: "z", ctrlKey: true });
    expect(within(spatial).getAllByTestId(/^spatial-node-/).length).toBe(beforeCount);
  });

  it("5) Wave 2 신규·수정 모듈 전수 줄 수 상한 · OKLCH · 무금지패턴 가드레일을 준수한다", () => {
    const newWave2Files = [
      "story-cut-canvas-edit-engine.ts",
      "StoryCutQuickEditModal.tsx",
      "story-movie-timeline.ts",
      "StoryMovieTimelinePanel.tsx",
      "StoryHandDrawnContiDrawer.tsx",
      "StoryThreeDBlockingStrip.tsx",
      "StoryCutCardItem.tsx",
      "StoryScriptInputSection.tsx",
    ];
    for (const file of newWave2Files) {
      const src = readFileSync(resolve(__dirname, file), "utf8");
      expect(src.split("\n").length, file).toBeLessThanOrEqual(450);
      expect(src, file).not.toContain("@ts-nocheck");
      expect(src, file).not.toContain("@ts-ignore");
      expect(src, file).not.toContain("eslint-disable");
      expect(src, file).not.toContain("transition-all");
      expect(src, file).not.toContain("animate-spin");
      expect(src, file).not.toContain("bg-white");
      expect(src, file).not.toContain("font-black");
      expect(src, file).not.toContain("localStorage");
      expect(src, file).not.toMatch(/:\s*any\b/u);
      expect(src, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(src, file).not.toMatch(/\brgb\s*\(/u);
      expect(src, file).not.toMatch(/\bev_[0-9a-f]{8,}|REA\s+관찰/u);
    }
  });
});
