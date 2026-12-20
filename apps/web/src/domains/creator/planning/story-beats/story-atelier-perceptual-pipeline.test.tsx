// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { deflateSync } from "node:zlib";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearPlotrMemoryStoreForTest,
  createPlotrDocumentFromTemplate,
} from "./story-beat-device-store";
import {
  applyCutCanvasRegionEdit,
  colorizeCutLineartOnDevice,
  restorePreviousCutImage,
} from "./story-cut-canvas-edit-engine";
import {
  buildPolygonMaskAlpha,
  colorizeRgbaLineartRegions,
  cropAndUpscaleRgbaRegion,
  segmentForegroundMaskOklab,
} from "./story-cut-pixel-kernels";
import {
  alignScriptBeatsToDetectedPanels,
  inferSketchCutCameraSideFromGrid,
} from "./story-hand-drawn-conti-analysis";
import { encodeRgbaPixelsToPngDataUrl, renderLocalContiCutImage } from "./story-local-conti-rasterizer";
import { synthesizeMovieTimelineWavBytes } from "./story-movie-audio-wav";
import {
  addGlobalMovieSubtitle,
  buildMovieTimelineFromDocument,
  resolveMovieFrameAtTime,
  updateMovieClip,
} from "./story-movie-timeline";
import { decodePngDataUrlToRgba } from "./story-png-rgba-decoder";
import { composeConcreteSceneVisualPrompt } from "./story-scene-visual-prompt";
import {
  autoLayoutSpatialMindmapBoard,
  compileSpatialMindmapBranchToConti,
  computeMindmapFitViewport,
} from "./studio-infinite-mindmap-engine";
import { buildSpatialMindmapFromStoryDocument } from "./story-mindmap-branch-expansion";
import { storyImageTrashRepository } from "./story-image-trash-storage";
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

function buildDeflateCompressedPngDataUrl(width: number, height: number, rgba: Uint8Array): string {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Uint8Array) => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i += 1) c = (crcTable[(c ^ (buf[i] ?? 0)) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length, false);
    for (let i = 0; i < 4; i += 1) out[4 + i] = type.charCodeAt(i);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)), false);
    return out;
  };

  const stride = 1 + width * 4;
  const scanlines = new Uint8Array(height * stride);
  for (let y = 0; y < height; y += 1) {
    // Sub 필터(1)로 인코딩해 필터 복원 + 동적 허프만 Deflate 복원을 동시에 검증한다.
    scanlines[y * stride] = 1;
    for (let i = 0; i < width * 4; i += 1) {
      const curr = rgba[y * width * 4 + i] ?? 0;
      const left = i >= 4 ? (rgba[y * width * 4 + i - 4] ?? 0) : 0;
      scanlines[y * stride + 1 + i] = (curr - left) & 0xff;
    }
  }
  const compressed = new Uint8Array(deflateSync(scanlines, { level: 9 }));
  const ihdr = new Uint8Array(13);
  const iv = new DataView(ihdr.buffer);
  iv.setUint32(0, width, false);
  iv.setUint32(4, height, false);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const sig = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const cIhdr = chunk("IHDR", ihdr);
  const cIdat = chunk("IDAT", compressed);
  const cIend = chunk("IEND", new Uint8Array(0));
  const full = new Uint8Array(sig.length + cIhdr.length + cIdat.length + cIend.length);
  full.set(sig, 0);
  full.set(cIhdr, sig.length);
  full.set(cIdat, sig.length + cIhdr.length);
  full.set(cIend, sig.length + cIhdr.length + cIdat.length);
  return `data:image/png;base64,${Buffer.from(full).toString("base64")}`;
}

