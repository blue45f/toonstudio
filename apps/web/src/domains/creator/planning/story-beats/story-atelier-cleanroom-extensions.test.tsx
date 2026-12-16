// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useState } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  StudioConsistencyAssetStrip,
  type ConsistencyAssetSlot,
} from "../../studio-cuttoon-editor/StudioConsistencyAssetStrip";
import {
  createBatchCutQueue,
  findArtStylePreset,
  removeOrClearConsistencyAsset,
  resolveContextPromptMode,
  restoreOriginalAssetAppearance,
  stepBatchCutQueue,
  updateConsistencyAssetAppearance,
} from "./story-beat-consistency-and-batch";
import {
  clearPlotrMemoryStoreForTest,
  createPlotrDocumentFromTemplate,
  parsePlotrDocumentState,
} from "./story-beat-device-store";
import { parseScriptToPlotrCuts } from "./story-beat-script-cut-engine";
import { PLOTR_FORMAT_META } from "./story-beat-types";
import { generateFourCutWebtoonFromIdea } from "./story-beat-visual-cut-renderer";
import { PlotrCutStripAndAssetsPane } from "./StoryBeatCutStripAndAssetsPane";
import { createStoryPromptCut } from "./story-prompt-cut";
import { PlotrStoryAtelierWorkbench } from "./StoryBeatStoryAtelierWorkbench";
import {
  MAX_RETENTION_DAYS,
  MAX_RETENTION_MS,
  clearAssetSnapshotVaultForTest,
  computeOklchSwatchFromChannels,
  createAssetVisualSnapshot,
  isSnapshotExpired,
  loadAssetSnapshotFromVault,
  saveAssetSnapshotToVault,
} from "./story-asset-snapshot-vault";
import {
  buildSeparatedLayerCutBundle,
  convertStoryDocumentToMotionEpisode,
  handoffStoryToMotionWebtoon,
} from "./story-motion-and-layered-export";
import { deriveBlockingToCutSpec } from "./story-atelier-presets-and-blocking";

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
  clearAssetSnapshotVaultForTest();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("스토리 아틀리에 클린룸 확장 6대 기능 + 비주얼 카드 UX", () => {
  it("1) 6종 빠른 제작 포맷(promo-shorts 9:16 훅→CTA · ai-drama 2.39:1 시네마)과 스키마 v1 하위 호환을 지원한다", () => {
    expect(Object.keys(PLOTR_FORMAT_META)).toEqual([
      "webtoon",
      "cuttoon",
      "print-manga",
      "video-storyboard",
      "promo-shorts",
      "ai-drama",
    ]);
    expect(PLOTR_FORMAT_META["promo-shorts"].aspectRatioCode).toBe("9:16");
    expect(PLOTR_FORMAT_META["promo-shorts"].resolutionLabel).toBe("1080×1920");
    expect(PLOTR_FORMAT_META["ai-drama"].aspectRatioCode).toBe("2.39:1");

    const script = [
      "[컷 1] 어둠 속에서 주인공 눈동자가 빛난다.",
      '주인공: "지금 시작한다."',
      "[컷 2] 속도를 높여 질주한다.",
      "[컷 3] 클라이맥스 충격 반전.",
      "[컷 4] 지금 바로 만나 보세요.",
    ].join("\n");

    const shortsCuts = parseScriptToPlotrCuts({
      script,
      format: "promo-shorts",
      inputMode: "script",
    });
    expect(shortsCuts).toHaveLength(4);
    expect(shortsCuts[0]!.cameraShot).toContain("9:16");
    expect(shortsCuts[0]!.cameraShot).toContain("훅");
    expect(shortsCuts[3]!.cameraShot).toContain("CTA");
    expect(
      shortsCuts.every(
        (c) => typeof c.durationSec === "number" && c.durationSec >= 2 && c.durationSec <= 3.5,
      ),
    ).toBe(true);

    const dramaCuts = parseScriptToPlotrCuts({
      script,
      format: "ai-drama",
      inputMode: "script",
    });
    expect(dramaCuts[0]!.cameraShot).toContain("2.39:1");
    expect(dramaCuts[0]!.subtitleTimingLabel).toMatch(/\d+\.\ds–\d+\.\ds/u);
    expect(dramaCuts[0]!.cameraMoveCue).toBeTruthy();

    const ideaShorts = generateFourCutWebtoonFromIdea({
      idea: "비 오는 옥상에서 옛 연인과 다시 마주쳤다",
      projectId: "proj-shorts",
      format: "promo-shorts",
    });
    expect(ideaShorts.cuts[0]!.durationSec).toBeLessThanOrEqual(3.5);
    expect(parsePlotrDocumentState(JSON.stringify(ideaShorts), "proj-shorts")?.format).toBe(
      "promo-shorts",
    );
  });

  it("2) 비파괴 일괄 소재 보호 + 30일 스냅샷 보관함 + 원래 외형 복원이 양쪽 스트립에서 동작한다", () => {
    expect(MAX_RETENTION_DAYS).toBe(30);
    const nowMs = Date.parse("2026-12-08T00:00:00.000Z");
    const freshSnap = createAssetVisualSnapshot({
      visualNote: "검은 코트와 은빛 머리칼",
      referenceImageDataUrl: "data:image/png;base64,ORIG_IMG",
      costumeOrMaterial: "검은 코트",
      nowIso: new Date(nowMs - 5 * 24 * 60 * 60 * 1000).toISOString(),
    });
    const expiredSnap = createAssetVisualSnapshot({
      visualNote: "만료된 외형",
      costumeOrMaterial: "옛 의상",
      nowIso: new Date(nowMs - MAX_RETENTION_MS - 10_000).toISOString(),
    });
    expect(isSnapshotExpired(freshSnap.savedAtIso, nowMs)).toBe(false);
    expect(isSnapshotExpired(expiredSnap.savedAtIso, nowMs)).toBe(true);

    saveAssetSnapshotToVault("proj-vault", "asset-a", "세레나", freshSnap, nowMs);
    saveAssetSnapshotToVault("proj-vault", "asset-old", "과거인물", expiredSnap, nowMs);
    expect(loadAssetSnapshotFromVault("proj-vault", "asset-a", nowMs)?.visualNote).toBe(
      "검은 코트와 은빛 머리칼",
    );
    expect(loadAssetSnapshotFromVault("proj-vault", "asset-old", nowMs)).toBeNull();

    // 참조 이미지만 있는 소재도 일괄 조립에서 절대 덮어쓰지 않는다.
    const doc = createPlotrDocumentFromTemplate("proj-vault", "rofan");
    const protectedAssets = doc.assets.map((asset, idx) =>
      idx === 0
        ? {
            ...asset,
            visualNote: "",
            referenceImageDataUrl: "data:image/png;base64,LOCKED_REF",
          }
        : asset,
    );
    const queue = createBatchCutQueue(protectedAssets, doc.cuts);
    expect(queue.pendingAssetIds).not.toContain(protectedAssets[0]!.id);
    const stepped = stepBatchCutQueue(
      queue,
      protectedAssets,
      doc.cuts,
      findArtStylePreset("anime"),
    );
    expect(stepped.nextAssets[0]!.referenceImageDataUrl).toBe("data:image/png;base64,LOCKED_REF");
    expect(stepped.nextAssets[0]!.visualNote).toBe("");

    // 외형 비우기/덮어쓰기 후 1클릭 복원
    const filled = doc.assets.find((a) => a.visualNote.trim().length > 0)!;
    const cleared = removeOrClearConsistencyAsset(doc.assets, filled.id, "proj-vault");
    expect(cleared.action).toBe("cleared-visual");
    const overwritten = updateConsistencyAssetAppearance(
      cleared.nextAssets,
      filled.id,
      { visualNote: "임시 변경 외형" },
      "proj-vault",
    );
    const restored = restoreOriginalAssetAppearance(overwritten, filled.id, "proj-vault");
    expect(restored.restored).toBe(true);
    expect(restored.nextAssets.find((a) => a.id === filled.id)?.visualNote).toBe(
      filled.visualNote,
    );

    // StudioConsistencyAssetStrip에서도 보존됨 배지 + 1차 비우기 후 '↩ 원래 외형 복원'이 동작한다.
    function StripHarness() {
      const [slots, setSlots] = useState<readonly ConsistencyAssetSlot[]>([
        {
          id: "slot-restore-1",
          category: "character",
          name: "서연",
          imageRef: "data:image/png;base64,SEOYEON_ORIG",
          styleNotes: "흑발 단발",
          pinnedCutIds: ["cut-1"],
        },
      ]);
      return (
        <StudioConsistencyAssetStrip
          projectId="proj-strip-restore"
          slots={slots}
          activeCutId="cut-1"
          onChangeSlots={setSlots}
        />
      );
    }
    render(<StripHarness />);
    expect(screen.getByTestId("studio-asset-protected-slot-restore-1").textContent).toContain(
      "보존됨",
    );
    fireEvent.click(screen.getByRole("button", { name: "서연 이미지 비우기" }));
    const restoreBtn = screen.getByTestId("studio-asset-restore-slot-restore-1");
    expect(restoreBtn.textContent).toContain("원래 외형 복원");
    fireEvent.click(restoreBtn);
    expect(screen.getByAltText("서연 참조 이미지").getAttribute("src")).toBe(
      "data:image/png;base64,SEOYEON_ORIG",
    );
  });

  it("3) 멀티모달 원고(.md)·이미지(.png) 첨부, OKLCH 추출, 음성 미지원 폴백 및 선택 개수 반응형 바가 동작한다", async () => {
    expect(computeOklchSwatchFromChannels(220, 80, 120)).toMatch(/^oklch\(/u);

    expect(resolveContextPromptMode([]).mode).toBe("create");
    expect(resolveContextPromptMode(["c1"]).mode).toBe("edit");
    expect(resolveContextPromptMode(["c1", "c2"], ["a1"]).mode).toBe("compose-ref");
    expect(resolveContextPromptMode(["c1", "c2"], ["a1"]).labelKo).toContain("다중 소재 참조 조합");

    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-multimodal" />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByTestId("story-save-state").getAttribute("data-state")).toBe("saved"));
    // jsdom 기본 환경에서는 음성 인식/낭독 버튼이 안전하게 비활성 폴백된다.
    expect((screen.getByTestId("story-voice-dictate-btn") as HTMLButtonElement).disabled).toBe(true);

    // .md 원고 파일 첨부 → 대본 텍스트 영역에 안전 로드
    const fileInput = screen.getByTestId("story-multimodal-file-input") as HTMLInputElement;
    const mdFile = new File(["[컷 1] 비 오는 옥상\n서윤: \"다시 만났네.\""], "episode1.md", {
      type: "text/markdown",
    });
    fireEvent.change(fileInput, { target: { files: [mdFile] } });
    await waitFor(() => {
      expect((screen.getByTestId("plotr-script-textarea") as HTMLTextAreaElement).value).toContain(
        "비 오는 옥상",
      );
    });

    // .png 참조 이미지 첨부 → DataURL 썸네일 & 보존됨 배지가 일관성 소재 줄에 등록
    const pngFile = new File([new Uint8Array([137, 80, 78, 71])], "주인공_서윤.png", {
      type: "image/png",
    });
    fireEvent.change(fileInput, { target: { files: [pngFile] } });
    await waitFor(() => {
      expect(screen.getByAltText("주인공_서윤 참조 썸네일")).toBeTruthy();
    });
  });

  it("4~6) 3D 구도 선행 배치, 모션 웹툰 1클릭 인계, 분리 레이어 번들 및 비주얼 카드(구도·조명·효과선·화풍)가 통합 동작한다", async () => {
    const blockingDerived = deriveBlockingToCutSpec({
      actors: [
        { id: "actor-a", labelKo: "세레나", x: 110, z: 74 },
        { id: "actor-b", labelKo: "카시안", x: 250, z: 74 },
      ],
      cameraAzimuthDeg: -36,
      cameraElevationDeg: 28,
      focalLengthMm: 82,
    });
    expect(blockingDerived.framingPreset).toBe("high-angle");
    expect(blockingDerived.cameraShot).toContain("82mm");

    const seeded = createPlotrDocumentFromTemplate("proj-handoff", "rofan");
    const episode = convertStoryDocumentToMotionEpisode(seeded);
    expect(episode.cuts).toHaveLength(seeded.cuts.length);
    const repository = { save: vi.fn(async () => undefined) };
    const withOriginals = { ...seeded, cuts: seeded.cuts.map((cut) => ({ ...cut, generatedImage: { dataUrl: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==", width: 1, height: 1, model: "fixture", prompt: "test", inputFingerprint: "test", createdAtIso: "2026-12-09T00:00:00Z" } })) };
    const handoff = await handoffStoryToMotionWebtoon(withOriginals, repository);
    expect(handoff.saved).toBe(true);
    expect(handoff.validationIssueCount).toBe(0);
    expect(handoff.href).toContain("/studio/motion-webtoon?deviceEpisode=");
    expect(repository.save).toHaveBeenCalledWith(handoff.episode);
    expect(handoff.episode.cuts[0]?.imageUrl).toBe(withOriginals.cuts[0]?.generatedImage.dataUrl);

    const layered = buildSeparatedLayerCutBundle(seeded);
    expect(layered.cuts[0]!.layers.lineart.labelKo).toBe("선화");
    expect(layered.cuts[0]!.layers.baseColor.labelKo).toBe("밑색");
    expect(layered.cuts[0]!.layers.speechBubbles.labelKo).toBe("말풍선");
    expect(layered.cuts[0]!.layers.dialogues.labelKo).toBe("대사");
    expect(layered.cuts[0]!.aspectExports.square1to1.ratio).toBe("1:1");
    expect(layered.cuts[0]!.aspectExports.vertical9to16.ratio).toBe("9:16");

    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-visual-ux" />
      </MemoryRouter>,
    );

    await waitFor(() => expect(screen.getByTestId("story-save-state").getAttribute("data-state")).toBe("saved"));
    // 목적별 빠른 시작 프리셋(홍보 애니 쇼츠) 클릭 → 9:16 컷 생성
    fireEvent.click(screen.getByTestId("story-audience-preset-promo-shorts"));
    await waitFor(() => expect(screen.getByTestId("plotr-format-promo-shorts").getAttribute("aria-pressed")).toBe("true"));
    await waitFor(() => expect(screen.getByTestId("story-save-state").getAttribute("data-state")).toBe("saved"));
    expect(screen.getByTestId("plotr-cut-strip-list").children.length).toBeGreaterThanOrEqual(4);

    // 3D 구도 선행 배치 무대 조작(초점거리 변경 + 컷 반영) & /studio/bg3d, /studio/poser 링크 확인
    expect(screen.getByTestId("story-3d-axis-status").textContent).toBe("180° 축 비교 불가");
    expect(screen.getByTestId("story-handoff-bg3d-link").getAttribute("href")).toContain(
      "/studio/bg3d",
    );
    expect(screen.getByTestId("story-handoff-poser-link").getAttribute("href")).toContain(
      "/studio/poser",
    );
    fireEvent.change(screen.getByTestId("story-3d-focal-slider"), { target: { value: "85" } });
    fireEvent.click(screen.getByTestId("story-3d-apply-cut-btn"));
    expect(screen.getByTestId("plotr-status-notice").textContent).toContain("85mm");

    // 효과선 5종 비주얼 카드 클릭
    const firstCutCard = screen.getByTestId("plotr-cut-strip-list").children[0]!;
    const cutId = firstCutCard.getAttribute("data-testid")!.replace("plotr-cut-card-", "");
    const speedBtn = screen.getByTestId(`story-cut-effect-${cutId}-speed`);
    fireEvent.click(speedBtn);
    expect(speedBtn.getAttribute("aria-pressed")).toBe("true");

    // 화풍 비주얼 DNA 카드 그리드 및 분리 레이어 번들 미리보기 확인
    expect(screen.getByTestId("story-art-style-visual-grid")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-export-layered-btn"));
    expect(screen.getByTestId("story-layered-bundle-preview").textContent).toContain("선화");
  });

  it("선택한 두 컷의 공통 소재를 한 번만 세고 새 컷의 참조와 같은 개수를 표시한다", () => {
    const doc = createPlotrDocumentFromTemplate("combined-references", "rofan");
    const [a, b] = doc.assets;
    const [first, second] = doc.cuts;
    if (!a || !b || !first || !second) throw new Error("두 컷과 소재 두 개가 필요합니다.");
    const cuts = [
      { ...first, sceneTitle: "앞 장면", referencedAssetIds: [a.id] },
      { ...second, sceneTitle: "뒷 장면", referencedAssetIds: [a.id, b.id] },
    ];
    const document = { ...doc, cuts };
    render(<MemoryRouter><PlotrCutStripAndAssetsPane document={document} expertMode={false} onUpdateDocument={vi.fn()} /></MemoryRouter>);
    expect(screen.getByText("1컷 선택 · 수정")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("뒷 장면 다중 선택 토글"));
    expect(screen.getByText("4개 선택 · 참조 조합")).toBeTruthy();
    expect(screen.getByText(/소재 2 참조 · 그림체/u)).toBeTruthy();
    expect(createStoryPromptCut(document, "두 장면 연결", [first.id, second.id]).referencedAssetIds).toEqual([a.id, b.id]);
    fireEvent.click(screen.getByLabelText("앞 장면 다중 선택 토글"));
    fireEvent.click(screen.getByLabelText("뒷 장면 다중 선택 토글"));
    expect(screen.getByText("0개 선택 · 생성")).toBeTruthy();
    expect(screen.queryByText(/소재 \d+ 참조 · 그림체/u)).toBeNull();
  });

  it("같은 컷 ID를 가진 다른 작업실에 3D 구도 입력과 적용 대상을 넘기지 않는다", () => {
    const first = createPlotrDocumentFromTemplate("blocking-a", "rofan");
    const second = { ...first, projectId: "blocking-b" };
    const commit = vi.fn<(update: (previous: typeof first) => typeof first) => void>();
    const renderPane = (document: typeof first, readOnly = false) =>
      <MemoryRouter><PlotrCutStripAndAssetsPane document={document} expertMode={false}
        onUpdateDocument={commit} readOnly={readOnly} /></MemoryRouter>;
    const { rerender } = render(renderPane(first));
    const getFocal = () => screen.getByRole("slider", { name: /초점거리/u }) as HTMLInputElement;
    const focalBefore = getFocal().value;
    fireEvent.change(getFocal(), { target: { value: focalBefore === "85" ? "24" : "85" } });
    expect(getFocal().value).not.toBe(focalBefore);
    fireEvent.click(screen.getByTestId("story-3d-apply-cut-btn"));
    const [update] = commit.mock.calls[0]!;
    expect(update(first)).not.toBe(first);
    expect(update(second)).toBe(second);

    rerender(renderPane(second, true));
    expect(getFocal().value).toBe(focalBefore);
    const apply = screen.getByTestId<HTMLButtonElement>("story-3d-apply-cut-btn");
    expect(apply.disabled).toBe(true);
    fireEvent.click(apply);
    expect(commit).toHaveBeenCalledTimes(1);
  });

  it("새 작업실의 제목과 접근성 이름이 일치하고 기본 화면에 외부 서비스명이 없다", async () => {
    render(<MemoryRouter><PlotrStoryAtelierWorkbench projectId="story-label-check" /></MemoryRouter>);
    await waitFor(() => expect(screen.getByTestId("story-save-state").getAttribute("data-state")).toBe("saved"));
    const name = "스토리·컷 콘티 작업실";
    const studio = screen.getByRole("region", { name });
    expect(studio.getAttribute("aria-labelledby")).toBe(screen.getByRole("heading", { name }).id);
    const attributes = ["aria-label", "title", "alt", "placeholder"];
    const labels = [studio, ...Array.from(studio.querySelectorAll("[aria-label], [title], [alt], [placeholder]"))]
      .flatMap((element) => attributes.map((key) => element.getAttribute(key)));
    expect([studio.textContent, ...labels].join(" ")).not.toMatch(/plotr|플로터/iu);
  });

  it("확장 모듈의 450줄 제한, OKLCH, 금지 패턴과 REA 식별자 규칙을 지킨다", () => {
    const newFiles = [
      "story-asset-snapshot-vault.ts",
      "story-atelier-presets-and-blocking.ts",
      "story-motion-and-layered-export.ts",
      "StoryVisualFormatCards.tsx",
      "StoryMultimodalComposerBar.tsx",
      "story-browser-speech.ts",
      "StoryThreeDBlockingStrip.tsx",
      "StoryVisualControlCards.tsx",
    ];
    for (const file of [...newFiles, "story-beat-consistency-and-batch.ts", "story-project-assets.ts"]) {
      const code = readFileSync(resolve(__dirname, file), "utf8");
      expect(code, file).not.toMatch(/\bev_[0-9a-f]{8,}|REA\s+관찰/u);
    }
    for (const file of newFiles) {
      const src = readFileSync(resolve(__dirname, file), "utf8");
      expect(src.split("\n").length, file).toBeLessThanOrEqual(450);
      expect(src, file).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
      expect(src, file).not.toMatch(/\brgb\s*\(/u);
      expect(src, file).not.toMatch(/:\s*any\b/u);
      expect(src, file).not.toMatch(/\bev_[0-9a-f]{16,}/u);
      expect(src, file).not.toContain("localStorage");
      expect(src, file).not.toContain("transition-all");
      expect(src, file).not.toContain("animate-spin");
      expect(src, file).not.toContain("bg-white");
      expect(src, file).not.toContain("font-black");
    }
  });
});
