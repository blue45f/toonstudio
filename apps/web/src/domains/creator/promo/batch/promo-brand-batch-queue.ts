/**
 * 브랜드 키트 × 로케일 × 화면 비율 홍보 숏츠 일괄 제작 큐.
 * BrandKit(SQLite 읽기 전용) × 로케일 × 비율(9:16/1:1/16:9), 최대 12건, 동시성 1 순차 실행.
 * webcodecs-cuts-exporter 재사용 + MediaRecorder/SRT+JSON 폴백 + 부분 성공 ZIP(동적 fflate).
 */
import {
  exportCutsMovingWebtoon,
  negotiateWebCodecsVideoConfig,
  type CutsMotionPreset,
  type CutsPanelInput,
  type CutsPreferredCodec,
} from "../../browser-creation-tools/webcodecs-cuts-exporter";
import { getProductStudioPaletteSqliteRepository, type StudioPaletteSqliteRepository } from "../../color/palette-sqlite-repository";
import {
  assertExportRightsGateCleared,
  evaluateExportRightsGate,
  type ExportRightsGateInput,
  type ExportRightsGateResult,
} from "../../export/studio-export-rights-gate";
import { resolveBrandKitPalette, type BrandKitLogo } from "../../workspace/brand-kit";
import { getProductStudioBrandKitSqliteRepository, type StudioBrandKitSqliteRepository } from "../../workspace/brand-kit-sqlite-repository";
import { drawPromoFrame, loadPromoImages, releasePromoTextCache, type PromoImages } from "../promo-canvas";
import { exportPromoFrames } from "../promo-frame-export";
import { localizePromoProject, planPromoLocale } from "../promo-locale-batch";
import {
  PROMO_DEFAULT_PRESENTATION, PROMO_FPS, promoFrameCount, promoSrt, promoTimeline, promoVtt,
  type PromoMotion, type PromoProject, type PromoRatio,
} from "../promo-model";
import { createFallbackTextMeasurer, packPromoBatchZip } from "./promo-batch-zip";

import type { BubbleTextMeasurer } from "../../lettering/studio-bubble-text-fit";
import type { PromoTranslationBundle } from "../promo-translation-drafts";

export const PROMO_BRAND_BATCH_MAX_JOBS = 12;
export const PROMO_BRAND_BATCH_CONCURRENCY = 1;
export const PROMO_BRAND_BATCH_FILE_NAME = "toonstudio-promo-brand-batch.zip";
export const PROMO_BRAND_BATCH_HONEST_NOTICE_KO =
  "브라우저 로컬 순차 인코딩이에요. 클라우드 GPU 렌더 팜·서버 ffmpeg·전문가용 GPU NLE는 지원하지 않아요.";
export const PROMO_BRAND_BATCH_RATIOS = Object.freeze([
  { id: "9:16" as const, labelKo: "세로 9:16 (1080×1920)", width: 1080, height: 1920 },
  { id: "1:1" as const, labelKo: "정사각 1:1 (1080×1080)", width: 1080, height: 1080 },
  { id: "16:9" as const, labelKo: "가로 16:9 (1920×1080)", width: 1920, height: 1080 },
]);

const HEX_COLOR_RE = /^#[0-9a-f]{6}$/iu;
const DATA_URL_IMAGE_RE = /^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/u;

export type PromoBrandBatchStatus = "queued" | "encoding" | "done" | "failed" | "cancelled";
export type PromoBrandBatchBackend = "webcodecs" | "mediarecorder-fallback" | "storyboard-json-fallback";

