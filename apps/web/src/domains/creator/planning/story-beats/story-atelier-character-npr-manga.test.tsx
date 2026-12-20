// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAssetSnapshotVaultForTest, loadAssetSnapshotFromVault } from "./story-asset-snapshot-vault";
import { auditCharacterConsistencyAcrossCuts } from "./story-beat-character-sheet-model";
import {
  clearPlotrMemoryStoreForTest,
  createPlotrDocumentFromTemplate,
} from "./story-beat-device-store";
import { batchToggleCutBubbles } from "./story-beat-script-cut-engine";
import {
  lockCharacterTurnaroundOnAsset,
  renderCharacterTurnaroundSheetPng,
} from "./story-character-turnaround-sheet";
import { storyImageTrashRepository } from "./story-image-trash-storage";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import {
  bakeCutNprEffectLinesOnDevice,
  harmonizeSceneCutColorContinuity,
} from "./story-npr-effect-and-continuity";
import { decodePngDataUrlToRgba } from "./story-png-rgba-decoder";
import { compositePrintMangaPagesPng } from "./story-print-manga-page-compositor";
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
  clearAssetSnapshotVaultForTest();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function buildSolidTintPngWithInkFrame(w: number, h: number, r: number, g: number, b: number): string {
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const p = (y * w + x) * 4;
      const isInk = x === 4 || x === w - 5 || y === 4 || y === h - 5;
      rgba[p] = isInk ? 18 : r;
      rgba[p + 1] = isInk ? 20 : g;
      rgba[p + 2] = isInk ? 28 : b;
      rgba[p + 3] = 255;
    }
  }
  return encodeRgbaPixelsToPngDataUrl(w, h, rgba);
}

