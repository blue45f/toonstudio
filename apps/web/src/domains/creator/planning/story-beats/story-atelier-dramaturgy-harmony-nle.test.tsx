// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAssetSnapshotVaultForTest } from "./story-asset-snapshot-vault";
import { updateCharacterBibleOnAsset } from "./story-beat-character-sheet-model";
import {
  clearPlotrMemoryStoreForTest,
  createPlotrDocumentFromTemplate,
} from "./story-beat-device-store";
import { storyImageTrashRepository } from "./story-image-trash-storage";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  addGlobalMovieSubtitle,
  buildMovieTimelineFromDocument,
  updateMovieClip,
} from "./story-movie-timeline";
import {
  buildMovieTimelineCmx3600Edl,
  buildMovieTimelineFcpxml,
  framesToSmpteTimecode24,
} from "./story-nle-fcpxml-edl-exporter";
import {
  auditCastColorSeparation,
  extractCharacterPaletteFromPngDataUrl,
  harmonizeCastColorSeparation,
  parseOklchTokenComponents,
} from "./story-oklch-palette-harmony";
import * as zipSubmissionMod from "./story-platform-submission-zip";
import {
  buildEpisodeSubmissionMasterZip,
  computeIEEE8023Crc32,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  analyzeRawScriptDramaturgy,
  transformProseToVisualCutScript,
} from "./story-script-dramaturgy-analyzer";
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

function buildSyntheticThreeColorCharacterPng(): string {
  const w = 48;
  const h = 48;
  const rgba = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const p = (y * w + x) * 4;
      if (x < 4 || x >= w - 4 || y < 3 || y >= h - 3) {
        rgba[p] = 250;
        rgba[p + 1] = 250;
        rgba[p + 2] = 248;
      } else if (x === 4 || x === w - 5 || y === 3 || y === h - 4) {
        rgba[p] = 14;
        rgba[p + 1] = 15;
        rgba[p + 2] = 20;
      } else if (y < 16) {
        rgba[p] = 32;
        rgba[p + 1] = 56;
        rgba[p + 2] = 142;
      } else if (y < 24 && x >= 14 && x < 34) {
        rgba[p] = 22;
        rgba[p + 1] = 196;
        rgba[p + 2] = 124;
      } else if (y < 26) {
        rgba[p] = 242;
        rgba[p + 1] = 216;
        rgba[p + 2] = 198;
      } else {
        rgba[p] = 186;
        rgba[p + 1] = 42;
        rgba[p + 2] = 64;
      }
      rgba[p + 3] = 255;
    }
  }
  return encodeRgbaPixelsToPngDataUrl(w, h, rgba);
}