export interface PromoBrandBatchBrandOption {
  readonly id: string;
  readonly name: string;
  readonly brandColor: string | null;
  readonly headingFont: string;
  readonly bodyFont: string;
  readonly paletteColors: readonly string[];
  readonly logo: BrandKitLogo | null;
  readonly sourceKind: "brand-kit" | "project-default";
}
export interface PromoBrandBatchJobResult {
  readonly backend: PromoBrandBatchBackend;
  readonly codecString: string | null;
  readonly mimeType: string;
  readonly encodedFrames: number;
  readonly totalBytes: number;
  readonly videoBytes?: Uint8Array;
  readonly videoExtension?: "webm" | "mp4";
  readonly projectJson: string;
  readonly srt: string;
  readonly vtt: string;
  readonly storyboardJson: string;
  readonly brandOverlayJson: string;
  readonly logoFile?: { readonly ext: "png" | "jpg" | "webp"; readonly bytes: Uint8Array };
  readonly warnings: readonly string[];
  readonly summaryKo: string;
}
export interface PromoBrandBatchJob {
  readonly id: string;
  readonly slug: string;
  readonly brand: PromoBrandBatchBrandOption;
  readonly locale: string;
  readonly ratio: PromoRatio;
  readonly width: number;
  readonly height: number;
  readonly status: PromoBrandBatchStatus;
  readonly progress: number;
  readonly attempts: number;
  readonly error?: string;
  readonly result?: PromoBrandBatchJobResult;
}
export type PromoBrandBatchEncodeHook = (context: {
  readonly job: PromoBrandBatchJob;
  readonly localizedProject: PromoProject;
  readonly signal: AbortSignal;
  readonly onProgress: (percent: number) => void;
}) => Promise<PromoBrandBatchJobResult>;

export interface PromoBrandBatchRunOptions {
  readonly signal?: AbortSignal;
  readonly onlyJobIds?: ReadonlySet<string>;
  readonly sourceLocale?: string;
  readonly translationBundle?: PromoTranslationBundle | null;
  readonly includeDrafts?: boolean;
  readonly includeStale?: boolean;
  readonly measurer?: BubbleTextMeasurer;
  readonly preferredCodec?: CutsPreferredCodec;
  readonly renderWebCodecsVideo?: (
    project: PromoProject,
    job: PromoBrandBatchJob,
    signal: AbortSignal,
    onProgress: (ratio: number) => void,
  ) => Promise<Blob | null>;
  readonly recordVideoFallback?: (project: PromoProject, signal: AbortSignal, onProgress: (ratio: number) => void) => Promise<Blob>;
  readonly maxSimulatedFrames?: number;
  readonly encodeJob?: PromoBrandBatchEncodeHook;
  readonly onUpdate?: (jobs: readonly PromoBrandBatchJob[]) => void;
}

const sanitizeSlug = (value: string, fallback: string) =>
  value.toLowerCase().replace(/[^a-z0-9]+/gu, "-").replace(/^-+|-+$/gu, "").slice(0, 24) || fallback;

function stableHashHex(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) hash = Math.imul(hash ^ value.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(16).padStart(8, "0");
}

const validHex = (value: string | null | undefined) =>
  typeof value === "string" && HEX_COLOR_RE.test(value) ? value.toLowerCase() : null;

function isAbortError(error: unknown): boolean {
  return typeof error === "object" && error !== null && "name" in error && (error as { readonly name?: unknown }).name === "AbortError";
}

function decodeLogoDataUrl(logo: BrandKitLogo | null): PromoBrandBatchJobResult["logoFile"] {
  const match = logo ? DATA_URL_IMAGE_RE.exec(logo.dataUrl) : null;
  if (!match?.[1] || !match[2]) return undefined;
  const binary = atob(match[2]);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return { ext: match[1] === "jpeg" ? "jpg" : match[1] === "webp" ? "webp" : "png", bytes };
}

function mapMotionPreset(motion: PromoMotion): CutsMotionPreset {
  if (motion === "pan-up" || motion === "pan-down") return "vertical-pan";
  if (motion === "impact" || motion === "impact-settle") return "dramatic-push";
  if (motion === "drift" || motion === "diagonal-reveal" || motion === "orbit" || motion === "arc-left" || motion === "arc-right") return "parallax-depth";
  if (motion === "still" || motion === "float" || motion === "breathing") return "gentle-breathe";
  return "ken-burns-zoom";
}

function toCutsPanels(project: PromoProject): CutsPanelInput[] {
  return promoTimeline(project).map((scene, index) => ({
    id: scene.panel.id,
    title: `컷 ${index + 1}`,
    durationSec: scene.duration / PROMO_FPS,
    motionPreset: mapMotionPreset(scene.panel.motion),
    parallaxDepth: scene.panel.foregroundSrc ? 0.85 : 0.4,
    ...(scene.panel.caption ? { caption: scene.panel.caption } : {}),
  }));
}

