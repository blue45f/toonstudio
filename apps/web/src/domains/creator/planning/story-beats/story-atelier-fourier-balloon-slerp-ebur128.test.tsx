// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAssetSnapshotVaultForTest } from "./story-asset-snapshot-vault";
import {
  buildEpub33RegionNavXhtml,
  exportBalloonZFlowBlueprintSvg,
  solveCutBalloonSpringLayout,
  solveEpisodeBalloonAndGuidedEpub,
} from "./story-balloon-spring-and-guided-epub";
import {
  clearPlotrMemoryStoreForTest,
  createPlotrDocumentFromTemplate,
} from "./story-beat-device-store";
import type { StoryThreeDBlockingState } from "./story-beat-types";
import {
  analyzeWavEbuR128AndTruePeak,
  exportEbuR128LoudnessQcSvg,
} from "./story-ebu-r128-truepeak-analyzer";
import {
  analyzeEpisodeFourierDramaturgy,
  exportFourierDramaturgySpectrumSvg,
  rebalanceEpisodeFourierPacing,
} from "./story-fourier-dramaturgy-harmonizer";
import { storyImageTrashRepository } from "./story-image-trash-storage";
import * as layeredExportMod from "./story-motion-and-layered-export";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
import {
  buildBlenderFourPythonStageScript,
  eulerAzimuthElevationToQuat,
  slerpUnitQuaternion,
  solveEpisodeCameraRigTrajectory,
} from "./story-three-d-camera-rig-blender";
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

function buildSyntheticStereoPcmWav(
  sampleRate: number,
  frames: number,
  sampleFn: (frameIdx: number) => readonly [number, number],
): Uint8Array {
  const dataBytes = frames * 4;
  const buf = new Uint8Array(44 + dataBytes);
  const view = new DataView(buf.buffer);
  const writeAscii = (off: number, s: string) => {
    for (let i = 0; i < s.length; i += 1) buf[off + i] = s.charCodeAt(i);
  };
  writeAscii(0, "RIFF");
  view.setUint32(4, 36 + dataBytes, true);
  writeAscii(8, "WAVE");
  writeAscii(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 2, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 4, true);
  view.setUint16(32, 4, true);
  view.setUint16(34, 16, true);
  writeAscii(36, "data");
  view.setUint32(40, dataBytes, true);

  for (let f = 0; f < frames; f += 1) {
    const [l, r] = sampleFn(f);
    const cl = Math.max(-32_767, Math.min(32_767, Math.round(l * 32_767)));
    const cr = Math.max(-32_767, Math.min(32_767, Math.round(r * 32_767)));
    view.setInt16(44 + f * 4, cl, true);
    view.setInt16(44 + f * 4 + 2, cr, true);
  }
  return buf;
}