describe("스토리 아틀리에 드라마투르기 시각 대본 변환 · OKLab K-Means 팔레트 조화 · FCPXML/EDL · 플랫폼 마스터 PKZIP 출고", () => {
  it("1) 한국어 평문 소설의 드라마투르기(대사 비중·초반 훅·추상 감정어)를 진단하고 대사 원문 100% 보존 하에 [컷 N] 시각 연출 대본으로 변환한다", () => {
    const rawNovel = [
      "빗소리가 창유리를 두드리는 늦은 밤 복도에서 서연은 불안했다.",
      '서연: "오늘 자정 전에 반드시 금고 열쇠를 찾아야 해요!"',
      "문틈 너머로 낯선 그림자가 어른거리자 도윤은 깜짝 놀랐다. 곧이어 서늘한 침묵이 흘렀고 도윤은 화가 났다.",
      '도윤: "물러서지 마, 내가 먼저 확인할게."',
    ].join("\n");

    const report = analyzeRawScriptDramaturgy(rawNovel, "webtoon");
    expect(report.explicitCutMarkerCount).toBe(0);
    expect(report.dialogueLineCount).toBe(2);
    expect(report.actionLineCount).toBe(2);
    expect(report.abstractEmotionMatches.length).toBeGreaterThanOrEqual(2);
    expect(report.hookRetentionScore).toBeGreaterThanOrEqual(55);
    expect(report.recommendedCutRange[0]).toBeGreaterThanOrEqual(2);

    const transformed = transformProseToVisualCutScript(rawNovel);
    expect(transformed.cutCount).toBeGreaterThanOrEqual(2);
    expect(transformed.convertedEmotionCount).toBeGreaterThanOrEqual(3);
    expect(transformed.transformedScript).toContain("[컷 1]");
    expect(transformed.transformedScript).toContain("[컷 2]");
    expect(transformed.transformedScript).toContain('서연: "오늘 자정 전에 반드시 금고 열쇠를 찾아야 해요!"');
    expect(transformed.transformedScript).toContain('도윤: "물러서지 마, 내가 먼저 확인할게."');
    expect(transformed.transformedScript).not.toContain("불안했다");
    expect(transformed.transformedScript).not.toContain("화가 났다");
    expect(transformed.transformedScript).toContain("손끝을 잘게 매만졌다");
  });

  it("2) 참조 PNG 픽셀에서 OKLab K-Means++로 머리·눈·의상 3색을 정확히 복원하고, 인물·배경 색채 충돌(ΔE_OK < 0.12)을 황금각 보색 대비로 완전 해소한다", () => {
    const pngUrl = buildSyntheticThreeColorCharacterPng();
    const extracted = extractCharacterPaletteFromPngDataUrl(pngUrl, "서연");
    expect(extracted).not.toBeNull();

    const hair = parseOklchTokenComponents(extracted!.hairOklch);
    const eye = parseOklchTokenComponents(extracted!.eyeOklch);
    const outfit = parseOklchTokenComponents(extracted!.outfitOklch);
    expect(new Set([extracted!.hairOklch, extracted!.eyeOklch, extracted!.outfitOklch]).size).toBe(3);
    expect(hair.H).toBeGreaterThan(220);
    expect(hair.H).toBeLessThan(290);
    expect(eye.H).toBeGreaterThan(130);
    expect(eye.H).toBeLessThan(185);
    expect(outfit.H < 45 || outfit.H > 340).toBe(true);

    const baseDoc = createPlotrDocumentFromTemplate("proj-harmony-test", "rofan");
    const sameNavy = "oklch(0.38 0.10 255)";
    let collidingAssets = [...baseDoc.assets];
    for (const a of collidingAssets) {
      if (a.category === "character") {
        collidingAssets = [
          ...updateCharacterBibleOnAsset(collidingAssets, a.id, {
            palette: {
              hairOklch: "oklch(0.28 0.04 255)",
              eyeOklch: "oklch(0.66 0.16 160)",
              outfitOklch: sameNavy,
              presetLabelKo: "충돌 테스트 팔레트",
            },
          }),
        ];
      } else if (a.category === "location") {
        collidingAssets = collidingAssets.map((item) =>
          item.id === a.id ? { ...item, swatchOklch: sameNavy } : item,
        );
      }
    }

    const collidingDoc = { ...baseDoc, assets: collidingAssets };
    const before = auditCastColorSeparation(collidingDoc.assets);
    expect(before.collisionCount).toBeGreaterThanOrEqual(2);
    expect(before.minDeltaE).toBeLessThan(0.01);

    const solved = harmonizeCastColorSeparation(collidingDoc);
    expect(solved.adjustedAssetCount).toBeGreaterThanOrEqual(2);
    expect(solved.afterReport.collisionCount).toBe(0);
    expect(solved.afterReport.minDeltaE).toBeGreaterThanOrEqual(0.12);
  });

  it("3) FCPXML v1.10 · CMX 3600 EDL 및 IEEE 802.3 CRC-32 표준 PKZIP 플랫폼 출고 마스터 번들이 바이트 단위로 무결하게 검증된다", () => {
    // IEEE 802.3 표준 테스트 벡터 "123456789" -> 0xcbf43926
    expect(computeIEEE8023Crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
    expect(framesToSmpteTimecode24(0)).toBe("00:00:00:00");
    expect(framesToSmpteTimecode24(24 * 3600 + 24 * 5 + 13)).toBe("01:00:05:13");

    const doc = createPlotrDocumentFromTemplate("proj-nle-export", "thriller");
    let tl = buildMovieTimelineFromDocument(doc, 4);
    tl = { ...tl, aspectRatio: "9:16" };
    tl = updateMovieClip(tl, tl.clips[1]!.id, { fadeIn: true, cameraMotion: "zoom-in", sfxPresetId: "rain" });
    tl = addGlobalMovieSubtitle(tl, { startSec: 1.5, endSec: 5, textKo: "자정의 시계탑 & 마지막 단서 <1화>" });

    const fcpxml = buildMovieTimelineFcpxml("시계탑 & 단서 <파일럿>", tl);
    expect(fcpxml).toContain('<fcpxml version="1.10">');
    expect(fcpxml).toContain('frameDuration="1/24s" width="1080" height="1920"');
    expect(fcpxml).toContain('offset="96/24s"');
    expect(fcpxml).toContain("시계탑 &amp; 단서 &lt;파일럿&gt;");

    const edl = buildMovieTimelineCmx3600Edl("CLOCKTOWER_PILOT", tl);
    expect(edl).toContain("FCM: NON-DROP FRAME");
    expect(edl).toContain("002  AX       V     D    008 00:00:00:00 00:00:04:00 01:00:04:00 01:00:08:00");

    // 카카오페이지 720×1280 출고 마스터 PKZIP 빌드 및 Central Directory + CRC-32 역검증
    const zipBuilt = buildEpisodeSubmissionMasterZip(doc, {
      platformId: "kakao-720",
      previewScaleFactor: 0.25,
    });
    expect(zipBuilt.zipBytes[0]).toBe(0x50); // 'P'
    expect(zipBuilt.zipBytes[1]).toBe(0x4b); // 'K'
    const parsedEntries = inspectPkzipCentralDirectory(zipBuilt.zipBytes);
    const paths = parsedEntries.map((e) => e.path);
    expect(paths).toContain("00-pitch-reader.html");
    expect(paths).toContain("01-full-vertical-strip.png");
    expect(paths).toContain("slices/slice-01.png");
    expect(paths).toContain("nle/episode-24fps.fcpxml");
    expect(paths).toContain("nle/episode-cmx3600.edl");
    expect(paths).toContain("manifest/submission-preflight-bom.json");
    expect(parsedEntries.every((e) => e.utf8Flag && e.uncompressedBytes > 0)).toBe(true);
  });

  it("4) 워크벤치 실마운트 E2E에서 소설→[컷 N] 시각 변환·참조 PNG 3색 추출·보색 분리·FCPXML/EDL·마스터 ZIP 출고가 동작하고 450줄 가드레일을 통과한다", async () => {
    vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockResolvedValue({
      entries: [],
      expiredCount: 0,
      cleanupPending: false,
    });
    const downloadSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockImplementation(() => true);
    const zipDownloadSpy = vi
      .spyOn(zipSubmissionMod, "triggerStoryZipDownload")
      .mockImplementation(() => true);

    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-round6-e2e" />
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

    // 1) 미분할 평문 소설 -> 1클릭 [컷 N] 시각 대본 변환
    const textarea = screen.getByTestId("plotr-script-textarea") as HTMLTextAreaElement;
    fireEvent.change(textarea, {
      target: {
        value:
          '유리 온실 안개 속에서 아리아는 불안했다.\n아리아: "이 계약서, 오늘 밤 제가 다시 쓰겠어요."\n검은 망토의 공작은 깜짝 놀랐다.',
      },
    });
    expect(screen.getByTestId("story-script-dramaturgy-card")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-transform-visual-script-btn"));
    await waitFor(() => expect(textarea.value).toContain("[컷 1]"));

    // 2) 캐릭터 턴어라운드 시트 잠금 -> 참조 PNG 3색 추출 & 인물·배경 보색 분리
    const turnaroundBtn = screen.getAllByTestId(/^plotr-char-turnaround-btn-/)[0]!;
    const assetId = turnaroundBtn.getAttribute("data-testid")!.replace("plotr-char-turnaround-btn-", "");
    fireEvent.click(turnaroundBtn);
    const extractBtn = await screen.findByTestId(`plotr-char-extract-png-palette-${assetId}`);
    await waitFor(() => expect((extractBtn as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(extractBtn);
    expect((await screen.findByTestId("plotr-consistency-sheet-notice")).textContent).toContain(
      "OKLab 대표 3색",
    );
    fireEvent.click(screen.getByTestId("plotr-harmonize-cast-colors-btn"));
    expect(screen.getByTestId("plotr-consistency-sheet-notice").textContent).toContain("ΔE_OK");

    // 3) 04 출력·무비 단계에서 FCPXML · CMX3600 EDL · 카카오페이지 마스터 ZIP 출고 검증
    fireEvent.click(screen.getByTestId("story-stage-filter-output"));
    fireEvent.click(screen.getByTestId("story-movie-export-fcpxml-btn"));
    fireEvent.click(screen.getByTestId("story-movie-export-edl-btn"));
    fireEvent.change(screen.getByTestId("story-submission-platform-select"), {
      target: { value: "kakao-720" },
    });
    fireEvent.click(screen.getByTestId("story-export-submission-master-zip-btn"));

    expect(downloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\.fcpxml$/u),
      expect.stringContaining('<fcpxml version="1.10">'),
      "application/xml;charset=utf-8",
    );
    expect(downloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\.edl$/u),
      expect.stringContaining("FCM: NON-DROP FRAME"),
      "text/plain;charset=utf-8",
    );
    expect(zipDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/kakao-720-storyboard\.zip$/u),
      expect.any(Uint8Array),
    );

    // 4) 신규·수정 10개 프로덕션 모듈 전수 <= 450줄 및 금지 패턴 제로 감사
    const round6Files = [
      "story-script-dramaturgy-analyzer.ts",
      "StoryScriptDramaturgyCard.tsx",
      "story-oklch-palette-harmony.ts",
      "story-nle-fcpxml-edl-exporter.ts",
      "story-platform-submission-zip.ts",
      "StoryScriptInputSection.tsx",
      "StoryCharacterBibleCardItem.tsx",
      "StoryBeatCharacterConsistencySheet.tsx",
      "StoryMovieTimelinePanel.tsx",
      "StoryWebtoonMobilePreflightCard.tsx",
    ];
    for (const file of round6Files) {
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
