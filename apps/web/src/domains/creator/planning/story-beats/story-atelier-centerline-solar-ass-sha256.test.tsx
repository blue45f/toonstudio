// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { analyzeNarrativeCausality, type DualSubwayTimelineDocument } from "../studio-dual-subway-timeline";
import { detectSketchCuts } from "../studio-sketch-storyboard";
import { clearAssetSnapshotVaultForTest } from "./story-asset-snapshot-vault";
import {
  clearPlotrMemoryStoreForTest,
  createPlotrDocumentFromTemplate,
} from "./story-beat-device-store";
import {
  cleanContiSketchPencilSmudges,
  exportContiCenterlineInkSvg,
  thinInkMaskZhangSuen,
} from "./story-conti-centerline-ink-cleaner";
import { storyImageTrashRepository } from "./story-image-trash-storage";
import * as layeredExportMod from "./story-motion-and-layered-export";
import { addGlobalMovieSubtitle, buildMovieTimelineFromDocument } from "./story-movie-timeline";
import {
  buildEpisodeSubmissionMasterZip,
  computeIEEE8023Crc32,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  computeFips180Sha256Hex,
  verifySubmissionSha256Provenance,
  type SubmissionSha256ProvenanceManifest,
} from "./story-submission-sha256-provenance";
import {
  buildMovieSubStationAlphaAss,
  inspectSubStationAlphaScript,
} from "./story-substation-alpha-karaoke";
import {
  exportSubwayTimelineToIcs,
  inspectIcsCalendarEvents,
  solveSubwayTimelineCausality,
} from "./story-subway-causality-solver";
import {
  solveDollyZoomBlockingState,
  solvePhysicalSolarEphemeris,
} from "./story-three-d-solar-and-dollyzoom";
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

function extractZipEntryPayload(zipBytes: Uint8Array, localHeaderOffset: number, uncompressedBytes: number): Uint8Array {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const localNameLen = view.getUint16(localHeaderOffset + 26, true);
  const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
  const start = localHeaderOffset + 30 + localNameLen + localExtraLen;
  return zipBytes.subarray(start, start + uncompressedBytes);
}