describe("스토리 아틀리에 캐릭터 턴어라운드 · 실픽셀 NPR 효과선 · 장소 색감 연속성 · B5 출판 조판 검증", () => {
  it("1) 캐릭터 3각도 턴어라운드(0°/35°/180°) + 2×2 4표정 매트릭스 PNG가 무손실 합성되고 30일 원본 스냅샷과 함께 참조 잠금된다", () => {
    const doc = createPlotrDocumentFromTemplate("proj-turnaround-test", "rofan");
    const audit = auditCharacterConsistencyAcrossCuts(doc.assets, doc.cuts, doc.codexEntries);
    const firstProfile = audit.profiles[0]!;

    const sheet = renderCharacterTurnaroundSheetPng(firstProfile);
    expect(sheet.widthPx).toBe(360);
    expect(sheet.heightPx).toBe(216);
    expect(sheet.angles).toEqual(["front-0", "three-quarter-35", "back-180"]);
    expect(sheet.expressions).toEqual(["calm", "tense", "angry", "smile"]);

    const decoded = decodePngDataUrlToRgba(sheet.dataUrl);
    expect(decoded).not.toBeNull();
    expect(decoded!.width).toBe(360);
    expect(decoded!.height).toBe(216);

    // 좌측 턴어라운드 인물 영역과 우측 4표정 셀, 하단 3색 스워치 바가 실제 다른 색상 픽셀로 채워졌는지 확인
    const bgR = decoded!.pixels[0];
    const frontTorsoIdx = (122 * 360 + 46) * 4;
    const swatchHairIdx = (196 * 360 + 40) * 4;
    const swatchEyeIdx = (196 * 360 + 160) * 4;
    expect(decoded!.pixels[frontTorsoIdx]).not.toBe(bgR);
    expect(
      decoded!.pixels[swatchHairIdx] !== decoded!.pixels[swatchEyeIdx] ||
        decoded!.pixels[swatchHairIdx + 1] !== decoded!.pixels[swatchEyeIdx + 1],
    ).toBe(true);

    // 소재 참조 잠금 시 referenceImageDataUrl이 설정되고 기존 외형 메모가 30일 보관함에 백업된다.
    const locked = lockCharacterTurnaroundOnAsset(doc, firstProfile.assetId);
    const updatedAsset = locked.nextDocument.assets.find((a) => a.id === firstProfile.assetId)!;
    expect(updatedAsset.referenceImageDataUrl).toContain("data:image/png;base64,");
    const vaultSnap = loadAssetSnapshotFromVault(doc.projectId, firstProfile.assetId);
    expect(vaultSnap).not.toBeNull();
    expect(vaultSnap!.visualNote).toBe(firstProfile.visualNote);
  });

  it("2) 실픽셀 NPR 효과선(집중선·속도선·낙하선·플래시)이 피사체 중심 보호 홀을 유지하며 합성되고, 동일 장소 OKLab 색감 연속성 보정이 DeltaE를 줄인다", () => {
    const baseDoc = createPlotrDocumentFromTemplate("proj-npr-continuity", "regression-hunter");
    const cleanPng = buildSolidTintPngWithInkFrame(64, 64, 215, 224, 238);
    const driftedWarmPng = buildSolidTintPngWithInkFrame(64, 64, 152, 118, 92);

    const sameLoc = baseDoc.cuts[0]!.locationName;
    const seededDoc = {
      ...baseDoc,
      cuts: baseDoc.cuts.map((cut, idx) =>
        idx === 0
          ? {
              ...cut,
              locationName: sameLoc,
              cameraSide: "center" as const,
              generatedImage: {
                origin: "rendered" as const,
                dataUrl: cleanPng,
                width: 64,
                height: 64,
                model: "test-anchor",
                prompt: "anchor",
                createdAtIso: new Date().toISOString(),
                inputFingerprint: "fp-anchor",
              },
            }
          : idx === 1
            ? {
                ...cut,
                locationName: sameLoc,
                isFlashback: false,
                generatedImage: {
                  origin: "rendered" as const,
                  dataUrl: driftedWarmPng,
                  width: 64,
                  height: 64,
                  model: "test-drifted",
                  prompt: "drifted",
                  createdAtIso: new Date().toISOString(),
                  inputFingerprint: "fp-drifted",
                },
              }
            : cut,
      ),
    };

    // 1) 집중선 베이킹: 외곽에는 먹선이 찍히되 정중앙 피사체 보호 영역(32, 27)은 원본 픽셀이 100% 보존된다.
    const focusDoc = bakeCutNprEffectLinesOnDevice(seededDoc, seededDoc.cuts[0]!.id, "focus");
    const focusDec = decodePngDataUrlToRgba(focusDoc.cuts[0]!.generatedImage!.dataUrl)!;
    const centerIdx = (27 * 64 + 32) * 4;
    expect(focusDec.pixels[centerIdx]).toBe(215);
    expect(focusDec.pixels[centerIdx + 1]).toBe(224);
    let darkOuterPixels = 0;
    for (let i = 0; i < 64 * 64; i += 1) {
      if ((focusDec.pixels[i * 4] ?? 255) < 80) darkOuterPixels += 1;
    }
    expect(darkOuterPixels).toBeGreaterThan(240);
    expect(focusDoc.cuts[0]!.sourceImages?.length).toBe(1);

    // 2) 동일 장소 연속 컷 OKLab 색감 연속성 보정: DeltaE 편차가 유의미하게 감소하고 먹선 프레임(4, 4)은 그대로 유지된다.
    const harmonized = harmonizeSceneCutColorContinuity(seededDoc, 0.75);
    expect(harmonized.harmonizedCutCount).toBeGreaterThanOrEqual(1);
    expect(harmonized.afterMeanDeltaE).toBeLessThan(harmonized.beforeMeanDeltaE * 0.45);
    const secondDec = decodePngDataUrlToRgba(harmonized.nextDocument.cuts[1]!.generatedImage!.dataUrl)!;
    const inkCornerIdx = (4 * 64 + 4) * 4;
    expect(secondDec.pixels[inkCornerIdx]).toBe(18);
  });

  it("3) B5 출판만화 다단 페이지 조판이 좌→우(한국 만화) 및 우→좌(일본 단행본) 읽기 순서와 사선 거터·말풍선을 정확히 반영한다", () => {
    const baseDoc = createPlotrDocumentFromTemplate("proj-b5-manga", "thriller");
    const docWithBubbles = {
      ...baseDoc,
      cuts: batchToggleCutBubbles(baseDoc.cuts, true).map((c, idx) =>
        idx === 0 ? { ...c, panelType: "normal" as const, framingPreset: "bust" as const, tensionScore: 84 } : c,
      ),
    };

    const ltrPages = compositePrintMangaPagesPng(docWithBubbles, { readingDirection: "ltr", cutsPerPage: 4 });
    const rtlPages = compositePrintMangaPagesPng(docWithBubbles, { readingDirection: "rtl", cutsPerPage: 4 });
    expect(ltrPages.length).toBeGreaterThanOrEqual(1);
    expect(rtlPages.length).toBe(ltrPages.length);

    const ltrFirstTwo = ltrPages[0]!.panelSlots.slice(0, 2);
    const rtlFirstTwo = rtlPages[0]!.panelSlots.slice(0, 2);
    // 같은 2칸 분할 단에서 LTR은 1번 칸이 왼쪽, RTL은 1번 칸이 오른쪽에 배치된다.
    expect(ltrFirstTwo[0]!.x).toBeLessThan(ltrFirstTwo[1]!.x);
    expect(rtlFirstTwo[0]!.x).toBeGreaterThan(rtlFirstTwo[1]!.x);

    const decodedPage = decodePngDataUrlToRgba(rtlPages[0]!.dataUrl);
    expect(decodedPage).not.toBeNull();
    expect(decodedPage!.width).toBe(340);
    expect(decodedPage!.height).toBe(482);
  });

  it("4) 워크벤치 실마운트 E2E에서 캐릭터 턴어라운드 잠금·실픽셀 효과선 베이킹·색감 연속성 보정·B5 출판 페이지 조판이 동작하고 줄 수·위생 가드레일을 준수한다", async () => {
    vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockResolvedValue({
      entries: [],
      expiredCount: 0,
      cleanupPending: false,
    });

    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-round4-e2e" />
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByTestId("story-save-state").getAttribute("data-state")).toBe("saved"));

    fireEvent.click(screen.getByTestId("plotr-template-rofan"));
    await screen.findByTestId("plotr-cut-strip-list");
    await waitFor(() => expect(screen.getByTestId("plotr-template-rofan").closest("fieldset")?.disabled).toBe(false));

    // 1) 캐릭터 바이블 카드에서 3각도 턴어라운드·4표정 시트 생성 & 참조 잠금
    const turnaroundBtn = screen.getAllByTestId(/^plotr-char-turnaround-btn-/)[0]!;
    const assetId = turnaroundBtn.getAttribute("data-testid")!.replace("plotr-char-turnaround-btn-", "");
    fireEvent.click(turnaroundBtn);
    expect(await screen.findByTestId(`plotr-char-turnaround-preview-${assetId}`)).toBeTruthy();

    // 2) 전체 컷 선화 채색 후 동일 장소 색감 연속성 보정 실행
    fireEvent.click(screen.getByTestId("story-batch-autocolor-btn"));
    fireEvent.click(screen.getByTestId("story-batch-continuity-harmonize-btn"));
    await waitFor(() => expect(screen.getByTestId("plotr-status-notice").textContent).toContain("색온도"));

    // 3) 부분 편집 모달에서 실픽셀 NPR 효과선 베이킹 실행
    const openEditBtn = screen.getAllByTestId(/^story-open-region-edit-/)[0]!;
    const cutId = openEditBtn.getAttribute("data-testid")!.replace("story-open-region-edit-", "");
    fireEvent.click(openEditBtn);
    const editDrawer = screen.getByTestId(`story-cut-quick-edit-drawer-${cutId}`);
    fireEvent.change(within(editDrawer).getByTestId(`story-cut-npr-effect-select-${cutId}`), {
      target: { value: "speed" },
    });
    fireEvent.click(within(editDrawer).getByTestId(`story-cut-bake-effect-btn-${cutId}`));
    await waitFor(() => expect(screen.getByTestId("plotr-status-notice").textContent).toContain("실픽셀 효과선"));

    // 4) 04 출력 단계에서 우→좌 B5 출판만화 다단 페이지 조판 미리보기 확인
    fireEvent.click(screen.getByTestId("story-stage-filter-output"));
    fireEvent.change(screen.getByTestId("story-print-manga-reading-dir"), { target: { value: "rtl" } });
    fireEvent.click(screen.getByTestId("story-compose-print-manga-btn"));
    expect(await screen.findByTestId("story-print-manga-preview")).toBeTruthy();

    // 5) 모든 신규·분리 모듈 <= 450줄 및 대형 컨테이너 <= 800줄 & 무금지패턴 감사
    const files450 = [
      "story-character-turnaround-sheet.ts",
      "StoryCharacterBibleCardItem.tsx",
      "StoryBeatCharacterConsistencySheet.tsx",
      "story-npr-effect-and-continuity.ts",
      "StoryCutQuickEditModal.tsx",
      "story-print-manga-page-compositor.ts",
      "StoryWebtoonMobilePreflightCard.tsx",
    ];
    for (const file of files450) {
      const src = readFileSync(resolve(__dirname, file), "utf8");
      expect(src.split("\n").length, `${file} <= 450 lines`).toBeLessThanOrEqual(450);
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
    const paneSrc = readFileSync(resolve(__dirname, "StoryBeatCutStripAndAssetsPane.tsx"), "utf8");
    expect(paneSrc.split("\n").length).toBeLessThanOrEqual(800);
  });
});
