// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearPlotrMemoryStoreForTest,
  createPlotrDocumentFromTemplate,
} from "./story-beat-device-store";
import {
  auditEpisodeCinematographyAndEyeFlow,
  autoOptimizeEpisodeCinematography,
  computeCutVisualSaliencyMetrics,
} from "./story-cinematography-saliency-director";
import { storyImageTrashRepository } from "./story-image-trash-storage";
import { buildStandaloneStoryPitchReaderHtml } from "./story-interactive-pitch-html-exporter";
import { encodeRgbaPixelsToPngDataUrl } from "./story-local-conti-rasterizer";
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
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function buildSubjectHotspotPng(w: number, h: number, hotXNorm: number, hotYNorm: number): string {
  const rgba = new Uint8Array(w * h * 4);
  const cx = hotXNorm * w;
  const cy = hotYNorm * h;
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const p = (y * w + x) * 4;
      const inSubject = Math.hypot(x - cx, y - cy) <= 9;
      rgba[p] = inSubject ? 220 : 242;
      rgba[p + 1] = inSubject ? 48 : 244;
      rgba[p + 2] = inSubject ? 64 : 248;
      rgba[p + 3] = 255;
    }
  }
  return encodeRgbaPixelsToPngDataUrl(w, h, rgba);
}

describe("스토리 아틀리에 2D 시각 현저성(Saliency) 시선 동선 디렉터 & 오프라인 HTML5 피칭 리더 검증", () => {
  it("1) 2D Sobel + 색차 Saliency 커널이 실제 피사체 초점 좌표와 말풍선 상단 가림을 정밀 탐지하고, 1클릭 자동 연출 보정이 정체 구도·간섭을 해소한다", () => {
    const baseDoc = createPlotrDocumentFromTemplate("proj-saliency-director", "rofan");
    const leftTopHotPng = buildSubjectHotspotPng(72, 96, 0.25, 0.14);
    const rightMidHotPng = buildSubjectHotspotPng(72, 96, 0.78, 0.52);

    const cutLeftTop = {
      ...baseDoc.cuts[0]!,
      bubblesApplied: true,
      framingPreset: "closeup" as const,
      panelHeightWeight: 1.0,
      generatedImage: {
        origin: "rendered" as const,
        dataUrl: leftTopHotPng,
        width: 72,
        height: 96,
        model: "test-hotspot",
        prompt: "hotspot",
        createdAtIso: new Date().toISOString(),
        inputFingerprint: "fp-hot-1",
      },
    };
    const cutRightMid = {
      ...baseDoc.cuts[1]!,
      bubblesApplied: true,
      framingPreset: "bust" as const,
      generatedImage: {
        origin: "rendered" as const,
        dataUrl: rightMidHotPng,
        width: 72,
        height: 96,
        model: "test-hotspot",
        prompt: "hotspot",
        createdAtIso: new Date().toISOString(),
        inputFingerprint: "fp-hot-2",
      },
    };

    const diagLeftTop = computeCutVisualSaliencyMetrics(baseDoc, cutLeftTop, 0);
    const diagRightMid = computeCutVisualSaliencyMetrics(baseDoc, cutRightMid, 1);
    expect(diagLeftTop.focalX).toBeLessThan(0.36);
    expect(diagLeftTop.focalY).toBeLessThan(0.26);
    expect(diagLeftTop.hasBubbleFaceCollision).toBe(true);
    expect(diagRightMid.focalX).toBeGreaterThan(0.66);
    expect(diagRightMid.hasBubbleFaceCollision).toBe(false);

    // 전 컷을 동일 closeup + 말풍선 적용 + 무대화 지그재그 배치로 강제해 정체·간섭·급변을 유발한 뒤 1클릭 최적화 검증
    const stagnantDoc = {
      ...baseDoc,
      cuts: baseDoc.cuts.map((c, idx) => ({
        ...c,
        framingPreset: "closeup" as const,
        cameraShot: "익스트림 클로즈업 85mm",
        bubblesApplied: true,
        panelHeightWeight: 0.95,
        tensionScore: 48 + idx * 8,
        dialogues: idx >= 1 ? [] : c.dialogues,
        cameraSide: (idx % 2 === 0 ? "left" : "right") as "left" | "right",
      })),
    };

    const optimized = autoOptimizeEpisodeCinematography(stagnantDoc);
    expect(optimized.beforeReport.stagnantFramingCutIds.length).toBeGreaterThanOrEqual(1);
    expect(optimized.adjustedCutCount).toBeGreaterThanOrEqual(2);
    expect(optimized.afterReport.stagnantFramingCutIds.length).toBe(0);
    expect(optimized.afterReport.bubbleCollisionCutIds.length).toBe(0);
    expect(optimized.afterReport.cinematographyScore).toBeGreaterThan(
      optimized.beforeReport.cinematographyScore,
    );
    expect(optimized.afterReport.eyeFlowSvgPathD).toContain("C ");
  });

  it("2) 오프라인 피칭 & 375px 모바일 리더 HTML5 내보내기가 내장 이미지와 라디오 탭 뷰를 포함하며 스크립트 인젝션(XSS)을 100% 이스케이프한다", () => {
    const baseDoc = createPlotrDocumentFromTemplate("proj-html-pitch", "thriller");
    const maliciousDoc = {
      ...baseDoc,
      title: '위험한 제목 <script>alert("xss")</script>',
      cuts: baseDoc.cuts.map((c, idx) =>
        idx === 0
          ? {
              ...c,
              actionSummary: '지문 <img src=x onerror=alert(1)> 테스트',
            }
          : c,
      ),
    };

    const html = buildStandaloneStoryPitchReaderHtml(maliciousDoc);
    expect(html).toContain("<!DOCTYPE html>");
    expect(html).toContain("375px 모바일 세로 스크롤 리더");
    expect(html).toContain("감독용 컷 디렉션 시트");
    expect(html).toContain("data:image/png;base64,");
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("<img src=x onerror=alert(1)>");
    expect(html).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
  });

  it("3) 워크벤치 실마운트 E2E에서 시선 동선 S-커브 레이더·카메라 변주 자동 보정·피칭 HTML5 내보내기가 동작하고 가드레일을 준수한다", async () => {
    vi.spyOn(storyImageTrashRepository, "archiveBeforeChange").mockResolvedValue({
      entries: [],
      expiredCount: 0,
      cleanupPending: false,
    });

    render(
      <MemoryRouter>
        <PlotrStoryAtelierWorkbench projectId="proj-round5-e2e" />
      </MemoryRouter>,
    );
    await waitFor(() => expect(screen.getByTestId("story-save-state").getAttribute("data-state")).toBe("saved"));

    fireEvent.click(screen.getByTestId("plotr-template-rofan"));
    await screen.findByTestId("plotr-cut-strip-list");
    await waitFor(() => expect(screen.getByTestId("plotr-template-rofan").closest("fieldset")?.disabled).toBe(false));

    expect(screen.getByTestId("story-cinematography-score-badge").textContent).toContain("시선·구도");
    expect(screen.getByTestId("story-eyeflow-trajectory-svg")).toBeTruthy();

    fireEvent.click(screen.getByTestId("story-auto-optimize-cinematography-btn"));
    await waitFor(() => expect(screen.getByTestId("plotr-status-notice").textContent).toContain("시선 유도 동선"));

    fireEvent.click(screen.getByTestId("story-export-pitch-reader-html-btn"));

    const reportAfter = auditEpisodeCinematographyAndEyeFlow(
      createPlotrDocumentFromTemplate("proj-audit-check", "campus-romance"),
    );
    expect(reportAfter.cutDiagnostics.length).toBeGreaterThanOrEqual(4);

    for (const file of [
      "story-cinematography-saliency-director.ts",
      "story-interactive-pitch-html-exporter.ts",
      "StorySceneVisualPromptCard.tsx",
    ]) {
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