describe("스토리 아틀리에 Zhang-Suen 중심선 벡터 · 위상 인과 자동 교정/iCalendar · 천문 태양/히치콕 돌리 줌 · ASS 노래방 자막 · FIPS 180-4 SHA-256 출처 증명", () => {
  it("1) 적분 영상 연필 보조선 정화와 Zhang-Suen 2-서브이터레이션 세선화가 굵은 먹선을 1px 골격으로 축약하고 구심 Catmull-Rom 3차 베지어 SVG를 추출한다", () => {
    const w = 72;
    const h = 72;
    const data = new Uint8Array(w * h).fill(248);

    // 배경 곳곳에 옅은 연필 보조선 얼룩(휘도 232) 주입
    for (let y = 6; y < 66; y += 3) {
      for (let x = 6; x < 66; x += 2) {
        data[y * w + x] = 232;
      }
    }
    // 5px 두께의 진한 사인파 곡선 먹선 스트로크(휘도 24) 주입 -> RDP 단순화 후 구심 Catmull-Rom 3차 베지어(C) 생성 검증
    let rawThickInk = 0;
    for (let x = 12; x <= 58; x += 1) {
      const cy = Math.round(36 + 14 * Math.sin((x - 12) / 9));
      for (let dy = -2; dy <= 2; dy += 1) {
        for (let dx = -2; dx <= 2; dx += 1) {
          const idx = (cy + dy) * w + (x + dx);
          if (data[idx] !== 24) {
            data[idx] = 24;
            rawThickInk += 1;
          }
        }
      }
    }

    const cleaned = cleanContiSketchPencilSmudges({ width: w, height: h, data });
    expect(cleaned.removedSmudgePixels).toBeGreaterThan(200);
    expect(cleaned.preservedInkPixels).toBeGreaterThan(120);

    const binary = new Uint8Array(w * h);
    for (let i = 0; i < binary.length; i += 1) {
      binary[i] = (cleaned.grid.data[i] ?? 255) < 120 ? 1 : 0;
    }
    const thinned = thinInkMaskZhangSuen(binary, w, h);
    let thinCount = 0;
    for (let i = 0; i < thinned.length; i += 1) thinCount += thinned[i] ?? 0;
    expect(thinCount).toBeGreaterThan(35);
    expect(thinCount).toBeLessThan(rawThickInk * 0.35);

    const cuts = detectSketchCuts(cleaned.grid).cuts;
    const vec = exportContiCenterlineInkSvg({ width: w, height: h, data }, cuts);
    expect(vec.strokeCount).toBeGreaterThanOrEqual(1);
    expect(vec.svgMarkup).toContain('data-generator="toonstudio-zhang-suen-centerline"');
    expect(vec.svgMarkup).toContain(" C ");
  });

  it("2) 이중 타임라인 Kahn 위상 인과 교정기가 연대기 모순과 미복선 스포일러를 모두 0건으로 수복하고 RFC 5545 75옥텟 폴딩 iCalendar(.ics)를 생성한다", () => {
    const brokenTimeline: DualSubwayTimelineDocument = {
      id: "tl-paradox",
      title: "북부 대공가 회귀 연대기 — 매우 긴 한국어 캘린더 제목 폴딩 검증용 노선도",
      tracks: [
        { id: "trk-a", label: "주인공 아리아", kind: "character", toneToken: "oklch(0.62 0.18 340)", canvasColorPreset: "1" },
      ],
      mapPins: [
        {
          id: "pin-citadel",
          mapId: "world",
          label: "황도 지하 봉인 성소",
          u: 0.4,
          v: 0.5,
          category: "landmark",
          activeFromOrder: 0,
          activeUntilOrder: null,
          linkedEventIds: ["ev-effect"],
        },
      ],
      events: [
        {
          id: "ev-effect",
          title: "봉인 검 각성과 복수 결행 (결과가 원인보다 앞선 역전 사건)",
          chronologicalOrder: 10,
          eraLabel: "회귀 직후",
          calendarDateLabel: "1화 구간",
          narrativeEpisodeOrder: 1,
          narrativeSceneIndex: 1,
          participantTrackIds: ["trk-a"],
          locationPinId: "pin-citadel",
          requiresFactIds: ["fact-seal-origin", "fact-orphan-ring"],
        },
        {
          id: "ev-cause",
          title: "고대 황실 봉인석 발견 (원인 공개)",
          chronologicalOrder: 30,
          eraLabel: "과거 기원",
          calendarDateLabel: "3화 구간",
          narrativeEpisodeOrder: 3,
          narrativeSceneIndex: 1,
          participantTrackIds: ["trk-a"],
          revealsFactIds: ["fact-seal-origin"],
        },
      ],
    };

    const before = analyzeNarrativeCausality(brokenTimeline);
    expect(before.paradoxCount).toBeGreaterThan(0);
    expect(before.spoilerCount).toBeGreaterThan(0);

    const solved = solveSubwayTimelineCausality(brokenTimeline);
    expect(solved.afterReport.paradoxCount).toBe(0);
    expect(solved.afterReport.spoilerCount).toBe(0);

    const ics = exportSubwayTimelineToIcs(solved.nextDocument);
    const encoder = new TextEncoder();
    for (const physicalLine of ics.split("\r\n")) {
      expect(encoder.encode(physicalLine).length).toBeLessThanOrEqual(75);
    }
    const parsedEvents = inspectIcsCalendarEvents(ics);
    expect(parsedEvents.length).toBe(2);
    expect(parsedEvents.some((e) => e.location === "황도 지하 봉인 성소")).toBe(true);
  });

  it("3) NOAA 천문 태양 위치·플랑크 색온도 모델과 히치콕 돌리 줌(Contrazoom) 광학 솔버가 피사체 프레이밍 배율을 유지한 채 화각을 전환한다", () => {
    const dawn = solvePhysicalSolarEphemeris({ latitudeDeg: 37.57, dayOfYear: 265, solarHour: 6.5 });
    const noon = solvePhysicalSolarEphemeris({ latitudeDeg: 37.57, dayOfYear: 265, solarHour: 12.2 });
    const night = solvePhysicalSolarEphemeris({ latitudeDeg: 37.57, dayOfYear: 265, solarHour: 22.5 });

    expect(noon.solarElevationDeg).toBeGreaterThan(45);
    expect(noon.solarElevationDeg).toBeGreaterThan(dawn.solarElevationDeg);
    expect(noon.colorTemperatureKelvin).toBeGreaterThan(dawn.colorTemperatureKelvin);
    expect(noon.groundShadowLengthRatio).toBeLessThan(dawn.groundShadowLengthRatio);
    expect(night.solarElevationDeg).toBeLessThan(0);
    expect(night.recommendedMood).toBe("neon-night");

    const baseBlocking = {
      actors: [
        { id: "actor-a" as const, labelKo: "주인공", x: 150, z: 86 },
        { id: "actor-b" as const, labelKo: "상대역", x: 228, z: 78 },
      ] as const,
      cameraAzimuthDeg: -24,
      cameraElevationDeg: 8,
      focalLengthMm: 50,
      roomPreset: "room-studio" as const,
      hiddenSurfaces: ["south" as const],
    };

    const wide = solveDollyZoomBlockingState(baseBlocking, 24, "actor-a");
    const tele = solveDollyZoomBlockingState(baseBlocking, 85, "actor-a");
    expect(wide.backgroundFovHorizontalDeg).toBeGreaterThan(70);
    expect(tele.backgroundFovHorizontalDeg).toBeLessThan(26);
    expect(wide.preservedSubjectFovRatio).toBeGreaterThan(0.85);
    expect(wide.preservedSubjectFovRatio).toBeLessThan(1.15);
    expect(tele.distanceScaleFactor).toBeGreaterThan(1.3);
  });

  it("4) NIST FIPS 180-4 SHA-256 벡터·SubStation Alpha(.ass) 센티초 오차 0 노래방 자막·마스터 ZIP 출처 증명 검증이 바이트 단위로 일치한다", () => {
    // NIST FIPS 180-4 공식 테스트 벡터 검증
    expect(computeFips180Sha256Hex("")).toBe(
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    expect(computeFips180Sha256Hex("abc")).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );

    const doc = createPlotrDocumentFromTemplate("proj-ass-sha", "rofan");
    const timeline = addGlobalMovieSubtitle(buildMovieTimelineFromDocument(doc, 4), {
      startSec: 0.5,
      endSec: 2.8,
      textKo: "황궁 연회장 잠입 개시!",
    });

    const assText = buildMovieSubStationAlphaAss(doc.title, timeline, doc);
    const inspected = inspectSubStationAlphaScript(assText);
    expect(inspected.scriptResX).toBe(1080);
    expect(inspected.scriptResY).toBe(1920);
    expect(inspected.styleNames.some((s) => s.startsWith("Dialogue_"))).toBe(true);
    expect(inspected.events.length).toBeGreaterThan(0);
    expect(inspected.zeroKaraokeDrift).toBe(true);

    const masterZip = buildEpisodeSubmissionMasterZip(doc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const dirEntries = inspectPkzipCentralDirectory(masterZip.zipBytes);
    const paths = dirEntries.map((e) => e.path);
    expect(paths).toContain("nle/episode-karaoke.ass");
    expect(paths).toContain("schedule/episode-release-calendar.ics");
    expect(paths).toContain("manifest/sha256-provenance-checksums.json");

    const extracted = dirEntries.map((e) => ({
      path: e.path,
      bytes: extractZipEntryPayload(masterZip.zipBytes, e.localHeaderOffset, e.uncompressedBytes),
      crc: e.crc32,
    }));
    for (const item of extracted) {
      expect(computeIEEE8023Crc32(item.bytes)).toBe(item.crc);
    }

    const provEntry = extracted.find((e) => e.path === "manifest/sha256-provenance-checksums.json")!;
    const manifest = JSON.parse(new TextDecoder().decode(provEntry.bytes)) as SubmissionSha256ProvenanceManifest;
    const payloadFiles = extracted.filter((e) => e.path !== "manifest/sha256-provenance-checksums.json");

    const verified = verifySubmissionSha256Provenance(manifest, payloadFiles);
    expect(verified.valid).toBe(true);
    expect(verified.mismatchedPaths).toEqual([]);

    // 1바이트 위변조 시 SHA-256 검증기가 즉시 변조 파일을 적발해야 한다
    const tampered = payloadFiles.map((f, idx) => {
      if (idx !== 0) return f;
      const copy = new Uint8Array(f.bytes);
      copy[0] = (copy[0] ?? 0) ^ 0xff;
      return { path: f.path, bytes: copy };
    });
    const tamperedCheck = verifySubmissionSha256Provenance(manifest, tampered);
    expect(tamperedCheck.valid).toBe(false);
    expect(tamperedCheck.mismatchedPaths).toContain(payloadFiles[0]!.path);
  });

  it("5) 워크벤치 실마운트 E2E에서 3D 태양/돌리 줌·타임라인 iCalendar·무비 ASS 자막·SHA-256 출처 증명이 동작하고 전 모듈 줄 수·위생 가드레일을 통과한다", async () => {
    vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockResolvedValue({
      entries: [],
      expiredCount: 0,
      cleanupPending: false,
    });
    const textDownloadSpy = vi.spyOn(layeredExportMod, "triggerStoryTextDownload").mockReturnValue(true);

    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-round16-e2e" />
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

    // 1) 전문가 도구 열기 -> 3D 블로킹 천문 태양 시각 & 히치콕 돌리 줌 프리셋 동작
    fireEvent.click(screen.getByTestId("plotr-toggle-expert-mode"));
    const dawnBtn = await screen.findByTestId("story-3d-solar-preset-dawn-golden");
    fireEvent.click(dawnBtn);
    expect(screen.getByTestId("story-3d-solar-ephemeris-badge").textContent).toContain("새벽 골든아워");

    fireEvent.click(screen.getByTestId("story-3d-dollyzoom-tele-85"));
    expect((screen.getByTestId("story-3d-focal-slider") as HTMLInputElement).value).toBe("85");

    // 2) 이중 지하철 타임라인 탭 -> 연재 캘린더(.ics) 출고
    fireEvent.click(screen.getByTestId("plotr-expert-tab-subway"));
    const icsBtn = await screen.findByTestId("subway-export-ics-btn");
    fireEvent.click(icsBtn);
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-release-schedule\.ics$/u),
      expect.stringContaining("BEGIN:VCALENDAR"),
      "text/calendar;charset=utf-8",
    );

    // 3) 컷 탭 복귀 + 04 출력 단계 -> ASS 노래방 자막(.ass) & SHA-256 출처 증명(.json) 출고
    fireEvent.click(screen.getByTestId("plotr-expert-tab-cuts"));
    await screen.findByTestId("plotr-cut-strip-list");
    fireEvent.click(screen.getByTestId("story-stage-filter-output"));

    fireEvent.click(await screen.findByTestId("story-movie-export-ass-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-karaoke\.ass$/u),
      expect.stringContaining("ScriptType: v4.00+"),
      "text/x-ssa;charset=utf-8",
    );

    fireEvent.click(await screen.findByTestId("story-export-sha256-provenance-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-sha256-provenance\.json$/u),
      expect.stringContaining("FIPS-180-4-SHA-256"),
    );

    const round16LeafFiles = [
      "story-conti-centerline-ink-cleaner.ts",
      "story-subway-causality-solver.ts",
      "story-three-d-solar-and-dollyzoom.ts",
      "story-substation-alpha-karaoke.ts",
      "story-submission-sha256-provenance.ts",
      "StoryHandDrawnContiDrawer.tsx",
      "StoryThreeDViewfinderSvg.tsx",
      "StoryThreeDBlockingStrip.tsx",
      "StoryMovieLiveStage.tsx",
      "StoryWebtoonMobilePreflightCard.tsx",
      "story-platform-submission-zip.ts",
    ];
    for (const file of round16LeafFiles) {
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

    const subwayViewSrc = readFileSync(resolve(__dirname, "StoryBeatDualSubwayTimelineView.tsx"), "utf8");
    expect(subwayViewSrc.split("\n").length).toBeLessThanOrEqual(800);
  });
});