describe("스토리 아틀리에 푸리에(DFT) 서사 스펙트럼 · 말풍선 스프링 Z-Flow & EPUB 3.3 Guided View · SE(3) 사원수 SLERP 블렌더 리그 · EBU R128 & 4x 트루피크(dBTP)", () => {
  it("1) 이산 푸리에 변환(DFT) 서사 스펙트럼이 단조 평탄·고주파 널뛰기를 정확히 분별하고 황금 아키타입 위상 정합도를 끌어올린다", () => {
    const base = createPlotrDocumentFromTemplate("proj-fourier", "rofan");
    // 8컷 평탄 텐션(모두 50점) 문서 생성 -> flatline-monotony 진단 확인
    const eightCuts = [...base.cuts, ...base.cuts].slice(0, 8).map((c, idx) => ({
      ...c,
      id: `cut-flat-${idx + 1}`,
      tensionScore: 50,
    }));
    const flatDoc = { ...base, cuts: eightCuts };
    const flatAudit = analyzeEpisodeFourierDramaturgy(flatDoc, "webtoon-3wave");
    expect(flatAudit.diagnosis).toBe("flatline-monotony");
    expect(flatAudit.stdTension).toBe(0);

    // 8컷 나이퀴스트 고주파 널뛰기(15, 95, 15, 95...) -> chaotic-whiplash & 지배 주파수 k=4 확인
    const whiplashDoc = {
      ...base,
      cuts: eightCuts.map((c, idx) => ({ ...c, tensionScore: idx % 2 === 0 ? 15 : 95 })),
    };
    const whipAudit = analyzeEpisodeFourierDramaturgy(whiplashDoc, "webtoon-3wave");
    expect(whipAudit.dominantFrequencyK).toBe(4);
    expect(whipAudit.diagnosis).toBe("chaotic-whiplash");

    // 1클릭 황금 파형 동기화 시 아키타입 코사인 위상 유사도가 상승하고 balanced-rhythm으로 수복된다
    const rebalanced = rebalanceEpisodeFourierPacing(flatDoc, "webtoon-3wave");
    expect(rebalanced.afterReport.diagnosis).toBe("balanced-rhythm");
    expect(rebalanced.afterReport.archetypeSimilarityPct["webtoon-3wave"]).toBeGreaterThan(
      rebalanced.beforeReport.archetypeSimilarityPct["webtoon-3wave"],
    );
    expect(rebalanced.afterReport.archetypeSimilarityPct["webtoon-3wave"]).toBeGreaterThan(85);

    const svg = exportFourierDramaturgySpectrumSvg(flatDoc.title, rebalanced.nextDocument);
    expect(svg).toContain('data-generator="toonstudio-fourier-dramaturgy"');
    expect(svg).toContain('id="archetype-target-wave"');
    expect(svg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("2) 힘 기반 말풍선 스프링 솔버가 4중 다중 대사 컷에서도 말풍선 겹침 0px²·얼굴 침범 0px²·Z-Flow 단조 순서를 보장하고 EPUB 3.3 region-nav.xhtml을 생성한다", () => {
    const doc = createPlotrDocumentFromTemplate("proj-balloon", "rofan");
    const crowdedCut = {
      ...doc.cuts[0]!,
      framingPreset: "closeup" as const,
      cameraSide: "center" as const,
      dialogues: [
        { id: "b1", speaker: "이벨린", text: "잠깐만요, 이 계약서 마지막 조항이 이상해요!", kind: "speech" as const },
        { id: "b2", speaker: "카시안", text: "눈치가 빠르군. 북부 변경백의 인장이 찍혀 있지.", kind: "speech" as const },
        { id: "b3", speaker: "이벨린", text: "그렇다면 황태자비 경합은 처음부터 함정이었군요.", kind: "speech" as const },
        { id: "b4", speaker: "", text: "시계탑의 종소리가 차가운 밤공기를 갈랐다.", kind: "narration" as const },
      ],
    };

    const solved = solveCutBalloonSpringLayout(crowdedCut, 1);
    expect(solved.balloons.length).toBe(4);
    expect(solved.balloonOverlapAreaPx2).toBe(0);
    expect(solved.faceOcclusionAreaPx2).toBe(0);
    expect(solved.zFlowOrderClean).toBe(true);

    const epReport = solveEpisodeBalloonAndGuidedEpub({
      ...doc,
      cuts: [crowdedCut, ...doc.cuts.slice(1)],
    });
    expect(epReport.totalOverlapAreaPx2).toBe(0);
    expect(epReport.allZFlowClean).toBe(true);

    const xhtml = buildEpub33RegionNavXhtml(doc);
    expect(xhtml).toContain('epub:type="region-based"');
    expect(xhtml).toContain('epub:type="panel-group"');
    expect(xhtml).toContain("#xywh=percent:");

    const blueprintSvg = exportBalloonZFlowBlueprintSvg(doc);
    expect(blueprintSvg).toContain('data-generator="toonstudio-balloon-zflow-blueprint"');
    expect(blueprintSvg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("3) SE(3) 사원수 SLERP 대척점 최단호 보간과 구심 Catmull-Rom 카메라 궤적이 배우 충돌 우회(>= 0.48m)와 Blender 4.x 파이썬 리그(.py)를 보장한다", () => {
    const qA = eulerAzimuthElevationToQuat(-35, 10);
    const qAntipodal = [-qA[0], -qA[1], -qA[2], -qA[3]] as const;
    const midSame = slerpUnitQuaternion(qA, qAntipodal, 0.5);
    expect(Math.hypot(...midSame)).toBeCloseTo(1, 5);
    // 부호 반전 대척점(동일 회전) 사이 보간 시 360도 회전 없이 원래 자세를 유지해야 한다
    const dot = Math.abs(
      qA[0] * midSame[0] + qA[1] * midSame[1] + qA[2] * midSame[2] + qA[3] * midSame[3],
    );
    expect(dot).toBeCloseTo(1, 4);

    const state: StoryThreeDBlockingState = {
      actors: [
        { id: "actor-a", labelKo: "이벨린", x: 120, z: 74 },
        { id: "actor-b", labelKo: "카시안", x: 240, z: 74 },
      ],
      cameraAzimuthDeg: -28,
      cameraElevationDeg: 12,
      focalLengthMm: 50,
      roomPreset: "room-studio",
      hiddenSurfaces: ["south"],
    };
    const doc = createPlotrDocumentFromTemplate("proj-blender", "thriller");
    const traj = solveEpisodeCameraRigTrajectory(doc, state, 4);
    expect(traj.keyframes.length).toBeGreaterThanOrEqual(doc.cuts.length);
    expect(traj.collisionFree).toBe(true);
    expect(traj.minActorClearanceMeters).toBeGreaterThanOrEqual(0.48);

    const py = buildBlenderFourPythonStageScript(state, { document: doc, solarHour: 17.5 });
    expect(py).toContain("import bpy");
    expect(py).toContain('cam_obj.rotation_mode = "QUATERNION"');
    expect(py).toContain('cam_data.keyframe_insert(data_path="lens"');

    const masterZip = buildEpisodeSubmissionMasterZip(doc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("epub3/region-nav.xhtml");
    expect(zipPaths).toContain("stage3d/blender4-camera-rig.py");
    expect(zipPaths).toContain("manifest/fourier-dramaturgy-spectrum.svg");
  });

  it("4) EBU R128 2단계 게이팅(-70 LKFS / -10 LU)과 4x 폴리페이즈 FIR 트루피크가 fs/4 위상 코사인의 인터샘플 클리핑(+2.5dB 이상 오버슈트)을 정확히 포착한다", () => {
    const sr = 16_000;
    // fs/4 (4000 Hz @ 16kHz) 위상 π/4 코사인: 모든 이산 샘플은 ±cos(π/4) = ±0.7071 (-3.01 dBFS)이지만 실제 아날로그 피크는 1.0 (0.0 dBTP)!
    const interSampleTestWav = buildSyntheticStereoPcmWav(sr, sr, (n) => {
      const v = Math.cos((Math.PI * 0.5) * n + Math.PI * 0.25);
      return [v, v];
    });

    const qc = analyzeWavEbuR128AndTruePeak(interSampleTestWav);
    expect(qc.samplePeakDbFs).toBeCloseTo(-3.01, 1);
    expect(qc.truePeakDbTp).toBeGreaterThan(-0.35);
    expect(qc.interSampleOvershootDb).toBeGreaterThan(2.6);
    expect(qc.truePeakBroadcastSafe).toBe(false);

    // 전반부 2초 무음 + 후반부 2초 정상 신호: 2단계 상대 게이팅 덕분에 무음 구간이 통합 라우드니스를 끌어내리지 않아야 한다
    const halfSilentWav = buildSyntheticStereoPcmWav(sr, sr * 4, (n) => {
      if (n < sr * 2) return [0, 0];
      const v = 0.25 * Math.sin((2 * Math.PI * 997 * n) / sr);
      return [v, v];
    });
    const fullToneWav = buildSyntheticStereoPcmWav(sr, sr * 2, (n) => {
      const v = 0.25 * Math.sin((2 * Math.PI * 997 * n) / sr);
      return [v, v];
    });
    const gatedHalf = analyzeWavEbuR128AndTruePeak(halfSilentWav);
    const gatedFull = analyzeWavEbuR128AndTruePeak(fullToneWav);
    expect(Math.abs(gatedHalf.integratedLufs - gatedFull.integratedLufs)).toBeLessThan(0.45);

    const qcSvg = exportEbuR128LoudnessQcSvg("오디오 테스트", gatedHalf);
    expect(qcSvg).toContain('data-generator="toonstudio-ebu-r128-qc"');
    expect(qcSvg).not.toMatch(/#[0-9a-fA-F]{3,8}\b/u);
  });

  it("5) 워크벤치 실마운트 E2E에서 푸리에 황금 파형·말풍선 Z-Flow/EPUB 3.3·블렌더 카메라 리그(.py)·EBU R128 트루피크 QC가 동작하고 전 모듈 450줄 가드레일을 통과한다", async () => {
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
        <PlotrStoryAtelierWorkbench projectId="proj-round19-e2e" />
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

    // 1) 전문가 도구 -> 푸리에(DFT) 황금 파형 동기화 & 스펙트럼(.svg), 말풍선 Z-Flow(.svg) & EPUB 3.3(.xhtml)
    fireEvent.click(screen.getByTestId("plotr-toggle-expert-mode"));
    expect(await screen.findByTestId("story-fourier-dramaturgy-badge")).toBeTruthy();

    fireEvent.click(screen.getByTestId("story-rebalance-fourier-pacing-btn"));
    await waitFor(() =>
      expect(screen.getByTestId("plotr-status-notice").textContent).toContain("푸리에"),
    );

    fireEvent.click(screen.getByTestId("story-export-fourier-spectrum-svg-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-fourier-dramaturgy\.svg$/u),
      expect.stringContaining("toonstudio-fourier-dramaturgy"),
      "image/svg+xml;charset=utf-8",
    );

    expect(screen.getByTestId("story-balloon-zflow-badge")).toBeTruthy();
    fireEvent.click(screen.getByTestId("story-export-balloon-zflow-svg-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-balloon-zflow\.svg$/u),
      expect.stringContaining("toonstudio-balloon-zflow-blueprint"),
      "image/svg+xml;charset=utf-8",
    );

    fireEvent.click(screen.getByTestId("story-export-epub33-guided-xhtml-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-region-nav\.xhtml$/u),
      expect.stringContaining('epub:type="region-based"'),
      "application/xhtml+xml;charset=utf-8",
    );

    // 2) 03 컷·연출 단계 -> 3D 뷰파인더 Blender 4.x 파이썬 카메라 리그(.py) 내보내기
    fireEvent.click(screen.getByTestId("story-stage-filter-cuts"));
    fireEvent.click(await screen.findByTestId("story-3d-export-blender-py-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/^blender4-camera-rig-.*\.py$/u),
      expect.stringContaining("import bpy"),
      "text/x-python;charset=utf-8",
    );

    // 3) 04 출력 단계 -> EBU R128 게이팅 라우드니스 & 4x 트루피크 QC(.svg) 내보내기
    fireEvent.click(screen.getByTestId("story-stage-filter-output"));
    fireEvent.click(await screen.findByTestId("story-movie-export-ebur128-qc-svg-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-ebu-r128-truepeak-qc\.svg$/u),
      expect.stringContaining("toonstudio-ebu-r128-qc"),
      "image/svg+xml;charset=utf-8",
    );

    const round19SourceFiles = [
      "story-fourier-dramaturgy-harmonizer.ts",
      "story-balloon-spring-and-guided-epub.ts",
      "story-three-d-camera-rig-blender.ts",
      "story-ebu-r128-truepeak-analyzer.ts",
      "StoryRetentionPaywallCard.tsx",
      "StorySaccadeHeatmapCard.tsx",
      "StoryThreeDViewfinderSvg.tsx",
      "StoryMovieBpmSyncBar.tsx",
      "story-platform-submission-zip.ts",
    ];
    for (const file of round19SourceFiles) {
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
      resolve(__dirname, "story-atelier-fourier-balloon-slerp-ebur128.test.tsx"),
      "utf8",
    );
    expect(selfTestSrc.split("\n").length).toBeLessThanOrEqual(450);
  });
});
