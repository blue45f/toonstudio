// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { analyzeNarrativeCausality, layoutDualSubwayTimeline } from "../studio-dual-subway-timeline";
import { batchToggleCutBubbles } from "./story-beat-script-cut-engine";
import {
  clearPlotrMemoryStoreForTest,
  createPlotrDocumentFromTemplate,
} from "./story-beat-device-store";
import {
  analyzeEpisodeColorScript,
  applyColorScriptMoodArc,
  applyPacingRhythmPreset,
  buildSmoothTensionChartGeometry,
  updateCutTensionScoreWithStaging,
} from "./story-color-script-and-pacing";
import {
  syncScriveningsScenesToStoryDocument,
  syncStoryCutsToScriveningsAndCodex,
  syncStoryDocumentToDualSubwayTimeline,
} from "./story-cross-view-synchronizer";
import { storyImageTrashRepository } from "./story-image-trash-storage";
import { renderLocalContiCutImage } from "./story-local-conti-rasterizer";
import { buildMovieTimelineFromDocument, updateMovieClip } from "./story-movie-timeline";
import { decodePngDataUrlToRgba } from "./story-png-rgba-decoder";
import {
  compositeVerticalWebtoonEpisodeStrip,
  exportVerticalWebtoonEpisodePsdBytes,
} from "./story-vertical-webtoon-strip-compositor";
import {
  buildAnimationExposureSheet24Fps,
  decomposeHangulTextToLipSyncTrack,
  formatExposureSheetTableText,
  renderStoryboardContactSheetPng,
} from "./story-xsheet-and-contact-sheet";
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
  sessionStorage.clear();
  clearPlotrMemoryStoreForTest();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("스토리 아틀리에 스튜디오 마스터리 고도화 (C1 텐션·컬러 스크립트 · SDF 세로 웹툰 PNG/PSD · 양방향 동기화 · 24fps 한글 립싱크 X-Sheet)", () => {
  it("1) C1 Catmull-Rom 텐션 스플라인, 4종 서사 리듬 프리셋, 컬러 스크립트 단조로움 탐지 및 감정 조명 자동 배분이 정확히 동작한다", () => {
    const baseDoc = createPlotrDocumentFromTemplate("proj-mastery-pacing", "rofan");
    const chart0 = buildSmoothTensionChartGeometry(baseDoc.cuts, 320, 84);
    expect(chart0.linePathD).toContain("C ");
    expect(chart0.points.length).toBe(baseDoc.cuts.length);
    for (const pt of chart0.points) {
      expect(pt.y).toBeGreaterThanOrEqual(10);
      expect(pt.y).toBeLessThanOrEqual(72);
    }

    // 점층 상승 프리셋: 모든 컷의 텐션 점수가 단조 비감소하고 구도/효과선이 함께 정돈된다.
    const escalated = applyPacingRhythmPreset(baseDoc, "escalating");
    for (let i = 1; i < escalated.cuts.length; i += 1) {
      expect(escalated.cuts[i]!.tensionScore).toBeGreaterThanOrEqual(
        escalated.cuts[i - 1]!.tensionScore,
      );
    }
    expect(escalated.cuts[escalated.cuts.length - 1]!.framingPreset).toBe("closeup");

    // 엔딩 서스펜스 훅 프리셋 & 개별 노드 세밀 조정
    const cliff = applyPacingRhythmPreset(baseDoc, "cliffhanger");
    expect(cliff.cuts[cliff.cuts.length - 1]!.tensionScore).toBeGreaterThanOrEqual(90);

    const singleAdjusted = updateCutTensionScoreWithStaging(cliff, cliff.cuts[0]!.id, 25);
    expect(singleAdjusted.cuts[0]!.tensionScore).toBe(25);
    expect(singleAdjusted.cuts[0]!.framingPreset).toBe("full");

    // 4컷 연속 동일 조명 단조 구간 강제 유발 -> 경고 탐지 -> 1클릭 감정 조명 아크 배분으로 해소
    const monotonousDoc = {
      ...escalated,
      cuts: escalated.cuts.map((c) => ({ ...c, lightingMood: "sunny" as const })),
    };
    const beforeColor = analyzeEpisodeColorScript(monotonousDoc);
    expect(beforeColor.monotonyWarningCount).toBeGreaterThanOrEqual(1);

    const gradedDoc = applyColorScriptMoodArc(monotonousDoc);
    const afterColor = analyzeEpisodeColorScript(gradedDoc);
    expect(afterColor.monotonyWarningCount).toBe(0);
    expect(afterColor.distinctMoodCount).toBeGreaterThanOrEqual(2);
  });

  it("2) SDF 부드러운 합집합 말풍선+꼬리가 분리 합성된 세로 웹툰 원고 PNG(4096px 디코더 호환), 컷 관통 0건 슬라이스 PNG 및 3레이어 회차 PSD(8BPS)가 무손실 직렬화된다", async () => {
    const baseDoc = createPlotrDocumentFromTemplate("proj-mastery-strip", "campus-romance");
    const docWithBubbles = {
      ...baseDoc,
      cuts: batchToggleCutBubbles(baseDoc.cuts, true),
    };

    const episode = compositeVerticalWebtoonEpisodeStrip(docWithBubbles, { scaleFactor: 0.35 });
    expect(episode.midPanelViolationCount).toBe(0);
    expect(episode.heightPx).toBeGreaterThan(768);
    expect(episode.slices.length).toBeGreaterThanOrEqual(2);

    // 4096px 확장 동기 PNG 디코더로 통합 세로 원고와 모든 분할 슬라이스가 무손실 디코딩된다.
    const fullDecoded = decodePngDataUrlToRgba(episode.compositePngDataUrl, 4096);
    expect(fullDecoded).not.toBeNull();
    expect(fullDecoded!.width).toBe(episode.widthPx);
    expect(fullDecoded!.height).toBe(episode.heightPx);

    let sumSliceHeight = 0;
    for (const sl of episode.slices) {
      const decSlice = decodePngDataUrlToRgba(sl.dataUrl, 4096);
      expect(decSlice).not.toBeNull();
      expect(decSlice!.width).toBe(episode.widthPx);
      expect(decSlice!.height).toBe(sl.heightPx);
      sumSliceHeight += sl.heightPx;
    }
    expect(sumSliceHeight).toBe(episode.heightPx);

    // 원화 패널 레이어와 SDF 말풍선 레이어가 각각 독립된 불투명 픽셀을 보유하는지 확인
    let panelOpaqueCount = 0;
    let balloonOpaqueCount = 0;
    for (let i = 3; i < episode.panelsLayerRgba.length; i += 4) {
      if ((episode.panelsLayerRgba[i] ?? 0) > 0) panelOpaqueCount += 1;
      if ((episode.balloonsLayerRgba[i] ?? 0) > 0) balloonOpaqueCount += 1;
    }
    expect(panelOpaqueCount).toBeGreaterThan(5_000);
    expect(balloonOpaqueCount).toBeGreaterThan(400);

    // 3레이어 회차 세로 원고 PSD(8BPS 시그니처) 직렬화 검증
    const psdBytes = await exportVerticalWebtoonEpisodePsdBytes(docWithBubbles, { scaleFactor: 0.25 });
    expect(Array.from(psdBytes.slice(0, 4))).toEqual([56, 66, 80, 83]);
    expect(psdBytes.byteLength).toBeGreaterThan(2_000);
  });

  it("3) 컷↔연속 대본(생성 이미지 보존)·이중 지하철 타임라인 양방향 동기화와 24fps 한글 자모 립싱크 X-Sheet·콘택트 시트 PNG가 정확히 동작한다", () => {
    const seed = createPlotrDocumentFromTemplate("proj-mastery-sync", "thriller");
    const firstRendered = renderLocalContiCutImage(seed, seed.cuts[0]!);
    const withImageAndFlashback = {
      ...seed,
      cuts: seed.cuts.map((cut, idx) =>
        idx === 0
          ? { ...cut, generatedImage: firstRendered, renderReady: true, foreshadowTag: "은빛 회중시계" }
          : idx === 1
            ? { ...cut, isFlashback: true }
            : idx === 2
              ? { ...cut, foreshadowTag: "은빛 회중시계" }
              : cut,
      ),
    };

    // 1) 컷 -> 연속 대본 & Codex 투영 후 대사 수정 -> 다시 컷으로 동기화해도 1번 컷 생성 이미지가 보존된다.
    const pulled = syncStoryCutsToScriveningsAndCodex(withImageAndFlashback, "ep-3");
    expect(pulled.sceneCount).toBeGreaterThanOrEqual(1);
    const editedScenes = pulled.nextDocument.scenes.map((sc, idx) =>
      idx === 0 ? { ...sc, body: `${sc.body}\n[나레이션] 새로 추가한 단서 문장이다.` } : sc,
    );
    const pushed = syncScriveningsScenesToStoryDocument({
      ...pulled.nextDocument,
      scenes: editedScenes,
    });
    expect(pushed.nextDocument.rawScript).toContain("새로 추가한 단서 문장이다.");
    expect(pushed.nextDocument.cuts[0]!.dialogues.some((d) => d.kind === "narration" && d.text.includes("새로 추가한 단서 문장이다"))).toBe(true);
    expect(pushed.preservedImageCount).toBeGreaterThanOrEqual(1);
    expect(pushed.nextDocument.cuts[0]!.generatedImage?.dataUrl).toBe(firstRendered.dataUrl);

    // 2) 컷(회상 + 복선 + 장소) -> 이중 지하철 타임라인 & 세계 지도 자동 투영
    const subway = syncStoryDocumentToDualSubwayTimeline(withImageAndFlashback, 3);
    expect(subway.events.length).toBe(withImageAndFlashback.cuts.length);
    expect(subway.mapPins.length).toBeGreaterThanOrEqual(1);
    const causality = analyzeNarrativeCausality(subway);
    expect(causality.flashbackCount).toBeGreaterThanOrEqual(1);
    expect(causality.paradoxCount).toBe(0);
    const layout = layoutDualSubwayTimeline(subway, "narrative");
    expect(layout.stations.length).toBe(withImageAndFlashback.cuts.length);

    // 3) 한글 중성 자모 분해 기반 24fps 립싱크 & 타임시트(X-Sheet) & 콘택트 시트 PNG 검증
    const cues = decomposeHangulTextToLipSyncTrack("사과와 우유 봄 비밀", 1, 72);
    const mouths = cues.map((c) => c.mouth);
    expect(mouths).toContain("A");
    expect(mouths).toContain("U");
    expect(mouths).toContain("I");
    expect(mouths).toContain("M");

    let timeline = buildMovieTimelineFromDocument(withImageAndFlashback, 4);
    timeline = updateMovieClip(timeline, timeline.clips[0]!.id, { sfxPresetId: "clock" });
    const xsheet = buildAnimationExposureSheet24Fps(withImageAndFlashback.title, timeline);
    expect(xsheet.fps).toBe(24);
    expect(xsheet.rows[0]!.startFrame).toBe(1);
    for (let i = 1; i < xsheet.rows.length; i += 1) {
      expect(xsheet.rows[i]!.startFrame).toBe(xsheet.rows[i - 1]!.endFrame + 1);
    }
    expect(xsheet.totalFrames).toBe(xsheet.rows[xsheet.rows.length - 1]!.endFrame);
    const tableTxt = formatExposureSheetTableText(xsheet);
    expect(tableTxt).toContain("24fps 애니메이션 타임시트");
    expect(tableTxt).toContain("시계 초침@4F");

    const contactPng = renderStoryboardContactSheetPng(withImageAndFlashback, { columns: 2 });
    expect(contactPng.cutCount).toBe(withImageAndFlashback.cuts.length);
    const decodedContact = decodePngDataUrlToRgba(contactPng.dataUrl, 4096);
    expect(decodedContact).not.toBeNull();
    expect(decodedContact!.width).toBe(contactPng.widthPx);
    expect(decodedContact!.height).toBe(contactPng.heightPx);
  });

  it("4) 워크벤치 실마운트 E2E에서 페이싱·컬러 스크립트·세로 원고 합성·24fps X-Sheet·콘택트 시트·다중 뷰 동기화가 모두 동작하고 가드레일을 준수한다", async () => {
    vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockResolvedValue({
      entries: [],
      expiredCount: 0,
      cleanupPending: false,
    });

    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-mastery-e2e" />
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByTestId("story-save-state").getAttribute("data-state")).toBe("saved"));

    fireEvent.click(screen.getByTestId("plotr-template-rofan"));
    await screen.findByTestId("plotr-cut-strip-list");
    await waitFor(() => expect(screen.getByTestId("plotr-template-rofan").closest("fieldset")?.disabled).toBe(false));

    // 1) 텐션 리듬 프리셋 및 컬러 스크립트 감정 조명 자동 배분
    fireEvent.click(screen.getByTestId("story-pacing-preset-cliffhanger"));
    await waitFor(() => expect(screen.getByTestId("plotr-status-notice").textContent).toContain("엔딩 서스펜스 훅"));
    fireEvent.click(screen.getByTestId("story-apply-color-script-arc-btn"));
    await waitFor(() => expect(screen.getByTestId("plotr-status-notice").textContent).toContain("컬러 스크립트"));

    // 2) 04 출력 단계: 세로 통합 원고 PNG 합성 미리보기 + 24fps X-Sheet + 콘택트 시트 PNG 생성
    fireEvent.click(screen.getByTestId("story-stage-filter-output"));
    fireEvent.click(screen.getByTestId("story-compose-vertical-strip-btn"));
    expect(await screen.findByTestId("story-vertical-strip-preview")).toBeTruthy();

    fireEvent.click(screen.getByTestId("story-movie-export-xsheet-btn"));
    fireEvent.click(screen.getByTestId("story-movie-render-contact-sheet-btn"));
    expect(await screen.findByTestId("story-movie-contact-sheet-preview")).toBeTruthy();

    // 3) 전문가 도구: 연속 대본 <-> 컷 동기화 및 이중 지하철 타임라인 컷 동기화
    fireEvent.click(screen.getByTestId("story-stage-filter-all"));
    fireEvent.click(screen.getByTestId("plotr-toggle-expert-mode"));

    fireEvent.click(screen.getByTestId("plotr-expert-tab-scrivenings"));
    await act(async () => { await vi.dynamicImportSettled(); });
    const scrivenings = await screen.findByTestId("plotr-scrivenings-codex-view");
    fireEvent.click(within(scrivenings).getByTestId("scrivenings-pull-from-cuts-btn"));
    await waitFor(() => expect(screen.getByTestId("plotr-status-notice").textContent).toContain("연속 대본"));
    fireEvent.click(within(scrivenings).getByTestId("scrivenings-sync-to-cuts-btn"));
    await waitFor(() => expect(screen.getByTestId("plotr-status-notice").textContent).toContain("동기화했어요"));

    fireEvent.click(screen.getByTestId("plotr-expert-tab-subway"));
    await act(async () => { await vi.dynamicImportSettled(); });
    const subway = await screen.findByTestId("plotr-dual-subway-timeline");
    fireEvent.click(within(subway).getByTestId("subway-sync-from-cuts-btn"));
    await waitFor(() => expect(screen.getByTestId("plotr-status-notice").textContent).toContain("이중 지하철 노선도"));

    // 4) 줄 수 상한(신규·단일 모듈 <= 450줄, 기존 대형 뷰 <= 800줄) 및 코드 위생 전수 감사
    const moduleFiles450 = [
      "story-png-rgba-decoder.ts",
      "story-color-script-and-pacing.ts",
      "StoryBeatTensionAndStylePanel.tsx",
      "story-sdf-speech-balloon-raster.ts",
      "story-vertical-webtoon-strip-compositor.ts",
      "StoryWebtoonMobilePreflightCard.tsx",
      "story-cross-view-synchronizer.ts",
      "story-xsheet-and-contact-sheet.ts",
      "StoryMovieTimelinePanel.tsx",
    ];
    const containerFiles800 = [
      "StoryBeatScriveningsCodexView.tsx",
      "StoryBeatDualSubwayTimelineView.tsx",
      "StoryBeatStoryAtelierWorkbench.tsx",
      "StoryBeatCutStripAndAssetsPane.tsx",
    ];
    for (const file of [...moduleFiles450, ...containerFiles800]) {
      const src = readFileSync(resolve(__dirname, file), "utf8");
      const maxLines = moduleFiles450.includes(file) ? 450 : 800;
      expect(src.split("\n").length, `${file} <= ${maxLines} lines`).toBeLessThanOrEqual(maxLines);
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
    }
  });
});
