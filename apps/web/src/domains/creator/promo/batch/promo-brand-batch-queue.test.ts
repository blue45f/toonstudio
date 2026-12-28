import { unzipSync } from "fflate";
import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_DEMO_CUTS_PANELS,
  exportCutsMovingWebtoon,
} from "../../browser-creation-tools/webcodecs-cuts-exporter";
import { emptyPromoProject, type PromoProject } from "../promo-model";
import * as promoFrameExport from "../promo-frame-export";
import {
  applyBrandAndLocaleToPromoProject,
  buildPromoBrandBatchZipBytes,
  createPromoSceneSlideFrameFactory,
  loadBrandBatchOptions,
  planPromoBrandBatchJobs,
  projectDefaultBrandOption,
  PROMO_BRAND_BATCH_HONEST_NOTICE_KO,
  PROMO_BRAND_BATCH_MAX_JOBS,
  runPromoBrandBatchQueue,
  type PromoBrandBatchBrandOption,
} from "./promo-brand-batch-queue";

import type { BrandKit } from "../../workspace/brand-kit";
import type { StudioNamedPalette } from "../../color/palette-library";
import type { PromoTranslationBundle } from "../promo-translation-drafts";

const PNG = "data:image/png;base64,aGVsbG8=";

function sampleProject(): PromoProject {
  return {
    ...emptyPromoProject(),
    title: "새벽의 골목",
    synopsis: "비가 그친 뒤 시작되는 이야기",
    cta: "지금 첫 화 보기",
    seconds: 15,
    panels: [
      { id: "cut-1", src: PNG, description: "골목 전경", caption: "안녕", motion: "push-in", fit: "contain", weight: 1 },
      { id: "cut-2", src: PNG, description: "인물 클로즈업", caption: "또 보자", motion: "impact", fit: "contain", weight: 1 },
    ],
  };
}

function brandOption(id: string, name: string, color = "#1e40af"): PromoBrandBatchBrandOption {
  return {
    id,
    name,
    brandColor: color,
    headingFont: "Pretendard, sans-serif",
    bodyFont: "Pretendard, sans-serif",
    paletteColors: [color],
    logo: { dataUrl: PNG, width: 16, height: 16 },
    sourceKind: "brand-kit",
  };
}

function translationBundle(): PromoTranslationBundle {
  return {
    documentId: "doc-1",
    revision: 1,
    rows: [
      { pageId: "p1", elementId: "e1", source: "안녕" },
      { pageId: "p1", elementId: "e2", source: "또 보자" },
    ],
    drafts: [
      { id: "d1", pageId: "p1", elementId: "e1", source: "안녕", locale: "en", text: "Hello", approved: true, updatedAt: "2026-12-28T00:00:00Z" },
      { id: "d2", pageId: "p1", elementId: "e2", source: "또 보자", locale: "en", text: "See you", approved: true, updatedAt: "2026-12-28T00:00:00Z" },
    ],
  };
}

