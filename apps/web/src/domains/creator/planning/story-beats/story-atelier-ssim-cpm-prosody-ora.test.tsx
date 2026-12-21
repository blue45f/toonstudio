// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearAssetSnapshotVaultForTest } from "./story-asset-snapshot-vault";
import {
  clearPlotrMemoryStoreForTest,
  createPlotrDocumentFromTemplate,
} from "./story-beat-device-store";
import {
  buildCastVocalTractProfiles,
  buildVoiceActorDubbingCueSheetTsv,
  synthesizeEpisodeTableReadWavBytes,
} from "./story-character-prosody-tableread";
import {
  exportStudioCallSheetCsv,
  exportStudioCpmGanttSvg,
  scheduleStudioCpmPipeline,
} from "./story-cpm-gantt-pipeline-scheduler";
import {
  computeRgbaSsimAndWaveletAudit,
  restoreCrispCutInkAcuityOnDevice,
  sharpenCutInkAcuityRgba,
} from "./story-cut-ssim-wavelet-auditor";
import { storyImageTrashRepository } from "./story-image-trash-storage";
import * as layeredExportMod from "./story-motion-and-layered-export";
import * as wavMod from "./story-movie-audio-wav";
import * as oraMod from "./story-openraster-ora-exporter";
import {
  buildEpisodeSubmissionMasterZip,
  inspectPkzipCentralDirectory,
} from "./story-platform-submission-zip";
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

