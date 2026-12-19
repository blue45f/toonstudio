// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createPlotrDocumentFromTemplate, clearPlotrMemoryStoreForTest, loadPlotrDocument, savePlotrDocument } from "./story-beat-device-store";
import { buildStoryCutImageRequest } from "./story-image-generation";
import { isStoryRasterDataUrl } from "./story-image-model";
import {
  encodeProceduralContiPngDataUrl,
  renderLocalContiCutImage,
  renderLocalMindmapNodeImageDataUrl,
} from "./story-local-conti-rasterizer";
import {
  applyMindmapBranchExpansion,
  buildDeterministicExpansionSeeds,
  buildSpatialMindmapFromStoryDocument,
  promoteMindmapNodeToConsistencyAsset,
  updateSpatialMindmapNode,
} from "./story-mindmap-branch-expansion";
import { compileSpatialMindmapBranchToConti } from "./studio-infinite-mindmap-engine";
import {
  analyzeScriptToCutsWithDepth,
  classifySketchCutGeometry,
  editContiPageCut,
  synthesizeHandDrawnContiToStory,
  type HandDrawnContiPageDraft,
} from "./story-hand-drawn-conti-analysis";
import { applyAiCutScenePromptRewrite } from "./story-ai-cut-prompt-rewrite";
import {
  composeConcreteSceneVisualPrompt,
  evaluateContiReadinessPerspectives,
  populateDocumentScenePrompts,
  resetCutScenePromptToOriginal,
  sanitizeConcreteVisualSentence,
} from "./story-scene-visual-prompt";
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

function createSyntheticContiPage(pageId: string): HandDrawnContiPageDraft {
  const width = 120;
  const height = 180;
  const data = new Uint8ClampedArray(width * height);
  data.fill(255);
  const pageDataUrl = encodeProceduralContiPngDataUrl({
    width: 64,
    height: 96,
    skyTop: { r: 245, g: 245, b: 248 },
    skyBottom: { r: 235, g: 236, b: 242 },
    ground: { r: 224, g: 226, b: 234 },
    subject: { r: 44, g: 50, b: 68 },
    accent: { r: 30, g: 34, b: 46 },
    framing: "bust",
  });
  return {
    pageId,
    fileName: `${pageId}.png`,
    pageDataUrl,
    width,
    height,
    grid: { width, height, data },
    sensitivity: 50,
    cuts: [
      { id: `${pageId}-c1`, order: 0, rect: { x: 0.05, y: 0.04, width: 0.9, height: 0.24 }, inkRatio: 0.14, source: "auto" as const },
      { id: `${pageId}-c2`, order: 1, rect: { x: 0.05, y: 0.34, width: 0.9, height: 0.6 }, inkRatio: 0.28, source: "auto" as const },
    ],
  };
}