describe("promo-brand-batch-queue", () => {
  it("SQLite 브랜드 킷과 팔레트를 읽기 전용으로 조합하고 팔레트 오류 시 기본 색 경고로 퇴각한다", async () => {
    const kit: BrandKit = {
      id: "kit-a",
      name: "아침 브랜드",
      createdAt: 100,
      updatedAt: 200,
      paletteId: "pal-1",
      headingFont: "Pretendard, sans-serif",
      bodyFont: "Pretendard, sans-serif",
      logo: { dataUrl: PNG, width: 32, height: 32 },
    };
    const palette: StudioNamedPalette = {
      id: "pal-1",
      name: "메인 색",
      createdAt: 100,
      updatedAt: 200,
      colors: ["#0f766e", "#f8fafc"],
    };
    const loaded = await loadBrandBatchOptions({
      brandKitRepo: { list: vi.fn(async () => [kit]) },
      paletteRepo: { list: vi.fn(async () => [palette]) },
    });
    expect(loaded.warningKo).toBeNull();
    expect(loaded.brands[0]).toMatchObject({ id: "kit-a", brandColor: "#0f766e", sourceKind: "brand-kit" });

    const degraded = await loadBrandBatchOptions({
      brandKitRepo: { list: vi.fn(async () => [kit]) },
      paletteRepo: { list: vi.fn(async () => { throw new Error("corrupt"); }) },
    });
    expect(degraded.warningKo).toBeTruthy();
    expect(degraded.brands[0]?.brandColor).toBeNull();
  });

  it("1회 최대 12건 상한을 강제하고 한글 브랜드 이름 충돌 없이 안전한 ASCII 슬러그를 생성한다", () => {
    const brands = [brandOption("k1", "웹툰 스튜디오"), brandOption("k2", "웹툰 스튜디오")];
    const planned = planPromoBrandBatchJobs({ brands, locales: ["ko", "en"], ratios: ["9:16", "1:1", "16:9"] });
    expect(planned).toHaveLength(12);
    expect(new Set(planned.map((job) => job.slug)).size).toBe(12);
    expect(planned.every((job) => /^[a-z0-9-]+$/u.test(job.slug))).toBe(true);
    expect(planned.find((job) => job.ratio === "16:9")).toMatchObject({ width: 1920, height: 1080 });

    expect(() =>
      planPromoBrandBatchJobs({
        brands: [brandOption("k1", "A"), brandOption("k2", "B"), brandOption("k3", "C")],
        locales: ["ko", "en"],
        ratios: ["9:16", "1:1", "16:9"],
      }),
    ).toThrow(new RegExp(`${PROMO_BRAND_BATCH_MAX_JOBS}건`));
  });

  it("브랜드 오버레이와 로케일 번들을 결정적으로 반영하고 미제공 로케일은 경고한다", () => {
    const project = sampleProject();
    const applied = applyBrandAndLocaleToPromoProject(project, brandOption("k1", "블루 출판", "#1d4ed8"), "en", {
      translationBundle: translationBundle(),
    });
    expect(applied.project.presentation?.brandColor).toBe("#1d4ed8");
    expect(applied.project.presentation?.brandText).toBe("블루 출판");
    expect(applied.project.panels[0]?.caption).toBe("Hello");
    expect(applied.warnings).toHaveLength(0);

    const missing = applyBrandAndLocaleToPromoProject(project, projectDefaultBrandOption(project), "ja");
    expect(missing.warnings[0]).toContain("ja");
  });

  it("동시성 1 순차 실행을 보장하고, 일부 실패 시에도 완료 항목을 보존해 부분 성공 ZIP을 생성한다", async () => {
    const project = sampleProject();
    const jobs = planPromoBrandBatchJobs({
      brands: [brandOption("k1", "Alpha"), brandOption("k2", "Beta")],
      locales: ["ko"],
      ratios: ["9:16"],
    });
    let active = 0;
    let peakActive = 0;
    const result = await runPromoBrandBatchQueue(jobs, project, {
      encodeJob: async ({ job, localizedProject, onProgress }) => {
        active += 1;
        peakActive = Math.max(peakActive, active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        onProgress(50);
        if (job.brand.id === "k1") {
          active -= 1;
          throw new Error("모의 인코딩 실패");
        }
        active -= 1;
        return {
          backend: "storyboard-json-fallback",
          codecString: null,
          mimeType: "application/json",
          encodedFrames: 6,
          totalBytes: 100,
          projectJson: JSON.stringify(localizedProject),
          srt: "1\n00:00:00,000 --> 00:00:02,000\n안녕\n",
          vtt: "WEBVTT\n",
          storyboardJson: "{}",
          brandOverlayJson: JSON.stringify({ brandId: job.brand.id }),
          warnings: [],
          summaryKo: "완료",
        };
      },
    });
    expect(peakActive).toBe(1);
    expect(result.map((job) => job.status)).toEqual(["failed", "done"]);

    const packed = await buildPromoBrandBatchZipBytes(result, {
      rightsGateInput: { mode: "commercial", assets: [] },
      enforceRightsGate: true,
    });
    expect(packed.doneCount).toBe(1);
    expect(packed.failedCount).toBe(1);
    const unzipped = unzipSync(packed.zipBytes);
    const manifest = JSON.parse(new TextDecoder().decode(unzipped["batch-manifest.json"])) as {
      counts: { done: number; failed: number };
      honestNoticeKo: string;
    };
    expect(manifest.counts).toMatchObject({ done: 1, failed: 1 });
    expect(manifest.honestNoticeKo).toBe(PROMO_BRAND_BATCH_HONEST_NOTICE_KO);
    expect(unzipped[`jobs/${jobs[1]!.slug}/project.json`]).toBeTruthy();
    expect(unzipped[`jobs/${jobs[0]!.slug}/project.json`]).toBeUndefined();
  });

  it("실패 항목 단독 재시도와 AbortSignal 즉시 중단을 지원한다", async () => {
    const project = sampleProject();
    const planned = planPromoBrandBatchJobs({
      brands: [brandOption("k1", "Alpha"), brandOption("k2", "Beta"), brandOption("k3", "Gamma")],
      locales: ["ko"],
      ratios: ["9:16"],
    });
    const controller = new AbortController();
    const aborted = await runPromoBrandBatchQueue(planned, project, {
      signal: controller.signal,
      encodeJob: async ({ job, localizedProject }) => {
        if (job.brand.id === "k2") {
          controller.abort();
          throw new DOMException("중단", "AbortError");
        }
        return {
          backend: "storyboard-json-fallback",
          codecString: null,
          mimeType: "application/json",
          encodedFrames: 3,
          totalBytes: 10,
          projectJson: JSON.stringify(localizedProject),
          srt: "",
          vtt: "WEBVTT\n",
          storyboardJson: "{}",
          brandOverlayJson: "{}",
          warnings: [],
          summaryKo: "ok",
        };
      },
    });
    expect(aborted.map((job) => job.status)).toEqual(["done", "cancelled", "cancelled"]);

    const retried = await runPromoBrandBatchQueue(aborted, project, {
      onlyJobIds: new Set([planned[1]!.id]),
      encodeJob: async ({ localizedProject }) => ({
        backend: "storyboard-json-fallback",
        codecString: null,
        mimeType: "application/json",
        encodedFrames: 3,
        totalBytes: 10,
        projectJson: JSON.stringify(localizedProject),
        srt: "",
        vtt: "WEBVTT\n",
        storyboardJson: "{}",
        brandOverlayJson: "{}",
        warnings: [],
        summaryKo: "ok",
      }),
    });
    expect(retried.map((job) => job.status)).toEqual(["done", "done", "cancelled"]);
    expect(retried[0]?.attempts).toBe(1);
    expect(retried[1]?.attempts).toBe(2);
  });

  it("WebCodecs 미지원 환경에서 기본 실행하면 SRT·VTT·스토리보드 JSON 폴백 패키지로 완료된다", async () => {
    const project = sampleProject();
    const jobs = planPromoBrandBatchJobs({
      brands: [brandOption("k1", "FallbackBrand")],
      locales: ["ko"],
      ratios: ["9:16"],
    });
    const out = await runPromoBrandBatchQueue(jobs, project, { maxSimulatedFrames: 2 });
    expect(out[0]?.status).toBe("done");
    expect(["webcodecs", "mediarecorder-fallback", "storyboard-json-fallback"]).toContain(out[0]?.result?.backend);
    expect(out[0]?.result?.srt).toContain("안녕");
  });

  it("WebCodecs가 활성화된 환경에서는 씬 슬라이드 캔버스에서 VideoFrame을 만들고 finally에서 close()를 보장한다", async () => {
    const project = sampleProject();
    const createdFrames: Array<{ readonly closedCount: number; readonly timestamp: number }> = [];
    const encodedFrames: unknown[] = [];

    const origDocument = globalThis.document;
    const origVideoFrame = (globalThis as Record<string, unknown>).VideoFrame;
    const origVideoEncoder = (globalThis as Record<string, unknown>).VideoEncoder;

    const fakeCtx = {
      save: vi.fn(),
      restore: vi.fn(),
      createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      fillRect: vi.fn(),
      fillText: vi.fn(),
      measureText: vi.fn(() => ({ width: 20 })),
      beginPath: vi.fn(),
      rect: vi.fn(),
      clip: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      drawImage: vi.fn(),
      getContextAttributes: vi.fn(() => ({ alpha: false })),
      fillStyle: "",
      strokeStyle: "",
      font: "",
      textAlign: "center",
      textBaseline: "middle",
      shadowColor: "",
      shadowBlur: 0,
      shadowOffsetX: 0,
      shadowOffsetY: 0,
      globalAlpha: 1,
      lineWidth: 1,
      direction: "ltr",
      canvas: null as unknown,
    };
    const fakeCanvas = {
      width: 0,
      height: 0,
      getContext: vi.fn(() => fakeCtx),
    };
    fakeCtx.canvas = fakeCanvas;

    class MockVideoFrame {
      readonly source: unknown;
      readonly timestamp: number;
      closedCount = 0;
      constructor(source: unknown, init: { readonly timestamp: number }) {
        this.source = source;
        this.timestamp = init.timestamp;
        createdFrames.push(this);
      }
      close() {
        this.closedCount += 1;
      }
    }

    class MockVideoEncoder {
      static async isConfigSupported() {
        return { supported: true };
      }
      private readonly outputCb: (chunk: { readonly byteLength: number }) => void;
      constructor(init: { readonly output: (chunk: { readonly byteLength: number }) => void }) {
        this.outputCb = init.output;
      }
      configure() { /* no-op */ }
      encode(frame: unknown) {
        encodedFrames.push(frame);
        this.outputCb({ byteLength: 512 });
      }
      async flush() { /* no-op */ }
      close() { /* no-op */ }
    }

    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: { createElement: vi.fn(() => fakeCanvas) },
    });
    Object.defineProperty(globalThis, "VideoFrame", { configurable: true, value: MockVideoFrame });
    Object.defineProperty(globalThis, "VideoEncoder", { configurable: true, value: MockVideoEncoder });

    try {
      const fakeVideoBytes = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3]);
      const renderWebCodecsVideo = vi.fn(
        async (
          _proj: PromoProject,
          _job: unknown,
          _signal: AbortSignal,
          onProgress: (ratio: number) => void,
        ) => {
          onProgress(0.5);
          onProgress(1);
          return new Blob([fakeVideoBytes], { type: "video/webm" });
        },
      );
      const jobs = planPromoBrandBatchJobs({
        brands: [brandOption("k1", "WebCodecsBrand")],
        locales: ["ko"],
        ratios: ["9:16"],
      });
      const out = await runPromoBrandBatchQueue(jobs, project, {
        maxSimulatedFrames: 3,
        renderWebCodecsVideo,
      });
      expect(out[0]?.status).toBe("done");
      expect(out[0]?.result?.backend).toBe("webcodecs");
      expect(out[0]?.result?.videoExtension).toBe("webm");
      expect(out[0]?.result?.mimeType).toBe("video/webm");
      expect(out[0]?.result?.videoBytes).toEqual(fakeVideoBytes);
      expect(out[0]?.result?.totalBytes).toBe(fakeVideoBytes.byteLength);
      expect(out[0]?.result?.summaryKo).toBe("WebCodecs로 WEBM 영상을 저장했어요.");
      expect(renderWebCodecsVideo).toHaveBeenCalledTimes(1);
      expect(createdFrames).toHaveLength(3);
      expect(encodedFrames).toHaveLength(3);
      expect(encodedFrames.every((frame) => frame instanceof MockVideoFrame)).toBe(true);
      expect(createdFrames.every((frame) => frame.closedCount === 1)).toBe(true);
      expect(fakeCtx.fillRect).toHaveBeenCalled();
      expect(fakeCanvas.width).toBe(0);
      expect(fakeCanvas.height).toBe(0);

      const packed = await buildPromoBrandBatchZipBytes(out);
      const unzipped = unzipSync(packed.zipBytes);
      expect(unzipped[`jobs/${jobs[0]!.slug}/video.webm`]).toEqual(fakeVideoBytes);

      // 직접 팩토리를 호출하고 호출자가 close를 생략해도 dispose()가 close()를 1회 보장한다.
      const before = createdFrames.length;
      const factory = await createPromoSceneSlideFrameFactory({
        project,
        width: 360,
        height: 640,
        sampleFrameCount: 2,
        signal: new AbortController().signal,
      });
      const unclosed = factory.createFrame(0, 0);
      expect(unclosed).toBeInstanceOf(MockVideoFrame);
      factory.dispose();
      expect(createdFrames[before]?.closedCount).toBe(1);
    } finally {
      Object.defineProperty(globalThis, "document", { configurable: true, value: origDocument });
      if (origVideoFrame === undefined) Reflect.deleteProperty(globalThis, "VideoFrame");
      else Object.defineProperty(globalThis, "VideoFrame", { configurable: true, value: origVideoFrame });
      if (origVideoEncoder === undefined) Reflect.deleteProperty(globalThis, "VideoEncoder");
      else Object.defineProperty(globalThis, "VideoEncoder", { configurable: true, value: origVideoEncoder });
    }
  });

  it("WebCodecs 영상 렌더링이 null을 돌려주거나 실패하면 스토리보드 JSON 폴백과 정직한 요약을 기록하고 AbortError는 중단한다", async () => {
    const project = sampleProject();
    const origVideoEncoder = (globalThis as Record<string, unknown>).VideoEncoder;

    class MockVideoEncoder {
      static async isConfigSupported() {
        return { supported: true };
      }
      private readonly outputCb: (chunk: { readonly byteLength: number }) => void;
      constructor(init: { readonly output: (chunk: { readonly byteLength: number }) => void }) {
        this.outputCb = init.output;
      }
      configure() { /* no-op */ }
      encode() {
        this.outputCb({ byteLength: 256 });
      }
      async flush() { /* no-op */ }
      close() { /* no-op */ }
    }

    Object.defineProperty(globalThis, "VideoEncoder", { configurable: true, value: MockVideoEncoder });

    try {
      const jobs = planPromoBrandBatchJobs({
        brands: [brandOption("k1", "NullFallbackBrand")],
        locales: ["ko"],
        ratios: ["9:16"],
      });

      const nullOut = await runPromoBrandBatchQueue(jobs, project, {
        maxSimulatedFrames: 2,
        renderWebCodecsVideo: vi.fn(async () => null),
      });
      expect(nullOut[0]?.status).toBe("done");
      expect(nullOut[0]?.result?.backend).toBe("storyboard-json-fallback");
      expect(nullOut[0]?.result?.mimeType).toBe("application/json");
      expect(nullOut[0]?.result?.videoBytes).toBeUndefined();
      expect(nullOut[0]?.result?.warnings.length).toBeGreaterThan(0);
      expect(nullOut[0]?.result?.summaryKo).not.toContain("영상 준비 완료");
      expect(nullOut[0]?.result?.summaryKo).toBe("SRT·VTT·스토리보드 JSON 폴백 패키지로 저장했어요.");

      const errorOut = await runPromoBrandBatchQueue(jobs, project, {
        maxSimulatedFrames: 2,
        renderWebCodecsVideo: vi.fn(async () => {
          throw new Error("브라우저 인코더 초기화 실패");
        }),
      });
      expect(errorOut[0]?.status).toBe("done");
      expect(errorOut[0]?.result?.backend).toBe("storyboard-json-fallback");
      expect(errorOut[0]?.result?.warnings.some((w) => w.includes("브라우저 인코더 초기화 실패"))).toBe(true);
      expect(errorOut[0]?.result?.summaryKo).not.toContain("영상 준비 완료");

      const controller = new AbortController();
      const abortOut = await runPromoBrandBatchQueue(jobs, project, {
        signal: controller.signal,
        maxSimulatedFrames: 2,
        renderWebCodecsVideo: vi.fn(async () => {
          controller.abort();
          throw new DOMException("취소했어요.", "AbortError");
        }),
      });
      expect(abortOut[0]?.status).toBe("cancelled");
    } finally {
      if (origVideoEncoder === undefined) Reflect.deleteProperty(globalThis, "VideoEncoder");
      else Object.defineProperty(globalThis, "VideoEncoder", { configurable: true, value: origVideoEncoder });
    }
  });

  it("webcodecs-cuts-exporter는 encode 오류와 AbortSignal 취소 모두에서 encoder.close()를 정확히 1회 호출한다", async () => {
    let errorCloseCount = 0;
    let errorFrameCloseCount = 0;
    let errorEncodeCalls = 0;
    class FailingVideoEncoder {
      static async isConfigSupported() {
        return { supported: true };
      }
      configure() { /* no-op */ }
      encode() {
        errorEncodeCalls += 1;
        if (errorEncodeCalls === 2) {
          throw new Error("encode-failure");
        }
      }
      async flush() { /* no-op */ }
      close() {
        errorCloseCount += 1;
      }
    }

    await expect(
      exportCutsMovingWebtoon(
        DEFAULT_DEMO_CUTS_PANELS,
        { targetDurationSec: 15, preferredCodec: "h264" },
        {
          maxSimulatedFrames: 4,
          createFrame: () => ({
            close: () => {
              errorFrameCloseCount += 1;
            },
          }),
          env: {
            win: { VideoEncoder: FailingVideoEncoder } as unknown as NonNullable<
              Parameters<typeof exportCutsMovingWebtoon>[2]
            >["env"] extends infer E
              ? E extends { readonly win?: infer W }
                ? W
                : never
              : never,
          },
        },
      ),
    ).rejects.toThrow("encode-failure");
    expect(errorCloseCount).toBe(1);
    expect(errorFrameCloseCount).toBe(2);

    let abortCloseCount = 0;
    class AbortableVideoEncoder {
      static async isConfigSupported() {
        return { supported: true };
      }
      configure() { /* no-op */ }
      encode() { /* no-op */ }
      async flush() { /* no-op */ }
      close() {
        abortCloseCount += 1;
      }
    }

    const controller = new AbortController();
    await expect(
      exportCutsMovingWebtoon(
        DEFAULT_DEMO_CUTS_PANELS,
        { targetDurationSec: 15, preferredCodec: "h264" },
        {
          signal: controller.signal,
          maxSimulatedFrames: 4,
          onProgress: (p) => {
            if (p.encodedFrames === 1) {
              controller.abort();
            }
          },
          env: {
            win: { VideoEncoder: AbortableVideoEncoder } as unknown as NonNullable<
              Parameters<typeof exportCutsMovingWebtoon>[2]
            >["env"] extends infer E
              ? E extends { readonly win?: infer W }
                ? W
                : never
              : never,
          },
        },
      ),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(abortCloseCount).toBe(1);
  });

  it("기본 VP8 출력은 vp8, 외부 렌더러의 미확인 코덱은 null, 명시적 codecs는 그대로 기록한다", async () => {
    const project = sampleProject();
    const origDocument = globalThis.document;
    const origVideoFrame = (globalThis as Record<string, unknown>).VideoFrame;
    const origVideoEncoder = (globalThis as Record<string, unknown>).VideoEncoder;

    const fakeCtx = {
      save: vi.fn(), restore: vi.fn(), createLinearGradient: vi.fn(() => ({ addColorStop: vi.fn() })),
      fillRect: vi.fn(), fillText: vi.fn(), measureText: vi.fn(() => ({ width: 20 })),
      beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), moveTo: vi.fn(), lineTo: vi.fn(),
      stroke: vi.fn(), arc: vi.fn(), fill: vi.fn(), drawImage: vi.fn(),
      getContextAttributes: vi.fn(() => ({ alpha: false })),
      fillStyle: "", strokeStyle: "", font: "", textAlign: "center", textBaseline: "middle",
      shadowColor: "", shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0, globalAlpha: 1,
      lineWidth: 1, direction: "ltr", canvas: null as unknown,
    };
    const fakeCanvas = { width: 0, height: 0, getContext: vi.fn(() => fakeCtx) };
    fakeCtx.canvas = fakeCanvas;

    class SimpleVideoFrame {
      close() { /* no-op */ }
    }
    class SimpleVideoEncoder {
      static async isConfigSupported() { return { supported: true }; }
      private readonly outputCb: (chunk: { readonly byteLength: number }) => void;
      constructor(init: { readonly output: (chunk: { readonly byteLength: number }) => void }) {
        this.outputCb = init.output;
      }
      configure() { /* no-op */ }
      encode() { this.outputCb({ byteLength: 256 }); }
      async flush() { /* no-op */ }
      close() { /* no-op */ }
    }

    Object.defineProperty(globalThis, "document", {
      configurable: true,
      value: { hidden: false, createElement: vi.fn(() => fakeCanvas) },
    });
    Object.defineProperty(globalThis, "VideoFrame", { configurable: true, value: SimpleVideoFrame });
    Object.defineProperty(globalThis, "VideoEncoder", { configurable: true, value: SimpleVideoEncoder });

    try {
      const jobs = planPromoBrandBatchJobs({
        brands: [brandOption("k1", "CodecBrand")],
        locales: ["ko"],
        ratios: ["9:16"],
      });

      // 1) 외부 WebM 렌더러가 코덱을 명시하지 않으면 추측하지 않는다.
      const webmPlainOut = await runPromoBrandBatchQueue(jobs, project, {
        preferredCodec: "h264",
        maxSimulatedFrames: 1,
        renderWebCodecsVideo: async () => new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], { type: "video/webm" }),
      });
      expect(webmPlainOut[0]?.result?.backend).toBe("webcodecs");
      expect(webmPlainOut[0]?.result?.codecString).toBeNull();
      const packed = await buildPromoBrandBatchZipBytes(webmPlainOut);
      const unzipped = unzipSync(packed.zipBytes);
      const manifest = JSON.parse(new TextDecoder().decode(unzipped["batch-manifest.json"])) as {
        jobs: Array<{ codecString: string | null }>;
      };
      expect(manifest.jobs[0]?.codecString).toBeNull();

      const renderDefault = vi.spyOn(promoFrameExport, "exportPromoFrames").mockResolvedValue(
        new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], { type: "video/webm" }),
      );
      try {
        const defaultOut = await runPromoBrandBatchQueue(jobs, project, { preferredCodec: "h264", maxSimulatedFrames: 1 });
        expect(renderDefault).toHaveBeenCalledOnce();
        expect(defaultOut[0]?.result?.codecString).toBe("vp8");
      } finally {
        renderDefault.mockRestore();
      }

      // 2) 명시적 codecs="vp09.00.10.08" 보존
      const vp9Out = await runPromoBrandBatchQueue(jobs, project, {
        preferredCodec: "h264",
        maxSimulatedFrames: 1,
        renderWebCodecsVideo: async () =>
          new Blob([new Uint8Array([0x1a, 0x45, 0xdf, 0xa3])], { type: 'video/webm; codecs="vp09.00.10.08"' }),
      });
      expect(vp9Out[0]?.result?.codecString).toBe("vp09.00.10.08");

      // 3) 명시적 MP4 codecs="avc1.42e01e" 보존 (Blob.type 표준 소문자 정규화)
      const mp4Out = await runPromoBrandBatchQueue(jobs, project, {
        preferredCodec: "h264",
        maxSimulatedFrames: 1,
        renderWebCodecsVideo: async () =>
          new Blob([new Uint8Array([0x00, 0x00, 0x00, 0x18])], { type: 'video/mp4; codecs="avc1.42e01e"' }),
      });
      expect(mp4Out[0]?.result?.videoExtension).toBe("mp4");
      expect(mp4Out[0]?.result?.codecString).toBe("avc1.42e01e");
    } finally {
      Object.defineProperty(globalThis, "document", { configurable: true, value: origDocument });
      if (origVideoFrame === undefined) Reflect.deleteProperty(globalThis, "VideoFrame");
      else Object.defineProperty(globalThis, "VideoFrame", { configurable: true, value: origVideoFrame });
      if (origVideoEncoder === undefined) Reflect.deleteProperty(globalThis, "VideoEncoder");
      else Object.defineProperty(globalThis, "VideoEncoder", { configurable: true, value: origVideoEncoder });
    }
  });
});