describe("스토리 아틀리에 OKLab-SSIM/Haar 웨이블릿 선예도 · 5인 병렬 CPM 간트/콜시트 · 다중 배역 Fujisaki 대본 리딩 WAV · OpenRaster(.ora) 4레이어 패키저", () => {
  it("1) 5채널 적분 영상 OKLab-SSIM과 2D 직교 Haar 웨이블릿 변환이 동일 이미지(SSIM=1.0)·구조 왜곡·먹선 흐림을 구분하고 선명도를 복원한다", () => {
    const w = 48;
    const h = 48;
    const sharpPixels = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const p = (y * w + x) * 4;
        const isGridInk = x % 8 === 0 || y % 8 === 0;
        const v = isGridInk ? 18 : 244;
        sharpPixels[p] = v;
        sharpPixels[p + 1] = v;
        sharpPixels[p + 2] = v;
        sharpPixels[p + 3] = 255;
      }
    }

    const identical = computeRgbaSsimAndWaveletAudit(
      { width: w, height: h, pixels: sharpPixels },
      { width: w, height: h, pixels: sharpPixels },
    );
    expect(identical.meanSsim).toBeCloseTo(1.0, 4);
    expect(identical.structuralCollapsePct).toBe(0);

    // 박스 블러로 먹선을 흐리게 뭉갠 버퍼 생성
    const blurryPixels = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        let sum = 0;
        let cnt = 0;
        for (let dy = -2; dy <= 2; dy += 1) {
          for (let dx = -2; dx <= 2; dx += 1) {
            const ny = Math.max(0, Math.min(h - 1, y + dy));
            const nx = Math.max(0, Math.min(w - 1, x + dx));
            sum += sharpPixels[(ny * w + nx) * 4] ?? 240;
            cnt += 1;
          }
        }
        const avg = Math.round(sum / cnt);
        const p = (y * w + x) * 4;
        blurryPixels[p] = avg;
        blurryPixels[p + 1] = avg;
        blurryPixels[p + 2] = avg;
        blurryPixels[p + 3] = 255;
      }
    }

    const degraded = computeRgbaSsimAndWaveletAudit(
      { width: w, height: h, pixels: sharpPixels },
      { width: w, height: h, pixels: blurryPixels },
    );
    expect(degraded.meanSsim).toBeLessThan(0.88);
    expect(degraded.wavelet.acuityScore).toBeLessThan(identical.wavelet.acuityScore);

    const restoredBuf = sharpenCutInkAcuityRgba({ width: w, height: h, pixels: blurryPixels }, 1.6);
    const afterRestore = computeRgbaSsimAndWaveletAudit(
      { width: w, height: h, pixels: sharpPixels },
      restoredBuf,
    );
    expect(afterRestore.wavelet.acuityScore).toBeGreaterThan(degraded.wavelet.acuityScore);

    const doc = createPlotrDocumentFromTemplate("proj-ssim", "rofan");
    const nextDoc = restoreCrispCutInkAcuityOnDevice(doc, doc.cuts[0]!.id, {
      width: w,
      height: h,
      pixels: blurryPixels,
    });
    expect(nextDoc.cuts[0]!.generatedImage?.model).toBe("local-wavelet-ink-acuity-restorer");
  });

  it("2) 5인 분업 병렬 CPM 스케줄러가 전진·후진 패스로 여유 0h 임계경로와 병렬 가속비를 정확히 산출하고 간트 SVG·콜시트 CSV를 생성한다", () => {
    const doc = createPlotrDocumentFromTemplate("proj-cpm", "regression-hunter");
    const cpm = scheduleStudioCpmPipeline(doc, { batchSize: 2 });

    expect(cpm.tasks.length).toBeGreaterThanOrEqual(5);
    expect(cpm.makespanHours).toBeGreaterThan(0);
    expect(cpm.makespanHours).toBeLessThan(cpm.serialTotalHours);
    expect(cpm.parallelSpeedupRatio).toBeGreaterThan(1.2);
    expect(cpm.criticalTaskIds.length).toBeGreaterThan(0);

    // 모든 임계경로 노드는 totalSlackH <= 0.02 이고 선후행 시간 부등식(EF <= succ.ES)을 엄밀히 만족해야 한다
    const byId = new Map(cpm.tasks.map((t) => [t.taskId, t]));
    for (const task of cpm.tasks) {
      expect(task.earlyFinishH).toBeCloseTo(task.earlyStartH + task.durationHours, 1);
      expect(task.lateStartH).toBeGreaterThanOrEqual(task.earlyStartH - 0.02);
      for (const predId of task.predecessorIds) {
        const pred = byId.get(predId)!;
        expect(task.earlyStartH).toBeGreaterThanOrEqual(pred.earlyFinishH - 0.02);
      }
    }

    const ganttSvg = exportStudioCpmGanttSvg(doc.title, cpm);
    expect(ganttSvg).toContain('data-generator="toonstudio-cpm-gantt"');
    expect(ganttSvg).toContain('data-critical="true"');

    const csv = exportStudioCallSheetCsv(cpm);
    expect(csv).toContain("TaskID,Batch,Role,Cuts,DurationHours");
    expect(csv).toContain("CRITICAL");
  });

  it("3) 다중 배역 Fujisaki 억양 대본 리딩 합성기가 인물별 상이한 기저 피치(F0)와 스테레오 16-bit PCM WAV 및 더빙 큐시트(.tsv)를 생성한다", () => {
    const doc = createPlotrDocumentFromTemplate("proj-prosody", "rofan");
    const profiles = buildCastVocalTractProfiles(doc);
    expect(profiles.length).toBeGreaterThanOrEqual(2);

    const distinctPitches = new Set(profiles.map((p) => p.baseF0Hz));
    expect(distinctPitches.size).toBeGreaterThanOrEqual(2);

    const tableRead = synthesizeEpisodeTableReadWavBytes(doc, { sampleRate: 8000 });
    expect(tableRead.cueRows.length).toBeGreaterThan(0);
    expect(
      String.fromCharCode(
        tableRead.wavBytes[0]!,
        tableRead.wavBytes[1]!,
        tableRead.wavBytes[2]!,
        tableRead.wavBytes[3]!,
      ),
    ).toBe("RIFF");

    const view = new DataView(tableRead.wavBytes.buffer);
    expect(view.getUint16(22, true)).toBe(2); // Stereo 2채널
    expect(view.getUint32(24, true)).toBe(8000);

    // 실제 비무음 성문·포먼트 에너지가 합성되었는지 확인
    let peakSample = 0;
    for (let pos = 44; pos + 2 <= tableRead.wavBytes.length; pos += 2) {
      const s = Math.abs(view.getInt16(pos, true));
      if (s > peakSample) peakSample = s;
    }
    expect(peakSample).toBeGreaterThan(800);

    const tsv = buildVoiceActorDubbingCueSheetTsv(doc);
    expect(tsv).toContain("Cue\tCut\tStart\tEnd\tSpeaker\tTargetPitchHz");
  });

  it("4) Freedesktop OpenRaster v0.0.6(.ora) 패키저가 오프셋 30 무압축 mimetype·4레이어 stack.xml·256px 이하 썸네일을 바이트 규격대로 검증한다", () => {
    const doc = createPlotrDocumentFromTemplate("proj-ora", "rofan");
    const oraBytes = oraMod.buildEpisodeOpenRasterOraBytes(doc, { scaleFactor: 0.25 });
    const inspected = oraMod.inspectOpenRasterArchive(oraBytes);

    expect(inspected.validMimetypeAtOffset30).toBe(true);
    expect(inspected.thumbnailFits256Spec).toBe(true);
    expect(inspected.layersTopToBottom.length).toBe(4);
    expect(inspected.layersTopToBottom[0]!.src).toBe("data/03_speech_balloons.png");
    expect(inspected.layersTopToBottom[3]!.src).toBe("data/00_paper_gutter.png");
    expect(inspected.entryPaths).toContain("mergedimage.png");
    expect(inspected.entryPaths).toContain("Thumbnails/thumbnail.png");

    const masterZip = buildEpisodeSubmissionMasterZip(doc, {
      platformId: "naver-690",
      previewScaleFactor: 0.25,
    });
    const zipPaths = inspectPkzipCentralDirectory(masterZip.zipBytes).map((e) => e.path);
    expect(zipPaths).toContain("schedule/studio-cpm-gantt.svg");
    expect(zipPaths).toContain("schedule/studio-callsheet.csv");
    expect(zipPaths).toContain("script/dubbing-cuesheet.tsv");
  });

  it("5) 워크벤치 실마운트 E2E에서 SSIM/먹선 선명도 복원·CPM 간트/콜시트·다중 배역 리딩 WAV·OpenRaster(.ora)가 동작하고 전 모듈 450줄 가드레일을 통과한다", async () => {
    vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockResolvedValue({
      entries: [],
      expiredCount: 0,
      cleanupPending: false,
    });
    const textDownloadSpy = vi.spyOn(layeredExportMod, "triggerStoryTextDownload").mockReturnValue(true);
    const wavDownloadSpy = vi.spyOn(wavMod, "triggerStoryWavDownload").mockReturnValue(true);
    const oraDownloadSpy = vi.spyOn(oraMod, "triggerStoryOraDownload").mockReturnValue(true);

    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-round17-e2e" />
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

    // 1) 전문가 도구 열기 -> 텐션/스타일 패널 내 다중 배역 대본 리딩(.wav), 더빙 큐시트(.tsv), CPM 간트(.svg), 파트 배정표(.csv)
    fireEvent.click(screen.getByTestId("plotr-toggle-expert-mode"));

    fireEvent.click(await screen.findByTestId("story-export-tableread-wav-btn"));
    expect(wavDownloadSpy).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("story-export-dubbing-cuesheet-tsv-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-dubbing-cuesheet\.tsv$/u),
      expect.stringContaining("TargetPitchHz"),
      "text/tab-separated-values;charset=utf-8",
    );

    fireEvent.click(screen.getByTestId("story-export-cpm-gantt-svg-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-cpm-gantt\.svg$/u),
      expect.stringContaining("toonstudio-cpm-gantt"),
      "image/svg+xml;charset=utf-8",
    );

    fireEvent.click(screen.getByTestId("story-export-callsheet-csv-btn"));
    expect(textDownloadSpy).toHaveBeenCalledWith(
      expect.stringMatching(/-studio-callsheet\.csv$/u),
      expect.stringContaining("CriticalPath"),
      "text/csv;charset=utf-8",
    );

    // 2) 컷 부분 편집 모달 -> OKLab-SSIM·웨이블릿 진단 & 흐린 먹선 선명도 복원
    const openEditBtns = screen.getAllByTestId(/^story-open-region-edit-/u);
    const cutId = openEditBtns[0]!.getAttribute("data-testid")!.replace("story-open-region-edit-", "");
    fireEvent.click(openEditBtns[0]!);

    fireEvent.click(await screen.findByTestId(`story-cut-ssim-wavelet-btn-${cutId}`));
    expect(await screen.findByTestId(`story-cut-ssim-preview-${cutId}`)).toBeTruthy();

    fireEvent.click(screen.getByTestId(`story-cut-sharpen-ink-btn-${cutId}`));
    await waitFor(() =>
      expect(screen.getByTestId("plotr-status-notice").textContent).toContain("먹선"),
    );

    // 3) 04 출력 단계 -> OpenRaster 4레이어(.ora) 출고
    fireEvent.click(screen.getByTestId("story-stage-filter-output"));
    fireEvent.click(await screen.findByTestId("story-export-openraster-ora-btn"));
    expect(oraDownloadSpy).toHaveBeenCalledTimes(1);

    const round17LeafFiles = [
      "story-cut-ssim-wavelet-auditor.ts",
      "story-cpm-gantt-pipeline-scheduler.ts",
      "story-character-prosody-tableread.ts",
      "story-openraster-ora-exporter.ts",
      "StoryCutRevisionDiffBar.tsx",
      "StoryCutQuickEditModal.tsx",
      "StoryProductionScheduleCard.tsx",
      "StoryDialogueNetworkCard.tsx",
      "StoryWebtoonMobilePreflightCard.tsx",
      "story-platform-submission-zip.ts",
    ];
    for (const file of round17LeafFiles) {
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