describe("스토리 아틀리에 4대 핵심 기능 내재화 검증 (마인드맵 · 대본/손그림 콘티 · 장면 프롬프트 · 이미지 생성)", () => {
  it("1) 마인드맵: 우측·하단 빠른 확장(+2), 5각도 심층 확장(+5), 로컬 비주얼 카드, 소재 승격, 양방향 동기화 및 콘티 컴파일이 동작한다", () => {
    const doc = createPlotrDocumentFromTemplate("proj-mindmap-suite", "rofan");
    const syncedBoard = buildSpatialMindmapFromStoryDocument(doc);
    const rootNode = syncedBoard.nodes.find((n) => n.id.startsWith("mm-root-"));
    expect(rootNode).toBeDefined();
    expect(syncedBoard.nodes.length).toBeGreaterThanOrEqual(1 + doc.assets.length + doc.cuts.length);

    const fastSeeds = buildDeterministicExpansionSeeds(rootNode!, "fast");
    expect(fastSeeds).toHaveLength(2);
    const expandedRight = applyMindmapBranchExpansion(syncedBoard, {
      anchorNodeId: rootNode!.id,
      direction: "right",
      seeds: fastSeeds,
      idPrefix: "fast-r",
    });
    expect(expandedRight.addedNodeIds).toHaveLength(2);

    const deepSeeds = buildDeterministicExpansionSeeds(rootNode!, "deep");
    expect(deepSeeds).toHaveLength(5);
    const expandedBottom = applyMindmapBranchExpansion(expandedRight.nextBoard, {
      anchorNodeId: rootNode!.id,
      direction: "bottom",
      seeds: deepSeeds,
      idPrefix: "deep-b",
    });
    expect(expandedBottom.addedNodeIds).toHaveLength(5);

    const visualDataUrl = renderLocalMindmapNodeImageDataUrl({
      titleKo: "은빛 회중시계 단서",
      bodyKo: "깨진 유리 시계 클로즈업",
    });
    expect(isStoryRasterDataUrl(visualDataUrl)).toBe(true);

    const sceneBranchNodeId = expandedBottom.addedNodeIds[0]!;
    const propBranchNodeId = expandedBottom.addedNodeIds[2]!;
    const withSceneImgBoard = updateSpatialMindmapNode(expandedBottom.nextBoard, sceneBranchNodeId, {
      imageDataUrl: visualDataUrl,
    });
    const withImageBoard = updateSpatialMindmapNode(withSceneImgBoard, propBranchNodeId, {
      titleKo: "황실 봉인 인장",
      bodyKo: "붉은 밀랍이 찍힌 비밀 서약서",
      imageDataUrl: visualDataUrl,
      assetCategory: "prop",
    });
    const updatedNode = withImageBoard.nodes.find((n) => n.id === propBranchNodeId)!;
    expect(updatedNode.imageDataUrl).toBe(visualDataUrl);

    const promoted = promoteMindmapNodeToConsistencyAsset(doc.assets, updatedNode, "prop");
    expect(promoted.added).toBe(true);
    expect(promoted.nextAssets.some((a) => a.name === "황실 봉인 인장" && a.referenceImageDataUrl === visualDataUrl)).toBe(
      true,
    );

    const boardNodes = withImageBoard.nodes.filter((n) => n.boardId === withImageBoard.rootBoardId);
    const boardArrows = withImageBoard.arrows.filter((a) => a.boardId === withImageBoard.rootBoardId);
    const compiled = compileSpatialMindmapBranchToConti({
      nodes: boardNodes,
      arrows: boardArrows,
      selectedNodeId: rootNode!.id,
    });
    expect(compiled.compiledScript).toContain("[컷 1]");
    expect(compiled.compiledScript).toContain("[컷 2]");
    expect(compiled.cutDrafts.some((d) => d.imageDataUrl === visualDataUrl)).toBe(true);
    expect(compiled.extractedAssets.some((a) => a.name === "황실 봉인 인장")).toBe(true);
  });

  it("2) 대본 2단계(간결·정밀 글콘티) 분석과 다중 손그림 콘티 분할·병합·캐릭터 시트·동반 대본 합성이 동작한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-conti-suite", "thriller");
    const novelText = [
      "비 내리는 골목 어귀에 강현이 우산을 접고 멈춰 섰다.",
      "가로등 불빛 아래 젖은 아스팔트가 차갑게 번들거렸다.",
      "골목 끝 창고 문틈으로 낯선 발자국이 이어져 있었다.",
      '강현: "이미 누군가 다녀갔군."',
      "강현이 손전등을 켜고 철문을 천천히 밀어 열었다.",
      "어둠 속에서 오래된 녹음기가 붉은 표시등을 깜빡였다.",
    ].join("\n\n");
    const novelDoc = { ...base, rawScript: novelText, inputMode: "webnovel-story" as const, cuts: [] };

    const concise = analyzeScriptToCutsWithDepth({ doc: novelDoc, depth: "concise" });
    const detailed = analyzeScriptToCutsWithDepth({ doc: novelDoc, depth: "detailed" });
    expect(detailed.cuts.length).toBeGreaterThanOrEqual(concise.cuts.length);
    expect(detailed.cuts[0]?.cameraShot).toContain("공간 진입 설정");
    expect(detailed.cuts.every((c) => Boolean(c.scenePrompt?.trim()) && Boolean(c.sceneEnvironment?.trim()))).toBe(true);

    const page1 = createSyntheticContiPage("page-1");
    const wideGeom = classifySketchCutGeometry(page1.cuts[0]!, page1.width, page1.height);
    const tallGeom = classifySketchCutGeometry(page1.cuts[1]!, page1.width, page1.height);
    expect(wideGeom.panelType).toBe("establishing");
    expect(tallGeom.panelType).toBe("eye-closeup");

    const splitPage = editContiPageCut(page1, page1.cuts[1]!.id, "split-h");
    expect(splitPage.cuts).toHaveLength(3);
    const mergedPage = editContiPageCut(splitPage, splitPage.cuts[1]!.id, "merge-next");
    expect(mergedPage.cuts).toHaveLength(2);

    const sheetPng = renderLocalMindmapNodeImageDataUrl({ titleKo: "강현 시트", bodyKo: "형사 트렌치코트" });
    const synthesized = synthesizeHandDrawnContiToStory({
      doc: novelDoc,
      pages: [mergedPage, createSyntheticContiPage("page-2")],
      companionScript: '[컷 1] 골목 전경\n강현: "도착했다."\n[컷 2] 창고 내부 단서 포착',
      characterSheets: [{ id: "sheet-1", name: "강현", dataUrl: sheetPng }],
      cropCutImageDataUrl: (p) => p.pageDataUrl,
      attachSketchAsCutImage: true,
    });
    expect(synthesized.cuts).toHaveLength(4);
    expect(synthesized.cuts[0]?.dialogues[0]?.text).toBe("도착했다.");
    expect(synthesized.cuts[0]?.contiSketchDataUrl).toBe(mergedPage.pageDataUrl);
    expect(synthesized.cuts[0]?.generatedImage?.origin).toBe("imported");
    expect(synthesized.cuts[0]?.scenePrompt).toContain("강현(외형과 의상은 연결된 인물 시트 기준 유지)");
    expect(synthesized.assets.some((a) => a.name === "강현" && a.referenceImageDataUrl === sheetPng)).toBe(true);
  });

  it("그림이 없는 대본 컷과 원본 대본을 저장 후 다시 열어도 보존한다", async () => {
    const doc = createPlotrDocumentFromTemplate("proj-conti-script-only", "thriller");
    const page = createSyntheticContiPage("page-with-two-panels");
    const script = '[컷 1] 문을 연다.\n[컷 2] 불을 켠다.\n[컷 3] 뒤를 돌아본다.\n강현: "마지막 대사."';
    const result = synthesizeHandDrawnContiToStory({
      doc,
      pages: [page],
      companionScript: script,
      characterSheets: [],
      cropCutImageDataUrl: () => ({ dataUrl: page.pageDataUrl, width: 17, height: 23 }),
    });
    expect(result.cuts).toHaveLength(3);
    expect(result.companionScript).toBe(script);
    expect(result.cuts[0]?.generatedImage).toMatchObject({ width: 17, height: 23 });
    expect(result.cuts[2]?.dialogues[0]?.text).toBe("마지막 대사.");
    expect(result.cuts[2]?.generatedImage).toBeUndefined();
    expect(result.cuts[2]?.renderReady).toBe(false);
    expect(result.cuts[2]?.scenePrompt).toBeTruthy();
    expect(result.compiledScript).toContain("마지막 대사.");
    const persisted = await savePlotrDocument({
      ...doc, rawScript: result.companionScript || result.compiledScript,
      cuts: result.cuts, assets: result.assets,
    });
    expect(persisted.savedToDevice).toBe(true);
    clearPlotrMemoryStoreForTest();
    localStorage.clear();
    const reopened = await loadPlotrDocument(doc.projectId);
    expect(reopened.rawScript).toBe(script);
    expect(reopened.cuts[2]?.dialogues[0]?.text).toBe("마지막 대사.");
    expect(reopened.cuts[2]?.scenePrompt).toBe(result.cuts[2]?.scenePrompt);
    expect(reopened.cuts[0]?.generatedImage?.dataUrl).toBe(page.pageDataUrl);
  });

  it("AI 응답보다 최신 수동 프롬프트를 우선하며 다른 컷의 변경은 유지한다", () => {
    const initial = populateDocumentScenePrompts(createPlotrDocumentFromTemplate("proj-prompt-late", "rofan"));
    const [target, other, ...rest] = initial.cuts;
    expect(target).toBeDefined();
    expect(other).toBeDefined();
    if (!target || !other) throw new Error("테스트 컷이 없어요.");
    const manuallyEdited = { ...initial, cuts: [{ ...target, scenePrompt: "수동으로 바꾼 문장" }, other, ...rest] };
    expect(() => applyAiCutScenePromptRewrite(manuallyEdited, initial, target.id, "늦은 응답")).toThrow("최신 프롬프트");
    const otherEdited = { ...other, scenePrompt: "다른 컷 편집" };
    const applied = applyAiCutScenePromptRewrite({ ...initial, cuts: [target, otherEdited, ...rest] }, initial, target.id, "새 프롬프트");
    expect(applied.cuts[0]?.scenePrompt).toBe("새 프롬프트");
    expect(applied.cuts[0]?.originalScenePrompt).toBe(target.originalScenePrompt);
    expect(applied.cuts[1]).toBe(otherEdited);
    expect(() => applyAiCutScenePromptRewrite({ ...initial, cuts: [other, ...rest] }, initial, target.id, "늦은 응답")).toThrow();
  });

  it("3) 장면별 프롬프트 생성: 8대 시각 규칙 정제, 장소별 환경 잠금, 원본 복원 및 5인 자문단 사전 점검이 동작한다", () => {
    const cleaned = sanitizeConcreteVisualSentence(
      "(카메라: 익스트림 클로즈업 85mm) 3000K 조명 아래 서서히 고개를 돌리더니 점점 눈을 크게 뜨는 순간",
    );
    expect(cleaned).not.toContain("3000K");
    expect(cleaned).not.toContain("85mm");
    expect(cleaned).not.toContain("클로즈업");
    expect(cleaned).not.toContain("서서히");
    expect(cleaned).not.toContain("점점");
    expect(cleaned).toContain("따뜻한 호박빛 광원");

    const seeded = createPlotrDocumentFromTemplate("proj-prompt-suite", "rofan");
    const populated = populateDocumentScenePrompts(seeded);
    expect(populated.cuts.every((c) => Boolean(c.scenePrompt) && c.scenePrompt === c.originalScenePrompt)).toBe(true);

    const sameLocCuts = populated.cuts.filter((c) => c.locationName === populated.cuts[0]?.locationName);
    if (sameLocCuts.length >= 2) {
      expect(sameLocCuts[0]?.sceneEnvironment).toBe(sameLocCuts[1]?.sceneEnvironment);
    }

    const firstId = populated.cuts[0]!.id;
    const userEditedDoc = {
      ...populated,
      cuts: populated.cuts.map((c) => (c.id === firstId ? { ...c, scenePrompt: "작가가 직접 고정한 장면 묘사" } : c)),
    };
    const repopulated = populateDocumentScenePrompts(userEditedDoc, { overwriteEdited: false });
    expect(repopulated.cuts[0]?.scenePrompt).toBe("작가가 직접 고정한 장면 묘사");

    const resetDoc = resetCutScenePromptToOriginal(repopulated, firstId);
    expect(resetDoc.cuts[0]?.scenePrompt).toBe(populated.cuts[0]?.originalScenePrompt);

    const sampleComposed = composeConcreteSceneVisualPrompt({
      cut: { ...populated.cuts[0]!, panelType: "eye-closeup", isFlashback: true },
      assets: populated.assets,
    });
    expect(sampleComposed.scenePrompt).toContain("눈 클로즈업");
    expect(sampleComposed.scenePrompt).toContain("회상 장면");
    expect(sampleComposed.scenePrompt).toContain("목록 밖 사물은 그리지 않는다");

    const review = evaluateContiReadinessPerspectives(populated);
    expect(review.advisors).toHaveLength(5);
    expect(review.voteSplitKo).toContain("찬성");
    expect(review.decisionFlipThresholdKo).toContain("[추정 기준]");
    expect(review.faultLineKo).toContain("↔");
  });

  it("4) 장면별 이미지 생성: 로컬 콘티 PNG 래스터(IHDR+IDAT+IEND), AI 요청의 프롬프트·환경·손그림 참조 결합 및 워크벤치 실마운트 흐름이 동작한다", async () => {
    const doc = populateDocumentScenePrompts(createPlotrDocumentFromTemplate("proj-render-suite", "rofan"));
    const firstCut = doc.cuts[0]!;
    const localRendered = renderLocalContiCutImage(doc, firstCut);
    expect(localRendered.origin).toBe("rendered");
    expect(isStoryRasterDataUrl(localRendered.dataUrl)).toBe(true);

    const sketchUrl = localRendered.dataUrl;
    const readyAssets = doc.assets.map((a) => ({ ...a, referenceImageDataUrl: sketchUrl }));
    const cutWithSketch = {
      ...firstCut,
      contiSketchDataUrl: sketchUrl,
      panelType: "establishing" as const,
      isFlashback: true,
      generatedImage: localRendered,
    };
    const genReq = buildStoryCutImageRequest(
      { ...doc, assets: readyAssets, cuts: [cutWithSketch, ...doc.cuts.slice(1)] },
      firstCut.id,
      { mode: "generate" },
    );
    expect(genReq.prompt).toContain("Visual beat description:");
    expect(genReq.prompt).toContain("Shared scene environment");
    expect(genReq.prompt).toContain("Panel type: 공간 설정 컷 (establishing).");
    expect(genReq.prompt).toContain("Flashback memory treatment");
    expect(genReq.references.some((r) => r.referenceId === `conti-sketch-${firstCut.id}` && r.role === "method")).toBe(
      true,
    );

    const restyleReq = buildStoryCutImageRequest(
      { ...doc, assets: readyAssets, cuts: [cutWithSketch, ...doc.cuts.slice(1)] },
      firstCut.id,
      { mode: "restyle" },
    );
    expect(restyleReq.prompt).not.toContain("Visual beat description:");
    expect(restyleReq.references[0]?.referenceId).toBe("original-composition");

    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-e2e-workbench" />
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByTestId("story-save-state").getAttribute("data-state")).toBe("saved"));

    // 대본 정밀 글콘티 분석 → 장면 프롬프트 카드 · 5인 자문단 카드 마운트 확인
    fireEvent.click(screen.getByTestId("plotr-template-rofan"));
    await waitFor(() => expect(screen.getByTestId("plotr-cut-strip-list").children.length).toBeGreaterThanOrEqual(4));
    fireEvent.click(screen.getByTestId("story-analysis-depth-detailed"));
    fireEvent.click(screen.getByTestId("plotr-split-cuts-btn"));
    await waitFor(() => expect(screen.getByTestId("story-perspectives-review-card")).toBeTruthy());

    // 첫 컷 장면 프롬프트 수정 후 '분석 원본으로 되돌리기' 확인
    const firstTextarea = screen.getAllByTestId(/^story-scene-prompt-textarea-/)[0] as HTMLTextAreaElement;
    const originalPromptValue = firstTextarea.value;
    expect(originalPromptValue.length).toBeGreaterThan(15);
    const activeCutId = firstTextarea.getAttribute("data-testid")!.replace("story-scene-prompt-textarea-", "");
    fireEvent.change(firstTextarea, { target: { value: "임시 수동 편집 프롬프트 문장" } });
    expect((screen.getByTestId(`story-scene-prompt-textarea-${activeCutId}`) as HTMLTextAreaElement).value).toBe(
      "임시 수동 편집 프롬프트 문장",
    );
    fireEvent.click(screen.getByTestId(`story-reset-prompt-btn-${activeCutId}`));
    expect((screen.getByTestId(`story-scene-prompt-textarea-${activeCutId}`) as HTMLTextAreaElement).value).toBe(
      originalPromptValue,
    );

    // 빈 컷 일괄 온디바이스 로컬 콘티 렌더링 → 모든 빈 컷이 즉시 렌더링되어 0컷이 됨
    fireEvent.click(screen.getByTestId("story-batch-local-render-btn"));
    await waitFor(() =>
      expect((screen.getByTestId("story-batch-local-render-btn") as HTMLButtonElement).disabled).toBe(true),
    );

    // 손그림 콘티 분석 드로어 개폐 및 마인드맵 직행·가지 확장·되돌리기 확인
    fireEvent.click(screen.getByTestId("story-open-hand-drawn-conti-btn"));
    expect(screen.getByTestId("story-hand-drawn-conti-drawer")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-open-hand-drawn-conti-btn"));

    fireEvent.click(screen.getByRole("button", { name: "장면 지도 열기" }));
    await act(async () => { await vi.dynamicImportSettled(); });
    const spatial = await screen.findByTestId("plotr-spatial-board-view");
    fireEvent.click(within(spatial).getByTestId("mindmap-sync-from-story-btn"));
    const nodeCards = within(spatial).getAllByTestId(/^spatial-node-/);
    expect(nodeCards.length).toBeGreaterThanOrEqual(4);
    fireEvent.click(within(nodeCards[0]!).getAllByRole("button")[0]!);
    fireEvent.click(within(spatial).getByTestId("mindmap-expand-deep-5angles-btn"));
    expect(within(spatial).getAllByTestId(/^spatial-node-/).length).toBe(nodeCards.length + 5);
    fireEvent.click(within(spatial).getByTestId("mindmap-undo-btn"));
    expect(within(spatial).getAllByTestId(/^spatial-node-/).length).toBe(nodeCards.length);
  });

  it("5) 신규 모듈 전수 450줄 이하 · OKLCH · 무금지패턴 · 무경쟁사/무REA 식별자 가드레일을 준수한다", () => {
    const createdModules = [
      "story-scene-visual-prompt.ts",
      "StorySceneVisualPromptCard.tsx",
      "story-mindmap-branch-expansion.ts",
      "StoryMindmapNodeInspector.tsx",
      "story-local-conti-rasterizer.ts",
      "story-hand-drawn-conti-analysis.ts",
      "story-hand-drawn-conti-raster.ts",
      "StoryHandDrawnContiDrawer.tsx",
      "StoryCutCardItem.tsx",
      "StoryScriptInputSection.tsx",
    ];
    for (const file of createdModules) {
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