/** 현재 프로젝트 기본 설정을 브랜드 키트 대체 옵션으로 구성한다. */
export function projectDefaultBrandOption(project: PromoProject): PromoBrandBatchBrandOption {
  const presentation = { ...PROMO_DEFAULT_PRESENTATION, ...project.presentation };
  const color = validHex(presentation.brandColor);
  return {
    id: "project-default",
    name: presentation.brandText.trim() || "기본 프로젝트 브랜드",
    brandColor: color,
    headingFont: "Pretendard, sans-serif",
    bodyFont: "Pretendard, sans-serif",
    paletteColors: color ? [color] : [],
    logo: null,
    sourceKind: "project-default",
  };
}

/** SQLite 브랜드 킷·팔레트 저장소를 읽기 전용으로 조회한다. */
export async function loadBrandBatchOptions(options?: {
  readonly brandKitRepo?: Pick<StudioBrandKitSqliteRepository, "list">;
  readonly paletteRepo?: Pick<StudioPaletteSqliteRepository, "list">;
}): Promise<{ readonly brands: PromoBrandBatchBrandOption[]; readonly warningKo: string | null }> {
  const brandKitRepo = options?.brandKitRepo ?? getProductStudioBrandKitSqliteRepository();
  const paletteRepo = options?.paletteRepo ?? getProductStudioPaletteSqliteRepository();
  const kits = await brandKitRepo.list();
  let palettes: Awaited<ReturnType<StudioPaletteSqliteRepository["list"]>> = [];
  let warningKo: string | null = null;
  try { palettes = await paletteRepo.list(); } catch { warningKo = "저장된 팔레트 색상을 읽지 못해 브랜드 기본 색으로 진행해요."; }
  const brands = kits.map((kit): PromoBrandBatchBrandOption => {
    const paletteColors = (resolveBrandKitPalette(kit, palettes)?.colors ?? []).filter((hex) => HEX_COLOR_RE.test(hex)).slice(0, 6);
    return {
      id: kit.id, name: kit.name, brandColor: paletteColors[0] ?? null, headingFont: kit.headingFont,
      bodyFont: kit.bodyFont, paletteColors, logo: kit.logo, sourceKind: "brand-kit",
    };
  });
  return { brands, warningKo };
}

/** 브랜드 × 로케일 × 비율 조합을 만들고 1회 12건 상한을 검증한다. */
export function planPromoBrandBatchJobs(input: {
  readonly brands: readonly PromoBrandBatchBrandOption[];
  readonly locales: readonly string[];
  readonly ratios: readonly PromoRatio[];
  readonly maxJobs?: number;
}): PromoBrandBatchJob[] {
  const maxJobs = input.maxJobs ?? PROMO_BRAND_BATCH_MAX_JOBS;
  if (!input.brands.length) throw new Error("브랜드 키트를 하나 이상 골라 주세요.");
  if (!input.locales.length) throw new Error("로케일을 하나 이상 골라 주세요.");
  if (!input.ratios.length) throw new Error("화면 비율을 하나 이상 골라 주세요.");
  const total = input.brands.length * input.locales.length * input.ratios.length;
  if (total > maxJobs) {
    throw new Error(`브라우저 메모리 보호를 위해 한 번에 최대 ${maxJobs}건까지만 제작할 수 있어요(현재 ${total}건).`);
  }
  const ratioMap = new Map(PROMO_BRAND_BATCH_RATIOS.map((preset) => [preset.id, preset]));
  const usedSlugs = new Set<string>();
  const jobs: PromoBrandBatchJob[] = [];
  for (const brand of input.brands) {
    for (const locale of input.locales) {
      for (const ratio of input.ratios) {
        const preset = ratioMap.get(ratio);
        if (!preset) throw new Error(`지원하지 않는 화면 비율이에요: ${ratio}`);
        const baseSlug = `${sanitizeSlug(brand.name, "brand")}-${stableHashHex(brand.id).slice(0, 6)}-${sanitizeSlug(locale, "loc")}-${ratio.replace(":", "x")}`;
        let slug = baseSlug;
        for (let suffix = 2; usedSlugs.has(slug); suffix += 1) slug = `${baseSlug}-${suffix}`;
        usedSlugs.add(slug);
        jobs.push({
          id: `job-${stableHashHex(`${brand.id}\u0000${locale}\u0000${ratio}`)}`,
          slug, brand, locale, ratio, width: preset.width, height: preset.height,
          status: "queued", progress: 0, attempts: 0,
        });
      }
    }
  }
  return jobs;
}

