// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPlotrDocumentFromTemplate } from "./story-beat-device-store";
import type { PlotrCutCard, PlotrDocumentState } from "./story-beat-types";
import * as cbzMod from "./story-cbz-and-opds-catalog-exporter";
import {
  buildAcbf11GuidedPanelXml,
  buildEpisodeComicBookCbzBytes,
  buildReadiumOpds2WebPubManifestJson,
} from "./story-cbz-and-opds-catalog-exporter";
import {
  bakeCutAnimeRimLightBloomOnDevice,
  renderAnimeRimLightAndHalationRgba,
} from "./story-cel-rimlight-bloom-filter";
import {
  auditCinematographyAxisAndJumpCuts,
  exportOverheadFloorplanCameraPlotSvg,
  harmonizeCinematographyGrammarAcrossCuts,
} from "./story-cinematography-axis-jumpcut-director";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  exportStudioRcpspAndEvmDashboardSvg,
  solveStudioRcpspAndEarnedValue,
} from "./story-rcpsp-budget-evm-optimizer";
import { StoryCompliancePreflightBadge } from "./StoryCompliancePreflightBadge";
import { StoryContinuityAuditCard } from "./StoryContinuityAuditCard";
import { StoryCutRevisionDiffBar } from "./StoryCutRevisionDiffBar";
import { StoryProductionScheduleCard } from "./StoryProductionScheduleCard";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("스토리 아틀리에 180도 시선축·30도 점프컷 연출 디렉터 · RCPSP 유한 인력/EVM 손익 · 셀 역광 프레넬 림라이트 · CBZ/ACBF/OPDS2 코믹북 출고", () => {
  it("1) 고전 카메라 연출 감사기가 180도 시선축 월경·30도 미만 점프컷·3연속 단조 샷을 검출하고 원클릭 보정으로 100점 정합과 부감 동선도(.svg)를 생성한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-cinema", "rofan");
    const heroId = base.assets[0]?.id ?? "hero-a";
    const baseActors = [
      { id: "actor-a" as const, labelKo: "이벨린", x: 120, z: 80 },
      { id: "actor-b" as const, labelKo: "카시안", x: 240, z: 80 },
    ] as const;

    const c1: PlotrCutCard = {
      ...base.cuts[0]!,
      id: "cin-1",
      sceneTitle: "1컷",
      locationName: "시계탑 홀",
      referencedAssetIds: [heroId],
      framingPreset: "bust",
      cameraSide: "left",
      blocking3d: {
        actors: baseActors,
        cameraAzimuthDeg: -30,
        cameraElevationDeg: 6,
        focalLengthMm: 50,
      },
    };
    const c2: PlotrCutCard = {
      ...base.cuts[1]!,
      id: "cin-2",
      sceneTitle: "2컷",
      locationName: "시계탑 홀",
      referencedAssetIds: [heroId],
      framingPreset: "bust",
      cameraSide: "left",
      // 1컷과 같은 장소·같은 인물·같은 초점거리인데 방위각 차이가 12°(< 30°)뿐인 점프컷!
      blocking3d: {
        actors: baseActors,
        cameraAzimuthDeg: -18,
        cameraElevationDeg: 6,
        focalLengthMm: 50,
      },
    };
    const c3: PlotrCutCard = {
      ...base.cuts[2]!,
      id: "cin-3",
      sceneTitle: "3컷",
      locationName: "시계탑 홀",
      referencedAssetIds: [heroId],
      framingPreset: "bust", // 3컷 연속 bust 단조 스케일 + 시선축 반대편(z < 80, azimuth 150°) 180도 월경!
      cameraSide: "right",
      blocking3d: {
        actors: baseActors,
        cameraAzimuthDeg: 150,
        cameraElevationDeg: 6,
        focalLengthMm: 50,
      },
    };

    const flawedDoc: PlotrDocumentState = { ...base, cuts: Object.freeze([c1, c2, c3]) };
    const before = auditCinematographyAxisAndJumpCuts(flawedDoc);

    expect(before.grammarClean).toBe(false);
    expect(before.jumpCutCount).toBe(1);
    expect(before.axisCrossingCount).toBe(1);
    expect(before.monotonousRunCount).toBe(1);

    const harmonized = harmonizeCinematographyGrammarAcrossCuts(flawedDoc);
    expect(harmonized.adjustedCutCount).toBeGreaterThanOrEqual(2);
    expect(harmonized.afterReport.grammarClean).toBe(true);
    expect(harmonized.afterReport.grammarScore).toBe(100);
    // 대사 원문은 100% 보존되어야 한다
    expect(harmonized.nextDocument.cuts[0]!.dialogues).toEqual(c1.dialogues);
    expect(harmonized.nextDocument.cuts[2]!.dialogues).toEqual(c3.dialogues);

    const floorplanSvg = exportOverheadFloorplanCameraPlotSvg(
      harmonized.nextDocument.title,
      harmonized.nextDocument,
    );
    expect(floorplanSvg).toContain('data-generator="toonstudio-camera-floorplan-svg"');
    expect(floorplanSvg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("2) 유한 인력 제약 RCPSP(LFT-SSGS) 스케줄러가 동시 투입 인원을 팀 정원 상한 이하로 평준화하고 EVM 제작원가·손익분기 독자 수를 산출한다", () => {
    const base = createPlotrDocumentFromTemplate("proj-rcpsp", "regression-hunter");
    // 9컷 다중 배치 구성을 만들어 무제한 병렬 CPM에서 3명 이상 동시 피크가 발생하도록 설정
    const nineCuts = Array.from({ length: 9 }, (_, i) => ({
      ...base.cuts[i % base.cuts.length]!,
      id: `rc-cut-${i + 1}`,
      orderIndex: i,
      sceneTitle: `${i + 1}컷`,
    }));
    const multiDoc: PlotrDocumentState = { ...base, cuts: Object.freeze(nineCuts) };

    const solo = solveStudioRcpspAndEarnedValue(multiDoc, { studioConcurrencyCap: 1 });
    const duo = solveStudioRcpspAndEarnedValue(multiDoc, { studioConcurrencyCap: 2 });
    const fullTeam = solveStudioRcpspAndEarnedValue(multiDoc, { studioConcurrencyCap: 5 });

    expect(solo.leveledPeakWorkers).toBeLessThanOrEqual(1);
    expect(duo.leveledPeakWorkers).toBeLessThanOrEqual(2);
    expect(fullTeam.leveledPeakWorkers).toBeLessThanOrEqual(5);

    // 가용 인원이 줄어들수록 마감 소요일정(makespan)은 단조 비감소해야 한다
    expect(solo.leveledMakespanHours).toBeGreaterThanOrEqual(duo.leveledMakespanHours);
    expect(duo.leveledMakespanHours).toBeGreaterThanOrEqual(fullTeam.leveledMakespanHours);

    expect(duo.evm.budgetAtCompletionKrw).toBeGreaterThan(100_000);
    expect(duo.evm.costPerCutKrw).toBeGreaterThan(10_000);
    expect(duo.evm.breakEvenPaidReaders).toBe(
      Math.ceil(duo.evm.budgetAtCompletionKrw / duo.evm.netRevenuePerPaidReaderKrw),
    );

    const dashSvg = exportStudioRcpspAndEvmDashboardSvg(multiDoc.title, duo);
    expect(dashSvg).toContain('data-generator="toonstudio-rcpsp-evm-svg"');
    expect(dashSvg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("3) 셀 역광 프레넬 림라이트 & 아나모픽 할레이션 커널이 먹선 암부를 보호하면서 광원 방향 실루엣 경계 휘도를 선택적으로 증폭한다", () => {
    const w = 48;
    const h = 48;
    const pixels = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const p = (y * w + x) * 4;
        // 좌측은 밝은 노을 하늘(238), 우측(x >= 20)은 중간 어두운 피사체 실루엣(72), x === 36은 순수 먹선(6)
        const v = x === 36 ? 6 : x >= 20 ? 72 : 238;
        pixels[p] = v;
        pixels[p + 1] = v;
        pixels[p + 2] = v;
        pixels[p + 3] = 255;
      }
    }

    const lit = renderAnimeRimLightAndHalationRgba(
      { width: w, height: h, pixels },
      { lightingMood: "sunset", cameraSide: "left", rimIntensity: 1.2, bloomStrength: 0.7 },
    );

    // 좌측 광원을 마주 보는 실루엣 경계(x=20, y=24)의 R 채널이 평탄한 피사체 내부(x=30, y=24)보다 뚜렷이 밝아져야 한다
    const rimEdgeR = lit.pixels[(24 * w + 20) * 4]!;
    const interiorR = lit.pixels[(24 * w + 30) * 4]!;
    const coreInkR = lit.pixels[(24 * w + 36) * 4]!;

    expect(rimEdgeR).toBeGreaterThan(interiorR + 35);
    // 순수 먹선(6)은 들뜨지 않고 짙은 먹색을 유지해야 한다
    expect(coreInkR).toBeLessThan(45);

    const doc = createPlotrDocumentFromTemplate("proj-rim", "rofan");
    const baked = bakeCutAnimeRimLightBloomOnDevice(doc, doc.cuts[0]!.id, {
      width: w,
      height: h,
      pixels,
    });
    expect(baked.cuts[0]!.generatedImage?.model).toBe("local-cel-rimlight-bloom");
  });

  it("4) 디지털 코믹북(.cbz) 컴파일러가 ACBF 1.1 폴리곤 가이드 뷰·OPDS 2.0 매니페스트·ComicInfo.xml을 CRC-32 무결성으로 패키징한다", () => {
    const doc = createPlotrDocumentFromTemplate("proj-cbz", "campus-romance");
    const slices = [{ sliceIndex: 1, widthPx: 690, heightPx: 1280 }];

    const acbf = buildAcbf11GuidedPanelXml(doc, slices);
    expect(acbf).toContain('xmlns="http://www.acbf.info/xml/acbf/1.1"');
    expect(acbf).toContain("<frame points=");
    expect(acbf).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);

    const opdsRaw = buildReadiumOpds2WebPubManifestJson({ ...doc, format: "webtoon" }, slices);
    const opds = JSON.parse(opdsRaw) as {
      metadata: { "@type": string; readingProgression: string };
      readingOrder: { href: string }[];
    };
    expect(opds.metadata["@type"]).toBe("http://schema.org/ComicIssue");
    expect(opds.metadata.readingProgression).toBe("ttb");
    expect(
      (JSON.parse(buildReadiumOpds2WebPubManifestJson({ ...doc, format: "cuttoon" }, slices)) as {
        metadata: { readingProgression: string };
      }).metadata.readingProgression,
    ).toBe("ltr");
    expect(opds.readingOrder[0]?.href).toBe("pages/page-001.png");

    const cbz = buildEpisodeComicBookCbzBytes(doc, { previewScaleFactor: 0.25 });
    const cbzPaths = cbz.entries.map((e) => e.path);
    expect(cbzPaths).toContain("ComicInfo.xml");
    expect(cbzPaths).toContain("episode.acbf");
    expect(cbzPaths).toContain("publication.opds2.json");
    expect(cbzPaths).toContain("pages/page-001.png");

    const masterZip = buildEpisodeSubmissionMasterZip(doc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("director/camera-floorplan-180axis.svg");
    expect(zipPaths).toContain("schedule/studio-rcpsp-evm-dashboard.svg");
  });

  it("5) 실마운트 UI E2E에서 카메라 동선 보정/설계도·RCPSP 손익표·역광 림라이트·CBZ 코믹북 출고가 동작하고 전 모듈 줄 수·위생 가드레일을 통과한다", () => {
    const textDownloadSpy = vi
      .spyOn(layeredExportMod, "triggerStoryTextDownload")
      .mockReturnValue(true);
    const cbzDownloadSpy = vi.spyOn(cbzMod, "triggerStoryCbzDownload").mockReturnValue(true);

    const base = createPlotrDocumentFromTemplate("proj-r23-ui", "rofan");
    const heroId = base.assets[0]?.id ?? "h1";
    // 3연속 동일 bust 프레이밍으로 카메라 문법 보정 버튼 활성화 유도
    const monoCuts = base.cuts.slice(0, 3).map((c, idx) => ({
      ...c,
      locationName: "연회장",
      referencedAssetIds: [heroId],
      framingPreset: "bust" as const,
      orderIndex: idx,
    }));
    let liveDoc: PlotrDocumentState = { ...base, cuts: Object.freeze(monoCuts) };

    // 1) StoryContinuityAuditCard: 카메라 연출 보정 & 부감 카메라 동선도(.svg)
    render(
      <StoryContinuityAuditCard
        document={liveDoc}
        onUpdateDocument={(updater) => {
          liveDoc = updater(liveDoc);
        }}
      />,
    );
    expect(screen.getByTestId("story-cinema-grammar-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-harmonize-cinema-grammar-btn"));
    expect(auditCinematographyAxisAndJumpCuts(liveDoc).grammarClean).toBe(true);
    fireEvent.click(screen.getByTestId("story-export-camera-floorplan-svg-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-camera-floorplan\.svg$/u),
      expect.stringContaining("toonstudio-camera-floorplan-svg"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 2) StoryProductionScheduleCard: RCPSP·EVM 배지 & 손익 대시보드(.svg)
    render(<StoryProductionScheduleCard document={liveDoc} onUpdateDocument={() => undefined} />);
    expect(screen.getByTestId("story-rcpsp-evm-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-export-rcpsp-evm-svg-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-rcpsp-evm\.svg$/u),
      expect.stringContaining("toonstudio-rcpsp-evm-svg"),
      "image/svg+xml;charset=utf-8",
    );
    cleanup();

    // 3) StoryCutRevisionDiffBar: 역광 림라이트·글로우 베이킹
    let rimNotice = "";
    render(
      <StoryCutRevisionDiffBar
        document={liveDoc}
        cut={liveDoc.cuts[0]!}
        onRunRasterEdit={(updater, notice) => {
          const next = updater(liveDoc);
          expect(next.cuts[0]!.generatedImage?.model).toBe("local-cel-rimlight-bloom");
          rimNotice = notice;
        }}
      />,
    );
    fireEvent.click(screen.getByTestId(`story-cut-bake-rimlight-btn-${liveDoc.cuts[0]!.id}`));
    expect(rimNotice).toContain("림라이트");
    cleanup();

    // 4) StoryCompliancePreflightBadge: 디지털 코믹북(.cbz) 출고
    render(
      <StoryCompliancePreflightBadge document={liveDoc} onUpdateDocument={() => undefined} />,
    );
    fireEvent.click(screen.getByTestId("story-export-acbf-opds-cbz-btn"));
    expect(cbzDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-digital-comic\.cbz$/u),
      expect.any(Uint8Array),
    );

    const auditedFiles450 = [
      "story-cinematography-axis-jumpcut-director.ts",
      "story-rcpsp-budget-evm-optimizer.ts",
      "story-cel-rimlight-bloom-filter.ts",
      "story-cbz-and-opds-catalog-exporter.ts",
      "StoryContinuityAuditCard.tsx",
      "StoryProductionScheduleCard.tsx",
      "StoryCutRevisionDiffBar.tsx",
      "StoryCompliancePreflightBadge.tsx",
      "story-platform-submission-zip.ts",
    ];
    for (const file of auditedFiles450) {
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

    const selfTestSrc = readFileSync(
      resolve(__dirname, "story-atelier-cinema-rcpsp-rimlight-cbz.test.tsx"),
      "utf8",
    );
    expect(selfTestSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
