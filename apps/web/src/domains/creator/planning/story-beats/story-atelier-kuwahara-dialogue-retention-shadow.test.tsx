// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CUBE_LUT_3D_SIZE,
  applyAnisotropicKuwaharaRgba,
  bakeCutAnisotropicKuwaharaOnDevice,
  buildEpisodeOklab3dCubeLut,
} from "./story-anisotropic-kuwahara-and-lut";
import { clearAssetSnapshotVaultForTest } from "./story-asset-snapshot-vault";
import {
  clearPlotrMemoryStoreForTest,
  createPlotrDocumentFromTemplate,
} from "./story-beat-device-store";
import type { PlotrDocumentState, StoryThreeDBlockingState } from "./story-beat-types";
import {
  analyzeCharacterDialogueNetwork,
  buildEpisodeFountainScreenplay,
  classifyKoreanUtteranceRegister,
  harmonizePairwiseKoreanRegisterDrifts,
} from "./story-character-dialogue-network";
import { storyImageTrashRepository } from "./story-image-trash-storage";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  boostEpisodeRetentionAndCliffhanger,
  simulateEpisodeRetentionAndPaywall,
} from "./story-retention-paywall-simulator";
import { solveThreeDStageLightingRig } from "./story-three-d-lighting-rig";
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

describe("스토리 아틀리에 이방성 쿠와하라/3D .cube LUT · 인물 대사 관계망/화계 정합/Fountain · 독자 잔존율/유료 절단점 · 3D 시네마틱 바닥 그림자", () => {
  it("1) 이방성 쿠와하라 회화풍 필터가 먹선을 100% 보존하면서 노이즈 분산을 감쇠시키고, 17×17×17 3D .cube LUT(4,913 격자)를 생성한다", () => {
    const w = 48;
    const h = 48;
    const pixels = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const p = (y * w + x) * 4;
        if (x === 24) {
          // 중앙 먹선(선화)
          pixels[p] = 18;
          pixels[p + 1] = 20;
          pixels[p + 2] = 26;
        } else {
          const jitter = ((x * 17 + y * 31) % 37) - 18;
          const base = x < 24 ? 172 : 124;
          pixels[p] = base + jitter;
          pixels[p + 1] = base + 12 - jitter;
          pixels[p + 2] = base + 24;
        }
        pixels[p + 3] = 255;
      }
    }

    const filtered = applyAnisotropicKuwaharaRgba({ width: w, height: h, pixels });
    const inkP = (24 * w + 24) * 4;
    expect([filtered.pixels[inkP], filtered.pixels[inkP + 1], filtered.pixels[inkP + 2]]).toEqual([
      18, 20, 26,
    ]);

    // 좌측 채색 면(x in [4..18]) 고주파 노이즈 표준편차가 유의미하게 감소하는지 검증
    let varBefore = 0;
    let varAfter = 0;
    let cnt = 0;
    for (let y = 8; y < 40; y += 1) {
      for (let x = 4; x <= 18; x += 1) {
        const p = (y * w + x) * 4;
        varBefore += (pixels[p]! - 172) ** 2;
        varAfter += (filtered.pixels[p]! - 172) ** 2;
        cnt += 1;
      }
    }
    expect(varAfter / cnt).toBeLessThan((varBefore / cnt) * 0.45);

    const baseDoc = createPlotrDocumentFromTemplate("proj-kuwahara-lut", "rofan");
    const baked = bakeCutAnisotropicKuwaharaOnDevice(baseDoc, baseDoc.cuts[0]!.id, {
      width: w,
      height: h,
      pixels,
    });
    expect(baked.cuts[0]!.generatedImage?.model).toBe("local-anisotropic-kuwahara-painterly");

    const cubeText = buildEpisodeOklab3dCubeLut(baseDoc);
    const dataRows = cubeText
      .split("\n")
      .filter((line) => /^\d\.\d{6}\s+\d\.\d{6}\s+\d\.\d{6}$/u.test(line));
    expect(cubeText).toContain(`LUT_3D_SIZE ${CUBE_LUT_3D_SIZE}`);
    expect(dataRows.length).toBe(CUBE_LUT_3D_SIZE ** 3);
    expect(dataRows[0]).toBe("0.000000 0.000000 0.000000");
  });

  it("2) 인물 대사 관계망이 방향별(A -> B) 존댓말·반말 화계 이탈을 검출·교정하고 표준 .fountain 시나리오를 출력한다", () => {
    expect(classifyKoreanUtteranceRegister("오늘부터 제가 호위하겠습니다.")).toBe("polite");
    expect(classifyKoreanUtteranceRegister("네가 왜 여기 왔어?")).toBe("casual");

    const base = createPlotrDocumentFromTemplate("proj-register-drift", "rofan");
    const customDoc: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.slice(0, 4).map((c, idx) => ({
        ...c,
        locationName: "황궁 정원",
        tensionScore: 55,
        isFlashback: false,
        dialogues:
          idx < 3
            ? [
                { id: `d-a-${idx}`, speaker: "카시안", text: "공녀님, 준비를 마쳤습니다.", kind: "speech" },
                { id: `d-b-${idx}`, speaker: "이벨린", text: "고마워요, 이제 출발해요.", kind: "speech" },
              ]
            : [
                // 4번째 컷에서 카시안 -> 이벨린 방향이 갑자기 반말('했어')로 이탈!
                { id: "d-a-drift", speaker: "카시안", text: "문 앞에서 기다리고 있었어.", kind: "speech" },
                { id: "d-b-3", speaker: "이벨린", text: "수고했어요.", kind: "speech" },
              ],
      })),
    };

    const report = analyzeCharacterDialogueNetwork(customDoc);
    expect(report.characters.length).toBe(2);
    expect(report.pairInteractionCount).toBe(1);
    expect(report.registerDriftFindings.length).toBe(1);
    expect(report.registerDriftFindings[0]!.speaker).toBe("카시안");
    expect(report.registerDriftFindings[0]!.dominantRegister).toBe("polite");

    const fixed = harmonizePairwiseKoreanRegisterDrifts(customDoc);
    expect(fixed.fixedCount).toBe(1);
    expect(analyzeCharacterDialogueNetwork(fixed.nextDocument).registerDriftFindings.length).toBe(0);

    const fountain = buildEpisodeFountainScreenplay(customDoc.title, fixed.nextDocument.cuts);
    expect(fountain).toContain("Title:");
    expect(fountain).toContain("INT./EXT. 황궁 정원");
    expect(fountain).toContain("카시안");
  });

  it("3) 독자 완독 잔존율·유료 미리보기 절단점 시뮬레이터와 훅 부스터가 루즈한 회차의 오프닝 훅과 완독률을 개선한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-retention", "thriller");
    const flatDoc: PlotrDocumentState = {
      ...base,
      cuts: base.cuts.map((c) => ({
        ...c,
        tensionScore: 30,
        framingPreset: "bust",
        cameraSide: "center",
        effectLine: "none",
        dialogues: [
          {
            id: `long-${c.id}`,
            speaker: "화자",
            text: "끝없이 이어지는 긴 설명 대사가 초반부터 독자의 엄지 스크롤을 붙잡지 못하고 피로감을 유발하는 구간입니다.",
            kind: "speech",
          },
        ],
      })),
    };

    const before = simulateEpisodeRetentionAndPaywall(flatDoc);
    expect(before.sagCutNumbers.length).toBeGreaterThanOrEqual(2);
    expect(before.recommendedPaywallCutNumber).toBeGreaterThanOrEqual(
      Math.floor(flatDoc.cuts.length * 0.5),
    );

    const boosted = boostEpisodeRetentionAndCliffhanger(flatDoc);
    expect(boosted.afterReport.openingHookScore).toBeGreaterThan(before.openingHookScore);
    expect(boosted.afterReport.predictedCompletionPct).toBeGreaterThan(
      before.predictedCompletionPct,
    );
    expect(boosted.afterReport.paywallConversionScore).toBeGreaterThan(
      before.paywallConversionScore,
    );
  });

  it("4) 3D 주광원 태양 경로 솔버가 조명 무드·카메라 위상각에 따라 렘브란트/역광 림라이트/정면광을 분류하고 바닥 투영 그림자를 계산한다", () => {
    const state: StoryThreeDBlockingState = {
      actors: [
        { id: "actor-a", labelKo: "A", x: 120, z: 74 },
        { id: "actor-b", labelKo: "B", x: 240, z: 74 },
      ],
      cameraAzimuthDeg: 0,
      cameraElevationDeg: 10,
      focalLengthMm: 50,
    };

    const neonBacklit = solveThreeDStageLightingRig(state, "neon-night");
    expect(neonBacklit.pattern).toBe("rim-backlight");
    expect(neonBacklit.shadows.length).toBe(2);

    const sunnyRembrandt = solveThreeDStageLightingRig(state, "sunny");
    expect(sunnyRembrandt.pattern).toBe("rembrandt");

    const doc = createPlotrDocumentFromTemplate("proj-zip-round12", "rofan");
    const masterZip = buildEpisodeSubmissionMasterZip(doc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("nle/episode-look-17x17x17.cube");
    expect(zipPaths).toContain("script/episode-screenplay.fountain");
  });

  it("5) 워크벤치 실마운트 E2E에서 쿠와하라 회화화·3D LUT·독자 훅 부스터·시나리오(.fountain)·3D 바닥 그림자가 모두 동작하고 450줄 가드레일을 통과한다", async () => {
    vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockResolvedValue({
      entries: [],
      expiredCount: 0,
      cleanupPending: false,
    });
    const textDownloadSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);

    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-round12-e2e" />
      </MemoryRouter>,
    );
    await waitFor(() =>
      expect(screen.getByTestId("story-save-state").getAttribute("data-state")).toBe("saved"),
    );

    fireEvent.click(screen.getByTestId("plotr-template-rofan"));
    await screen.findByTestId("plotr-cut-strip-list");
    await waitFor(() =>
      expect(screen.getByTestId("plotr-template-rofan").closest("fieldset")?.disabled).toBe(false),
    );

    // 1) 3D 뷰파인더 조명 명암 패턴 배지 및 바닥 그림자 레이어 확인
    expect(screen.getByTestId("story-3d-lighting-setup-badge")).toBeTruthy();
    expect(screen.getByTestId("story-3d-ground-cast-shadows")).toBeTruthy();

    // 2) 첫 번째 컷 부분 편집 드로어에서 3D 컬러 LUT(.cube) 내보내기 & 이방성 쿠와하라 회화화 베이킹
    const openEditBtn = screen.getAllByTestId(/^story-open-region-edit-/u)[0]!;
    const cutId = openEditBtn.getAttribute("data-testid")!.replace("story-open-region-edit-", "");
    fireEvent.click(openEditBtn);

    fireEvent.click(await screen.findByTestId(`story-cut-export-cube-lut-btn-${cutId}`));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-look-17x17x17\.cube$/u),
      expect.stringContaining("LUT_3D_SIZE 17"),
      "text/plain;charset=utf-8",
    );

    fireEvent.click(screen.getByTestId(`story-cut-bake-kuwahara-btn-${cutId}`));
    await waitFor(() =>
      expect(screen.getByTestId("plotr-status-notice").textContent).toContain("쿠와하라"),
    );

    // 3) 텐션·스타일 패널에서 오프닝·클리프행어 훅 강화 및 Fountain 시나리오 내보내기
    fireEvent.click(screen.getByTestId("story-boost-retention-hook-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("plotr-status-notice").textContent).toContain("클리프행어"),
    );

    fireEvent.click(screen.getByTestId("story-export-fountain-screenplay-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-screenplay\.fountain$/u),
      expect.stringContaining("Title:"),
      "text/plain;charset=utf-8",
    );

    const round12Files = [
      "story-anisotropic-kuwahara-and-lut.ts",
      "story-character-dialogue-network.ts",
      "story-retention-paywall-simulator.ts",
      "story-three-d-lighting-rig.ts",
      "StoryDialogueNetworkCard.tsx",
      "StoryRetentionPaywallCard.tsx",
      "StoryCutNprAndPsdControls.tsx",
      "StoryThreeDViewfinderSvg.tsx",
      "StoryThreeDBlockingStrip.tsx",
      "StoryBeatTensionAndStylePanel.tsx",
      "story-platform-submission-zip.ts",
    ];
    for (const file of round12Files) {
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
  });
});