/** 브랜드 키트 오버레이와 로케일 번들을 PromoProject에 결정적으로 반영한다. */
export function applyBrandAndLocaleToPromoProject(
  project: PromoProject,
  brand: PromoBrandBatchBrandOption,
  locale: string,
  options?: Pick<PromoBrandBatchRunOptions, "sourceLocale" | "translationBundle" | "includeDrafts" | "includeStale" | "measurer">,
): { readonly project: PromoProject; readonly warnings: readonly string[] } {
  const warnings: string[] = [];
  let working = project;
  if (locale !== (options?.sourceLocale ?? "ko")) {
    if (options?.translationBundle) {
      const plan = planPromoLocale(
        project,
        options.translationBundle,
        { locale, title: "", cta: "", policy: { includeDrafts: options.includeDrafts ?? false, includeStale: options.includeStale ?? false } },
        options.measurer ?? createFallbackTextMeasurer(),
      );
      working = localizePromoProject(project, plan).forJson;
      for (const warning of plan.warnings) if (warning.severity === "warning") warnings.push(warning.message);
    } else {
      warnings.push(`로케일(${locale}) 번역 초안이 없어 원문 자막을 그대로 유지했어요.`);
    }
  }
  const base = { ...PROMO_DEFAULT_PRESENTATION, ...working.presentation };
  const brandColor = validHex(brand.brandColor) ?? validHex(brand.paletteColors[0]) ?? validHex(base.brandColor) ?? PROMO_DEFAULT_PRESENTATION.brandColor;
  return {
    project: { ...working, presentation: { ...base, brandColor, brandText: brand.name.trim().slice(0, 50) || base.brandText } },
    warnings,
  };
}

interface VideoFrameConstructorLike {
  new (
    source: HTMLCanvasElement,
    init: { readonly timestamp: number; readonly duration?: number },
  ): { close(): void };
}

export interface PromoSceneSlideFrameFactory {
  readonly createFrame: (frameIndex: number, timestampUs: number) => { close(): void };
  readonly dispose: () => void;
}

/**
 * WebCodecs 인코딩 시 실제 씬 슬라이드를 캔버스에 렌더링해 VideoFrame을 생성한다.
 * VideoFrame·2D 캔버스가 없는 headless/jsdom 환경은 안전 폴백하며, 생성된 프레임은 dispose()에서 close()를 보장한다.
 */