describe("스토리 아틀리에 극한 고도화 검증 (실픽셀 PNG 디코더 · Trapped-Ball 채색 · 올가미 인페인팅 · Sugiyama 정렬 · WAV 합성)", () => {
  it("1) 동기 PNG 디코더가 무압축 및 Huffman Deflate(Sub 필터) PNG를 100% 무손실 복원하고, 실제 손그림 위에서 1px 틈새 닫기 채색·올가미 인페인팅·클로즈업·직전 복원이 동작한다", () => {
    const w = 48;
    const h = 48;
    const sketch = new Uint8Array(w * h * 4);
    sketch.fill(250);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        sketch[(y * w + x) * 4 + 3] = 255;
        // 중앙에 닫힌 사각형 선화(오른쪽 변에 1px 끊긴 틈 포함)를 그린다.
        const onBox =
          ((x === 14 || x === 34) && y >= 12 && y <= 36 && !(x === 34 && y === 24)) ||
          ((y === 12 || y === 36) && x >= 14 && x <= 34);
        if (onBox) {
          const p = (y * w + x) * 4;
          sketch[p] = 18;
          sketch[p + 1] = 20;
          sketch[p + 2] = 28;
        }
      }
    }

    const deflatePng = buildDeflateCompressedPngDataUrl(w, h, sketch);
    const decoded = decodePngDataUrlToRgba(deflatePng);
    expect(decoded).not.toBeNull();
    expect(decoded!.width).toBe(w);
    expect(decoded!.height).toBe(h);
    expect(Array.from(decoded!.pixels)).toEqual(Array.from(sketch));

    // 1px 끊긴 선화 틈을 모폴로지로 닫아 사각형 내부와 외곽 배경이 서로 다른 색으로 분리 채색된다.
    const coloredPixels = colorizeRgbaLineartRegions({
      source: decoded!,
      inkThreshold: 96,
      skyTop: { r: 210, g: 225, b: 245 },
      skyBottom: { r: 190, g: 210, b: 235 },
      ground: { r: 90, g: 100, b: 120 },
      hair: { r: 180, g: 60, b: 90 },
      skin: { r: 236, g: 214, b: 198 },
      outfit: { r: 50, g: 140, b: 200 },
      accent: { r: 240, g: 200, b: 80 },
      lightFromRight: true,
    });
    const bgSampleIdx = (2 * w + 2) * 4;
    const insideSampleIdx = (24 * w + 24) * 4;
    expect(coloredPixels[insideSampleIdx]).not.toBe(coloredPixels[bgSampleIdx]);

    // 실제 손그림이 연결된 컷에서 채색 → 올가미 인페인팅(바깥 픽셀 100% 보존) → 클로즈업 → 직전 원본 복원
    const baseDoc = createPlotrDocumentFromTemplate("proj-extreme-pixels", "rofan");
    const firstCut = baseDoc.cuts[0]!;
    const docWithRealSketch = {
      ...baseDoc,
      cuts: baseDoc.cuts.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              contiSketchDataUrl: deflatePng,
              generatedImage: {
                origin: "imported" as const,
                dataUrl: deflatePng,
                width: w,
                height: h,
                model: "test-sketch",
                provider: "local-device",
                prompt: "sketch",
                createdAtIso: new Date().toISOString(),
                inputFingerprint: "fp-sketch",
              },
            }
          : c,
      ),
    };

    const autoColoredDoc = colorizeCutLineartOnDevice(docWithRealSketch, firstCut.id);
    const autoColoredDecoded = decodePngDataUrlToRgba(autoColoredDoc.cuts[0]!.generatedImage!.dataUrl)!;
    expect(autoColoredDecoded.width).toBe(w);
    expect(autoColoredDecoded.height).toBe(h);

    const lassoTriangle = [
      { x: 0.25, y: 0.25 },
      { x: 0.75, y: 0.25 },
      { x: 0.5, y: 0.75 },
    ];
    const polyMask = buildPolygonMaskAlpha(w, h, lassoTriangle);
    const lassoEdited = applyCutCanvasRegionEdit({
      doc: autoColoredDoc,
      cutId: firstCut.id,
      operation: "inpaint-region",
      lassoPoints: lassoTriangle,
      instructionKo: "푸른 새벽 네온 반사광",
    });
    for (let i = 0; i < w * h; i += 1) {
      if (polyMask[i] === 0) {
        expect(lassoEdited.outputBuffer.pixels[i * 4]).toBe(autoColoredDecoded.pixels[i * 4]);
        expect(lassoEdited.outputBuffer.pixels[i * 4 + 1]).toBe(autoColoredDecoded.pixels[i * 4 + 1]);
        expect(lassoEdited.outputBuffer.pixels[i * 4 + 2]).toBe(autoColoredDecoded.pixels[i * 4 + 2]);
      }
    }

    // OKLab 전경/배경 분리 및 클로즈업 리샘플링, 직전 이미지 복원 검증
    const fgMask = segmentForegroundMaskOklab(autoColoredDecoded);
    expect(fgMask[0]).toBe(0);
    expect(fgMask[24 * w + 24]).toBe(255);

    const zoomed = cropAndUpscaleRgbaRegion(autoColoredDecoded, { x: 0.25, y: 0.25, width: 0.5, height: 0.5 });
    expect(zoomed.width).toBe(w);
    expect(zoomed.height).toBe(h);

    const closeupDoc = applyCutCanvasRegionEdit({
      doc: lassoEdited.nextDocument,
      cutId: firstCut.id,
      operation: "closeup-crop",
      region: { x: 0.2, y: 0.2, width: 0.5, height: 0.5 },
    }).nextDocument;
    expect(closeupDoc.cuts[0]!.framingPreset).toBe("closeup");

    const restoredDoc = restorePreviousCutImage(closeupDoc, firstCut.id);
    expect(restoredDoc.cuts[0]!.generatedImage!.dataUrl).toBe(lassoEdited.nextDocument.cuts[0]!.generatedImage!.dataUrl);
  });

  it("2) 마인드맵 Sugiyama 계층 정렬(겹침 0px), 사이클 안전 위상 컴파일, 대사 라인 추출 및 뷰포트 전체 맞춤이 동작한다", () => {
    const doc = createPlotrDocumentFromTemplate("proj-extreme-mindmap", "thriller");
    const synced = buildSpatialMindmapFromStoryDocument(doc);
    const boardId = synced.rootBoardId;
    // 모든 노드를 (40, 40) 한 점에 겹쳐 놓은 뒤 자동 계층 정렬이 겹침 0건으로 분리하는지 검증한다.
    const stacked = {
      ...synced,
      nodes: synced.nodes.map((n, idx) =>
        idx === 1 ? { ...n, x: 40, y: 40, bodyKo: '현장 단서 포착\n강현: "이 발자국, 아직 안 말랐어."' } : { ...n, x: 40, y: 40 },
      ),
      // 역방향 사이클 화살표를 추가해도 무한 루프 없이 위상 정렬되어야 한다.
      arrows: [
        ...synced.arrows,
        {
          id: "cycle-back-edge",
          boardId,
          fromNodeId: synced.nodes[synced.nodes.length - 1]!.id,
          toNodeId: synced.nodes[0]!.id,
          labelKo: "회귀 복선",
        },
      ],
    };

    const laidOut = autoLayoutSpatialMindmapBoard(stacked, boardId);
    const placed = laidOut.nodes.filter((n) => n.boardId === boardId);
    for (let i = 0; i < placed.length; i += 1) {
      for (let j = i + 1; j < placed.length; j += 1) {
        const a = placed[i]!;
        const b = placed[j]!;
        const overlapX = a.x < b.x + b.width && a.x + a.width > b.x;
        const overlapY = a.y < b.y + b.height && a.y + a.height > b.y;
        expect(overlapX && overlapY).toBe(false);
      }
    }

    const fit = computeMindmapFitViewport(placed, 960, 540);
    expect(fit.zoom).toBeGreaterThanOrEqual(0.5);
    expect(fit.zoom).toBeLessThanOrEqual(1.25);

    const compiled = compileSpatialMindmapBranchToConti({
      nodes: placed,
      arrows: laidOut.arrows.filter((a) => a.boardId === boardId),
      selectedNodeId: placed[0]!.id,
    });
    expect(compiled.cutCount).toBeGreaterThanOrEqual(doc.cuts.length);
    expect(compiled.compiledScript).toContain('강현: "이 발자국, 아직 안 말랐어."');
  });

  it("3) 손그림 잉크 무게중심 방향 추론·[컷 N] 앵커 정렬, 3D 블로킹 공간 프롬프트 번역, 다중 인물 래스터, 무비 실시간 프레임 & RIFF WAV 합성이 동작한다", () => {
    // 손그림 격자 왼쪽에만 진한 잉크를 칠하면 cameraSide === "left"로 추론된다.
    const gw = 40;
    const gh = 40;
    const gridData = new Uint8ClampedArray(gw * gh).fill(250);
    for (let y = 10; y < 30; y += 1) {
      for (let x = 4; x < 12; x += 1) gridData[y * gw + x] = 20;
    }
    expect(
      inferSketchCutCameraSideFromGrid({ width: gw, height: gh, data: gridData }, { x: 0, y: 0, width: 1, height: 1 }, 1),
    ).toBe("left");

    // [컷 3] 명시 비트는 2번 패널이 아닌 3번(index 2) 패널에 정확히 앵커링된다.
    const doc = createPlotrDocumentFromTemplate("proj-extreme-movie", "rofan");
    const anchoredBeats = [{ ...doc.cuts[0]!, scriptNumber: 3, actionSummary: "3번 패널 전용 클라이맥스" }];
    const aligned = alignScriptBeatsToDetectedPanels(3, anchoredBeats);
    expect(aligned.paired[0]).toBeUndefined();
    expect(aligned.paired[2]?.actionSummary).toBe("3번 패널 전용 클라이맥스");

    // 3D 블로킹 + 천장 숨김이 수치(mm/K) 없이 자연스러운 공간 배치·광원 문장으로 번역된다.
    const promptWith3d = composeConcreteSceneVisualPrompt({
      cut: {
        ...doc.cuts[0]!,
        blocking3d: {
          actors: [
            { id: "actor-a", labelKo: "세레나", x: 90, z: 120 },
            { id: "actor-b", labelKo: "카시안", x: 250, z: 60 },
          ],
          cameraAzimuthDeg: -24,
          cameraElevationDeg: 10,
          focalLengthMm: 50,
          roomPreset: "room-studio",
          hiddenSurfaces: ["ceiling"],
        },
      },
      assets: doc.assets,
    });
    expect(promptWith3d.scenePrompt).toContain("화면 왼쪽에 세레나, 오른쪽에 카시안");
    expect(promptWith3d.scenePrompt).toContain("실내 확산광");
    expect(promptWith3d.scenePrompt).not.toMatch(/\b50\s*mm\b/iu);

    // 2인 등장 + 말풍선 적용 로컬 콘티 PNG 래스터가 무손실 디코딩된다.
    const twoCharIds = doc.assets.filter((a) => a.category === "character").map((a) => a.id);
    const rendered = renderLocalContiCutImage(doc, {
      ...doc.cuts[0]!,
      referencedAssetIds: twoCharIds,
      bubblesApplied: true,
      effectLine: "speed",
    });
    const decodedConti = decodePngDataUrlToRgba(rendered.dataUrl);
    expect(decodedConti).not.toBeNull();
    expect(encodeRgbaPixelsToPngDataUrl(decodedConti!.width, decodedConti!.height, decodedConti!.pixels)).toContain(
      "data:image/png;base64,",
    );

    // 무비 타임라인 실시간 프레임 스냅샷 + 16비트 PCM RIFF WAV 합성 검증
    let timeline = buildMovieTimelineFromDocument(doc, 4);
    timeline = updateMovieClip(timeline, timeline.clips[0]!.id, {
      cameraMotion: "zoom-in",
      sfxPresetId: "rain",
      fadeIn: true,
    });
    timeline = addGlobalMovieSubtitle(timeline, { startSec: 1, endSec: 6, textKo: "전역 내레이션 테스트" });

    const snapMid = resolveMovieFrameAtTime(timeline, 2.0);
    expect(snapMid.activeClipIndex).toBe(0);
    expect(snapMid.scale).toBeGreaterThan(1.04);
    expect(snapMid.activeGlobalSubtitles).toContain("전역 내레이션 테스트");

    const wavBytes = synthesizeMovieTimelineWavBytes(timeline, 8_000);
    expect(String.fromCharCode(wavBytes[0]!, wavBytes[1]!, wavBytes[2]!, wavBytes[3]!)).toBe("RIFF");
    expect(String.fromCharCode(wavBytes[8]!, wavBytes[9]!, wavBytes[10]!, wavBytes[11]!)).toBe("WAVE");
    const wavView = new DataView(wavBytes.buffer);
    let nonZeroPcm = 0;
    for (let offset = 44; offset + 2 <= wavBytes.length; offset += 2) {
      if (wavView.getInt16(offset, true) !== 0) nonZeroPcm += 1;
    }
    expect(nonZeroPcm).toBeGreaterThan(1_000);
  });

  it("4) 워크벤치 실마운트에서 마인드맵 자동 정렬·복제·Redo 및 무비 실시간 모니터·올가미 도구가 모두 동작하고 가드레일을 준수한다", async () => {
    vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockResolvedValue({ entries: [], expiredCount: 0, cleanupPending: false });
    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-extreme-workbench" />
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByTestId("story-save-state").getAttribute("data-state")).toBe("saved"));

    fireEvent.click(screen.getByTestId("plotr-template-rofan"));
    await screen.findByTestId("plotr-cut-strip-list");
    await waitFor(() => expect(screen.getByTestId("plotr-template-rofan").closest("fieldset")?.disabled).toBe(false));

    // 부분 편집 드로어: 올가미(L) 전환 및 선택 클로즈업 → 직전 원본 복원 버튼 노출 확인
    const openEditBtn = screen.getAllByTestId(/^story-open-region-edit-/)[0]!;
    const cutId = openEditBtn.getAttribute("data-testid")!.replace("story-open-region-edit-", "");
    fireEvent.click(openEditBtn);
    const editDrawer = screen.getByTestId(`story-cut-quick-edit-drawer-${cutId}`);
    fireEvent.click(within(editDrawer).getByTestId(`story-mask-tool-lasso-${cutId}`));
    expect(within(editDrawer).getByTestId(`story-mask-tool-lasso-${cutId}`).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(within(editDrawer).getByTestId(`story-modal-autocolor-btn-${cutId}`));
    await waitFor(() => expect(screen.getByTestId("plotr-status-notice").textContent).toContain("셀 채색"));
    fireEvent.click(within(editDrawer).getByTestId(`story-cut-closeup-crop-btn-${cutId}`));
    const restoreBtn = await within(editDrawer).findByTestId(`story-cut-restore-source-btn-${cutId}`);
    fireEvent.click(restoreBtn);
    await waitFor(() => expect(screen.getByTestId("plotr-status-notice").textContent).toContain("직전 이미지 상태로 되돌렸어요"));

    // 무비 타임라인 실시간 애니매틱 모니터 스크럽 및 WAV 내보내기 버튼 확인
    fireEvent.click(screen.getByTestId("story-stage-filter-output"));
    expect(screen.getByTestId("story-movie-live-stage")).toBeTruthy();
    fireEvent.change(screen.getByTestId("story-movie-scrub-slider"), { target: { value: "4.5" } });
    expect(screen.getByTestId("story-movie-timecode").textContent).toContain("4.5s");
    expect(screen.getByTestId("story-movie-export-wav-btn")).toBeTruthy();

    // 마인드맵 자동 정렬 · 복제 · Undo · Redo 확인
    fireEvent.click(screen.getByRole("button", { name: "장면 지도 열기" }));
    await act(async () => { await vi.dynamicImportSettled(); });
    const spatial = await screen.findByTestId("plotr-spatial-board-view");
    fireEvent.click(within(spatial).getByTestId("mindmap-sync-from-story-btn"));
    fireEvent.click(within(spatial).getByTestId("mindmap-auto-layout-btn"));
    const countBeforeDup = within(spatial).getAllByTestId(/^spatial-node-/).length;
    fireEvent.click(within(within(spatial).getAllByTestId(/^spatial-node-/)[1]!).getAllByRole("button")[0]!);
    fireEvent.click(within(spatial).getByTestId("mindmap-duplicate-node-btn"));
    expect(within(spatial).getAllByTestId(/^spatial-node-/).length).toBe(countBeforeDup + 1);
    fireEvent.click(within(spatial).getByTestId("mindmap-undo-btn"));
    expect(within(spatial).getAllByTestId(/^spatial-node-/).length).toBe(countBeforeDup);
    fireEvent.click(within(spatial).getByTestId("mindmap-redo-btn"));
    expect(within(spatial).getAllByTestId(/^spatial-node-/).length).toBe(countBeforeDup + 1);

    // 신규 모듈 450줄 상한 및 무금지패턴 가드레일 검증
    for (const file of [
      "story-png-rgba-decoder.ts",
      "story-cut-pixel-kernels.ts",
      "story-movie-audio-wav.ts",
      "StoryMovieLiveStage.tsx",
      "studio-infinite-mindmap-engine.ts",
      "StudioInfiniteMindmapViewport.tsx",
    ]) {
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
    }
  });
});