export async function createPromoSceneSlideFrameFactory(params: {
  readonly project: PromoProject;
  readonly width: number;
  readonly height: number;
  readonly sampleFrameCount: number;
  readonly signal: AbortSignal;
}): Promise<PromoSceneSlideFrameFactory> {
  const VideoFrameCtor = (globalThis as { readonly VideoFrame?: VideoFrameConstructorLike }).VideoFrame;
  const canvas: HTMLCanvasElement | null =
    typeof document !== "undefined" && typeof document.createElement === "function"
      ? document.createElement("canvas")
      : null;
  let ctx: CanvasRenderingContext2D | null = null;
  if (canvas) {
    canvas.width = params.width;
    canvas.height = params.height;
    try {
      ctx = canvas.getContext("2d", { alpha: false });
    } catch {
      ctx = null;
    }
  }

  let images: PromoImages = new Map();
  if (ctx && typeof Image !== "undefined") {
    try {
      images = await loadPromoImages(params.project, params.signal);
    } catch (error) {
      if (params.signal.aborted || (error instanceof Error && error.name === "AbortError")) throw error;
      images = new Map();
    }
  }

  const totalTimelineFrames = Math.max(1, promoFrameCount(params.project));
  const sampleCount = Math.max(1, params.sampleFrameCount);
  const frameDurationUs = Math.round(1_000_000 / PROMO_FPS);
  const openFrames = new Set<() => void>();

  const createFrame = (frameIndex: number, timestampUs: number): { close(): void } => {
    if (ctx && canvas) {
      const mappedFrame =
        sampleCount <= 1
          ? 0
          : Math.min(
              totalTimelineFrames - 1,
              Math.round((frameIndex / (sampleCount - 1)) * (totalTimelineFrames - 1)),
            );
      drawPromoFrame(ctx, params.project, images, mappedFrame, params.width, params.height);
    }

    if (typeof VideoFrameCtor === "function" && canvas) {
      try {
        const frame = new VideoFrameCtor(canvas, {
          timestamp: timestampUs,
          duration: frameDurationUs,
        });
        let closed = false;
        const rawClose = frame.close.bind(frame);
        const closeOnce = () => {
          if (closed) return;
          closed = true;
          openFrames.delete(closeOnce);
          try {
            rawClose();
          } catch {
            // 이미 닫힌 프레임은 무시한다.
          }
        };
        openFrames.add(closeOnce);
        try {
          Object.defineProperty(frame, "close", {
            configurable: true,
            value: closeOnce,
          });
        } catch {
          // 비가변 플랫폼 객체라면 원본 close를 유지하고 dispose()에서 한 번 더 안전 정리한다.
        }
        return frame;
      } catch {
        // 테스트·헤드리스 환경에서 VideoFrame 생성이 불가하면 아래 안전 폴백을 사용한다.
      }
    }

    return { close: () => undefined };
  };

  const dispose = (): void => {
    for (const closeFrame of [...openFrames]) {
      closeFrame();
    }
    openFrames.clear();
    if (ctx) {
      releasePromoTextCache(ctx);
    }
    if (canvas) {
      canvas.width = 0;
      canvas.height = 0;
    }
  };

  return { createFrame, dispose };
}

function resolveMuxedWebCodecsCodecString(
  mimeType: string,
  usedDefaultPromoRenderer: boolean,
  negotiatedCodecString: string | null,
): string | null {
  const codecsMatch = /codecs\s*=\s*["']?([^"';,\s]+)/iu.exec(mimeType);
  if (codecsMatch?.[1]) {
    return codecsMatch[1];
  }
  if (usedDefaultPromoRenderer) {
    return "vp8";
  }
  if (
    mimeType.toLowerCase().includes("webm")
    && negotiatedCodecString
    && /^(?:avc1|hev1|hvc1)\b/iu.test(negotiatedCodecString)
  ) {
    return "vp8";
  }
  return negotiatedCodecString;
}

async function defaultEncodeBatchJob(
  job: PromoBrandBatchJob,
  localizedProject: PromoProject,
  warnings: readonly string[],
  signal: AbortSignal,
  onProgress: (percent: number) => void,
  options: PromoBrandBatchRunOptions,
): Promise<PromoBrandBatchJobResult> {
  const codec = options.preferredCodec ?? "h264";
  const negotiated = await negotiateWebCodecsVideoConfig({ width: job.width, height: job.height, fps: PROMO_FPS, preferredCodec: codec });
  const cutsPanels = toCutsPanels(localizedProject);
  const maxSimulatedFrames = options.maxSimulatedFrames ?? cutsPanels.length * 3;
  const frameFactory =
    negotiated.backend === "webcodecs"
      ? await createPromoSceneSlideFrameFactory({
          project: localizedProject,
          width: job.width,
          height: job.height,
          sampleFrameCount: maxSimulatedFrames,
          signal,
        })
      : null;
  let cutsResult;
  try {
    cutsResult = await exportCutsMovingWebtoon(
      cutsPanels,
      { targetDurationSec: localizedProject.seconds, width: job.width, height: job.height, fps: PROMO_FPS, preferredCodec: codec },
      {
        signal,
        maxSimulatedFrames,
        ...(frameFactory ? { createFrame: frameFactory.createFrame } : {}),
        onProgress: (p) =>
          onProgress(negotiated.backend === "webcodecs" ? Math.min(40, Math.round(p.percent * 0.4)) : Math.min(90, p.percent)),
      },
    );
  } finally {
    frameFactory?.dispose();
  }
  const jobWarnings = [...warnings];
  let backend: PromoBrandBatchBackend = "storyboard-json-fallback";
  let mimeType = "application/json";
  let resolvedWebCodecsCodec: string | null = null;
  let totalBytes = cutsResult.totalBytes;
  let videoBytes: Uint8Array | undefined;
  let videoExtension: "webm" | "mp4" | undefined;
  let summaryKo = "SRT·VTT·스토리보드 JSON 폴백 패키지로 저장했어요.";

  if (negotiated.backend === "webcodecs") {
    const renderWebCodecsVideo =
      options.renderWebCodecsVideo ??
      (async (p: PromoProject, j: PromoBrandBatchJob, s: AbortSignal, prog: (ratio: number) => void) => {
        if (typeof document === "undefined" || document.hidden) return null;
        return exportPromoFrames(p, {
          signal: s,
          onProgress: prog,
          shortSide: Math.min(j.width, j.height) >= 1080 ? 1080 : 720,
        });
      });
    try {
      const blob = await renderWebCodecsVideo(localizedProject, job, signal, (ratio) =>
        onProgress(Math.min(98, 40 + Math.round(Math.max(0, Math.min(1, ratio)) * 58))),
      );
      if (signal.aborted) {
        throw new DOMException("일괄 제작이 취소됐어요.", "AbortError");
      }
      if (blob && blob.size > 0) {
        videoBytes = new Uint8Array(await blob.arrayBuffer());
        videoExtension = blob.type.includes("mp4") ? "mp4" : "webm";
        mimeType = blob.type || "video/webm";
        resolvedWebCodecsCodec = resolveMuxedWebCodecsCodecString(
          mimeType,
          !options.renderWebCodecsVideo,
          cutsResult.codecString,
        );
        totalBytes = videoBytes.byteLength;
        backend = "webcodecs";
        summaryKo = `WebCodecs로 ${videoExtension.toUpperCase()} 영상을 저장했어요.`;
      } else {
        jobWarnings.push(
          typeof document !== "undefined" && document.hidden && !options.renderWebCodecsVideo
            ? "백그라운드 탭에서는 WebCodecs 영상 인코딩을 진행할 수 없어 SRT·VTT·스토리보드 JSON 폴백 패키지로 저장했어요."
            : "WebCodecs 영상 파일을 생성하지 못해 SRT·VTT·스토리보드 JSON 폴백 패키지로 저장했어요.",
        );
      }
    } catch (error) {
      if (signal.aborted || isAbortError(error)) throw error;
      jobWarnings.push(
        `WebCodecs 영상 인코딩에 실패해 SRT·VTT·스토리보드 JSON 폴백 패키지로 저장했어요: ${error instanceof Error ? error.message : "알 수 없는 오류"}`,
      );
    }
  } else if (negotiated.backend === "mediarecorder-fallback" && options.recordVideoFallback) {
    try {
      const blob = await options.recordVideoFallback(localizedProject, signal, (ratio) => onProgress(Math.min(98, Math.round(ratio * 100))));
      if (blob && blob.size > 0) {
        videoBytes = new Uint8Array(await blob.arrayBuffer());
        videoExtension = blob.type.includes("mp4") ? "mp4" : "webm";
        mimeType = blob.type || "video/webm";
        totalBytes = videoBytes.byteLength;
        backend = "mediarecorder-fallback";
        summaryKo = `브라우저 녹화 폴백(${videoExtension.toUpperCase()})으로 저장했어요.`;
      } else {
        jobWarnings.push("브라우저 영상 녹화 결과가 비어 있어 SRT·VTT·스토리보드 JSON으로 안전 퇴각했어요.");
      }
    } catch (error) {
      if (signal.aborted || isAbortError(error)) throw error;
      jobWarnings.push(`브라우저 영상 녹화에 실패해 SRT·VTT·스토리보드 JSON으로 안전 퇴각했어요: ${error instanceof Error ? error.message : "알 수 없는 오류"}`);
    }
  } else {
    jobWarnings.push("WebCodecs 인코더를 쓸 수 없는 환경이라 SRT·VTT·스토리보드 JSON 패키지를 함께 담았어요.");
  }
  const brandOverlayJson = JSON.stringify({
    brandId: job.brand.id, brandName: job.brand.name, sourceKind: job.brand.sourceKind,
    brandColor: localizedProject.presentation?.brandColor ?? null, paletteColors: job.brand.paletteColors,
    headingFont: job.brand.headingFont, bodyFont: job.brand.bodyFont, hasLogo: Boolean(job.brand.logo),
    locale: job.locale, ratio: job.ratio, resolution: { width: job.width, height: job.height },
  }, null, 2);
  const logoFile = decodeLogoDataUrl(job.brand.logo);
  onProgress(100);
  return {
    backend, codecString: backend === "webcodecs" ? resolvedWebCodecsCodec : null, mimeType, encodedFrames: cutsResult.encodedFrames, totalBytes,
    ...(videoBytes ? { videoBytes } : {}), ...(videoExtension ? { videoExtension } : {}),
    projectJson: JSON.stringify(localizedProject, null, 2), srt: promoSrt(localizedProject), vtt: promoVtt(localizedProject),
    storyboardJson: cutsResult.storyboardJson, brandOverlayJson, ...(logoFile ? { logoFile } : {}),
    warnings: jobWarnings, summaryKo,
  };
}

/** 동시성 1 순차 실행 큐. 실패 항목은 건너뛰고 완료 결과를 보존하며, AbortSignal 수신 시 즉시 중단한다. */
export async function runPromoBrandBatchQueue(
  initialJobs: readonly PromoBrandBatchJob[],
  project: PromoProject,
  options: PromoBrandBatchRunOptions = {},
): Promise<readonly PromoBrandBatchJob[]> {
  if (!project.panels.length) throw new Error("컷이 없어 일괄 제작할 수 없어요. 컷을 먼저 추가해 주세요.");
  if (initialJobs.length > PROMO_BRAND_BATCH_MAX_JOBS) throw new Error(`일괄 제작 큐는 최대 ${PROMO_BRAND_BATCH_MAX_JOBS}건까지만 실행할 수 있어요.`);
  const jobs: PromoBrandBatchJob[] = initialJobs.map((job) => ({ ...job }));
  const emit = () => options.onUpdate?.(jobs.map((job) => ({ ...job })));
  const controller = new AbortController();
  const forwardAbort = () => controller.abort();
  if (options.signal?.aborted) controller.abort();
  else options.signal?.addEventListener("abort", forwardAbort, { once: true });
  const cancelRest = (startIndex: number) => {
    for (let i = startIndex; i < jobs.length; i += 1) {
      const target = jobs[i];
      if (!target || target.status === "done" || (options.onlyJobIds && !options.onlyJobIds.has(target.id))) continue;
      jobs[i] = { ...target, status: "cancelled", progress: 0, error: "사용자 요청으로 중단했어요." };
    }
    emit();
  };
  try {
    for (let index = 0; index < jobs.length; index += 1) {
      const job = jobs[index];
      if (!job || (options.onlyJobIds && !options.onlyJobIds.has(job.id)) || (job.status === "done" && !options.onlyJobIds)) continue;
      if (controller.signal.aborted) { cancelRest(index); break; }
      const { project: localizedBase, warnings } = applyBrandAndLocaleToPromoProject(project, job.brand, job.locale, options);
      const localizedProject: PromoProject = { ...localizedBase, ratio: job.ratio };
      const encodingJob: PromoBrandBatchJob = { ...job, status: "encoding", progress: 0, attempts: job.attempts + 1, error: undefined };
      jobs[index] = encodingJob;
      emit();
      const onProgress = (percent: number) => { jobs[index] = { ...jobs[index]!, progress: Math.max(0, Math.min(100, Math.round(percent))) }; emit(); };
      try {
        const result = options.encodeJob
          ? await options.encodeJob({ job: encodingJob, localizedProject, signal: controller.signal, onProgress })
          : await defaultEncodeBatchJob(encodingJob, localizedProject, warnings, controller.signal, onProgress, options);
        if (controller.signal.aborted) { cancelRest(index); break; }
        jobs[index] = { ...jobs[index]!, status: "done", progress: 100, result, error: undefined };
        emit();
      } catch (error) {
        if (controller.signal.aborted || isAbortError(error)) { cancelRest(index); break; }
        jobs[index] = { ...jobs[index]!, status: "failed", progress: 0, error: error instanceof Error ? error.message : "인코딩 중 알 수 없는 오류가 발생했어요." };
        emit();
      }
    }
    return jobs;
  } finally {
    options.signal?.removeEventListener("abort", forwardAbort);
  }
}

/** 완료된 작업만 담아 부분 성공 ZIP 바이트를 만든다(동적 import("fflate")). */
export async function buildPromoBrandBatchZipBytes(
  jobs: readonly PromoBrandBatchJob[],
  options?: { readonly rightsGateInput?: ExportRightsGateInput; readonly enforceRightsGate?: boolean },
): Promise<{ readonly zipBytes: Uint8Array; readonly doneCount: number; readonly failedCount: number; readonly cancelledCount: number; readonly rightsGate: ExportRightsGateResult | null }> {
  const doneJobs = jobs.filter((job) => job.status === "done" && job.result);
  if (!doneJobs.length) throw new Error("저장할 완료 항목이 아직 없어요.");
  const rightsGate = options?.rightsGateInput
    ? (options.enforceRightsGate === false ? evaluateExportRightsGate(options.rightsGateInput) : assertExportRightsGateCleared(options.rightsGateInput))
    : null;
  const files: Record<string, string | Uint8Array> = {};
  for (const job of doneJobs) {
    const res = job.result!;
    const dir = `jobs/${job.slug}`;
    files[`${dir}/project.json`] = res.projectJson;
    files[`${dir}/captions.srt`] = res.srt;
    files[`${dir}/captions.vtt`] = res.vtt;
    files[`${dir}/storyboard.json`] = res.storyboardJson;
    files[`${dir}/brand-overlay.json`] = res.brandOverlayJson;
    if (res.logoFile) files[`${dir}/brand/logo.${res.logoFile.ext}`] = res.logoFile.bytes;
    if (res.videoBytes && res.videoExtension) files[`${dir}/video.${res.videoExtension}`] = res.videoBytes;
  }
  const failedCount = jobs.filter((job) => job.status === "failed").length;
  const cancelledCount = jobs.filter((job) => job.status === "cancelled").length;
  files["batch-manifest.json"] = JSON.stringify({
    schema: "toonstudio.promo-brand-batch", concurrency: PROMO_BRAND_BATCH_CONCURRENCY,
    maxJobs: PROMO_BRAND_BATCH_MAX_JOBS, honestNoticeKo: PROMO_BRAND_BATCH_HONEST_NOTICE_KO,
    counts: { total: jobs.length, done: doneJobs.length, failed: failedCount, cancelled: cancelledCount },
    jobs: jobs.map((job) => ({
      id: job.id, slug: job.slug, brandName: job.brand.name, brandSourceKind: job.brand.sourceKind,
      locale: job.locale, ratio: job.ratio, resolution: { width: job.width, height: job.height },
      status: job.status, attempts: job.attempts, backend: job.result?.backend ?? null,
      codecString: job.result?.codecString ?? null, warnings: job.result?.warnings ?? [],
      ...(job.error ? { error: job.error } : {}),
    })),
  }, null, 2);
  if (rightsGate) files["rights-manifest.json"] = JSON.stringify({ ...rightsGate, honestNoticeKo: PROMO_BRAND_BATCH_HONEST_NOTICE_KO }, null, 2);
  files["README.txt"] = [
    "ToonStudio 브랜드 키트 홍보 숏츠 일괄 제작 묶음", "", PROMO_BRAND_BATCH_HONEST_NOTICE_KO,
    `- 완료: ${doneJobs.length}건 / 실패: ${failedCount}건 / 취소: ${cancelledCount}건`,
    "- 실패하거나 취소된 항목을 제외하고 완료된 항목만 보존했어요.",
    ...(rightsGate && rightsGate.decision !== "allow" ? [`- 권리 안내: ${rightsGate.summaryKo}`] : []), "",
  ].join("\n");
  const { zipBytes } = await packPromoBatchZip(files, { overLimitMessage: "일괄 제작 묶음이 200MB를 넘어요. 항목 수를 줄여 나눠 저장해 주세요." });
  return { zipBytes, doneCount: doneJobs.length, failedCount, cancelledCount, rightsGate };
}
