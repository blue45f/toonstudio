/**
 * 모션 웹툰 내보내기 — GIF·MP4·WebM (+ 숏폼 화면비 프리셋·세이프존 자막 번인·오프라인 PCM/WAV·SRT/VTT·CSV·Rights BOM 번들).
 */

import { encodeGif, gifDelayCentiseconds, type GifEncoderFrame } from "../workspace/gif-encoder";
import {
  buildVideoEncoderConfig,
  defaultVideoEncoderProbe,
  isWebCodecsVideoExportSupported,
  selectStudioVideoCodec,
  STUDIO_WEBCODECS_CODECS,
  type StudioCodecProbeResult,
} from "../timeline/webcodecs-capability";
import { planConstantRateTimeline } from "../studio-webcodecs-timeline";
import {
  createDefaultWebCodecsYield,
  createWebCodecsVideoBlob,
  startWebCodecsVideoExport,
  type WebCodecsVideoExportDeps,
} from "../export/studio-webcodecs-video-export";
import {
  createWebCodecsMp4Blob,
  probeAvc1EncoderConfig,
  startWebCodecsMp4Export,
  type Avc1ProbeResult,
} from "../export/studio-webcodecs-mp4-export";
import {
  auditEpisodeProvenanceAndRights,
  serializeEpisodeRightsBomJson,
  type EpisodeProvenanceIssue,
} from "./episode-provenance-rights-audit";
import { resolveSafeSubtitleStyleForCut } from "./motion-balloon-aspect-collision";
import {
  DEFAULT_MOTION_ASPECT_RATIO,
  getMotionAspectRatioPreset,
  resolveMotionExportDimensions,
  type MotionAspectRatioId,
} from "./motion-webtoon-aspect-safezone";
import {
  motionAudioWavFileName,
  synthesizeMotionEpisodeAudio,
} from "./motion-webtoon-audio-bounce";
import {
  DEFAULT_CAPTION_STYLE,
  buildCaptionTrack,
  captionFileName,
  serializeCaptionsSrt,
  serializeCaptionsVtt,
  type CaptionLanguage,
  type CaptionStyle,
} from "./motion-webtoon-captions";
import {
  buildMotionEpisodeCueSheetCsv,
  motionCueSheetCsvFileName,
  type MotionScrollRigId,
  type MotionSyncPacingId,
} from "./motion-webtoon-cuesheet-csv";
import { computeTransitionOverlayState } from "./motion-webtoon-ducking-envelope";
import { sampleCameraTransform, type MotionTransformValues } from "./motion-webtoon-keyframes";
import {
  clampCutDuration,
  episodeDurationSeconds,
  type CutTransition,
  type MotionCut,
  type MotionEpisode,
} from "./motion-webtoon-model";
import {
  drawSubtitleBurnInOverlay,
  findActiveCaptionCueAtTime,
} from "./motion-webtoon-subtitle-burnin";

// ── 포맷 선택 (순수) ──────────────────────────────────────────────────

export type MotionExportFormat = "gif" | "mp4" | "webm";
export type MotionExportPipeline = "gif" | "webcodecs-avc" | "webcodecs-vp";

export const MOTION_EXPORT_FORMATS: readonly MotionExportFormat[] = ["mp4", "webm", "gif"];

export interface MotionExportCapabilities {
  readonly avc: boolean;
  readonly vp: boolean;
}

export interface MotionExportPlan {
  readonly requested: MotionExportFormat;
  readonly format: MotionExportFormat;
  readonly pipeline: MotionExportPipeline;
  readonly fellBack: boolean;
  readonly reasonKo: string;
  readonly reasonEn: string;
}

function plan(
  requested: MotionExportFormat,
  format: MotionExportFormat,
  pipeline: MotionExportPipeline,
  reasonKo: string,
  reasonEn: string,
): MotionExportPlan {
  return { requested, format, pipeline, fellBack: format !== requested, reasonKo, reasonEn };
}

export function resolveMotionExportPlan(
  requested: MotionExportFormat,
  caps: MotionExportCapabilities,
): MotionExportPlan {
  if (requested === "gif") {
    return plan(requested, "gif", "gif", "GIF는 모든 브라우저에서 만들 수 있어요.", "GIF can be encoded in any browser.");
  }
  if (requested === "mp4") {
    if (caps.avc) {
      return plan(requested, "mp4", "webcodecs-avc", "H.264 WebCodecs 인코더로 MP4를 만들어요.", "Encoding MP4 with the H.264 WebCodecs encoder.");
    }
    if (caps.vp) {
      return plan(requested, "webm", "webcodecs-vp", "이 브라우저에 H.264 인코더가 없어 WebM으로 대신 만들어요.", "This browser has no H.264 encoder, so WebM is used instead.");
    }
    return plan(requested, "gif", "gif", "이 브라우저에 영상 인코더가 없어 GIF로 대신 만들어요.", "This browser has no video encoder, so GIF is used instead.");
  }
  if (caps.vp) {
    return plan(requested, "webm", "webcodecs-vp", "WebCodecs 인코더로 WebM을 만들어요.", "Encoding WebM with the WebCodecs encoder.");
  }
  if (caps.avc) {
    return plan(requested, "mp4", "webcodecs-avc", "이 브라우저에 WebM 코덱 인코더가 없어 MP4로 대신 만들어요.", "This browser has no WebM codec encoder, so MP4 is used instead.");
  }
  return plan(requested, "gif", "gif", "이 브라우저에 영상 인코더가 없어 GIF로 대신 만들어요.", "This browser has no video encoder, so GIF is used instead.");
}

export function motionExportMimeType(format: MotionExportFormat): string {
  switch (format) {
    case "gif":
      return "image/gif";
    case "mp4":
      return "video/mp4";
    case "webm":
      return "video/webm";
  }
}

export function motionExportFileName(
  title: string,
  format: MotionExportFormat,
  aspectRatio?: MotionAspectRatioId,
): string {
  const safeBase = title.trim() || "toonstudio";
  if (aspectRatio && aspectRatio !== DEFAULT_MOTION_ASPECT_RATIO) {
    const { slug } = getMotionAspectRatioPreset(aspectRatio);
    return `${safeBase}-${slug}-motion.${format}`;
  }
  return `${safeBase}-motion.${format}`;
}

export function motionRightsBomFileName(
  title: string,
  aspectRatio?: MotionAspectRatioId,
): string {
  const safeBase = title.trim() || "toonstudio";
  if (aspectRatio && aspectRatio !== DEFAULT_MOTION_ASPECT_RATIO) {
    const { slug } = getMotionAspectRatioPreset(aspectRatio);
    return `${safeBase}-${slug}-rights-bom.json`;
  }
  return `${safeBase}-rights-bom.json`;
}

// ── 프레임 계획 (순수) ────────────────────────────────────────────────

export interface MotionExportFramePlan {
  readonly index: number;
  readonly atSeconds: number;
  readonly cutIndex: number;
  readonly cutLocalSeconds: number;
}

export interface MotionExportTimelinePlan {
  readonly frames: readonly MotionExportFramePlan[];
  readonly durationSeconds: number;
  readonly fps: number;
}

export function planMotionExportFrames(episode: MotionEpisode, fps: number): MotionExportTimelinePlan {
  const safeFps = Math.min(60, Math.max(1, Math.round(fps) || 24));
  const durations = episode.cuts.map((cut) => clampCutDuration(cut.direction.durationSeconds));
  const total = durations.reduce((sum, d) => sum + d, 0);
  const frameCount = Math.max(1, Math.round(total * safeFps));
  const frames: MotionExportFramePlan[] = [];
  for (let index = 0; index < frameCount; index += 1) {
    const atSeconds = index / safeFps;
    let cursor = 0;
    let cutIndex = durations.length - 1;
    let cutLocalSeconds = durations[durations.length - 1] ?? 0;
    for (let c = 0; c < durations.length; c += 1) {
      if (atSeconds < cursor + durations[c]! || c === durations.length - 1) {
        cutIndex = c;
        cutLocalSeconds = Math.min(atSeconds - cursor, durations[c]!);
        break;
      }
      cursor += durations[c]!;
    }
    frames.push({ index, atSeconds, cutIndex: Math.max(0, cutIndex), cutLocalSeconds: Math.max(0, cutLocalSeconds) });
  }
  return { frames, durationSeconds: total, fps: safeFps };
}

export function coverFitSize(
  imageWidth: number,
  imageHeight: number,
  frameWidth: number,
  frameHeight: number,
): { width: number; height: number } {
  if (!(imageWidth > 0) || !(imageHeight > 0)) return { width: frameWidth, height: frameHeight };
  const scale = Math.max(frameWidth / imageWidth, frameHeight / imageHeight);
  return { width: imageWidth * scale, height: imageHeight * scale };
}

// ── 프레임 그리기 ─────────────────────────────────────────────────────

export const MOTION_STAGE_BACKGROUND = "#0b0b10";

export interface MotionFrameImage {
  readonly source: CanvasImageSource;
  readonly width: number;
  readonly height: number;
}

export interface MotionFrameTransitionInput {
  readonly kind: CutTransition;
  readonly cutLocalSeconds: number;
}

export function drawMotionFrame(
  ctx: CanvasRenderingContext2D,
  image: MotionFrameImage | null,
  values: MotionTransformValues,
  frameWidth: number,
  frameHeight: number,
  transition?: MotionFrameTransitionInput,
): void {
  const overlay = transition
    ? computeTransitionOverlayState(transition.kind, transition.cutLocalSeconds)
    : null;
  ctx.fillStyle = MOTION_STAGE_BACKGROUND;
  ctx.fillRect(0, 0, frameWidth, frameHeight);
  if (!image) return;
  const fitted = coverFitSize(image.width, image.height, frameWidth, frameHeight);
  ctx.save();
  if (overlay && overlay.active && overlay.blurPx > 0) {
    ctx.filter = `blur(${overlay.blurPx}px)`;
  }
  ctx.translate(
    frameWidth / 2 + (values.x / 100) * frameWidth,
    frameHeight / 2 + (values.y / 100) * frameHeight,
  );
  ctx.rotate((values.rotationDeg * Math.PI) / 180);
  ctx.scale(values.scale, values.scale);
  ctx.globalAlpha = Math.min(1, Math.max(0, values.opacity));
  ctx.drawImage(image.source, -fitted.width / 2, -fitted.height / 2, fitted.width, fitted.height);
  if (overlay && overlay.active && overlay.blurPx > 0) {
    ctx.filter = "none";
  }
  ctx.restore();

  if (overlay && overlay.active && overlay.overlayAlpha > 0) {
    ctx.save();
    ctx.globalAlpha = overlay.overlayAlpha;
    ctx.fillStyle = overlay.overlayColor;
    const xOffset = overlay.wipeOffsetRatio * frameWidth;
    ctx.fillRect(xOffset, 0, frameWidth, frameHeight);
    ctx.restore();
  }
}

// ── 브라우저 실행 ─────────────────────────────────────────────────────

export interface MotionExportOptions {
  /** 별도 사용자 클릭으로 생성한 실제 대사 PCM. 내보내기는 유료 합성을 수행하지 않는다. */
  readonly dialogueAudio?: import("./motion-dialogue-wave").MotionDialoguePcm | null;
  /** 세션 메모리로 임포트한 Flow Music(Lyria 4) 커스텀 BGM PCM. 지정 시 덕킹 커브 아래에 자동 믹스한다. */
  readonly customBgmAudio?: import("./motion-webtoon-flow-music").MotionCustomBgmPcm | null;
  readonly format: MotionExportFormat;
  readonly fps?: number;
  /** 숏폼 타깃 플랫폼 화면비 프리셋(`9:16`·`3:4`·`1:1`). 생략 시 기본 `3:4`(`720×960`/GIF `480×640`). */
  readonly aspectRatio?: MotionAspectRatioId;
  readonly width?: number;
  readonly height?: number;
  /** true이면 회차 BGM·덕킹·효과음을 오프라인 합성해 MP4/WebM 오디오 트랙에 멀티플렉싱하고 마스터 .wav를 함께 생성한다. */
  readonly includeAudio?: boolean;
  /** true이면 회차 대사 자막을 오프스크린 비디오/GIF 프레임 위에 번인(Burn-in) 합성한다. */
  readonly burnInCaptions?: boolean;
  /** true이면 동반 .srt·.vtt 자막 사이드카 파일을 함께 생성한다. */
  readonly includeSubtitles?: boolean;
  /** true이면 컷별 시선 포커스·이징·오디오·화면비 규격을 담은 프로덕션 큐시트(.csv)를 함께 생성한다. */
  readonly includeCueSheetCsv?: boolean;
  /** true이면 납품 번들에 FNV-1a 무결성 해시가 포함된 Rights BOM(.json) 사이드카를 함께 생성한다. */
  readonly includeRightsBomJson?: boolean;
  /** true이면 상업 납품 전 레시피·권리 무결성 잠금을 강제 검증한다. */
  readonly enforceCommercialRightsLock?: boolean;
  /** 반증·예외 경계: 내부 스케치·무드보드 로컬 프리뷰일 때 상업 권리 잠금 차단을 우회하고 경고만 기록한다. */
  readonly allowUnverifiedPreviewExport?: boolean;
  readonly scrollRig?: MotionScrollRigId;
  readonly syncPacing?: MotionSyncPacingId;
  readonly captionStyle?: CaptionStyle;
  readonly captionLang?: CaptionLanguage;
  readonly onProgress?: (ratio: number) => void;
}

export interface MotionExportOutcome {
  readonly blob: Blob;
  readonly plan: MotionExportPlan;
  readonly fileName: string;
  readonly aspectRatio: MotionAspectRatioId;
  readonly width: number;
  readonly height: number;
  readonly audioMuxed: boolean;
  readonly wavBlob: Blob | null;
  readonly wavFileName: string | null;
  readonly captionsBurnedIn: boolean;
  readonly captionCueCount: number;
  readonly srtBlob: Blob | null;
  readonly srtFileName: string | null;
  readonly vttBlob: Blob | null;
  readonly vttFileName: string | null;
  readonly cueSheetCsvBlob: Blob | null;
  readonly cueSheetCsvFileName: string | null;
  readonly rightsBomJsonBlob: Blob | null;
  readonly rightsBomFileName: string | null;
}

export class MotionExportImageError extends Error {
  constructor(readonly cutNumber: number) {
    super(`Could not load the image for cut ${cutNumber}.`);
    this.name = "MotionExportImageError";
  }
}

export class MotionCommercialRightsLockError extends Error {
  constructor(readonly issues: readonly EpisodeProvenanceIssue[]) {
    super(
      `상업 납품 레시피·권리 잠금 미통과: ${issues.map((i) => i.titleKo).join(" · ")}`,
    );
    this.name = "MotionCommercialRightsLockError";
  }
}

interface CodecProbeSet {
  readonly avc: Avc1ProbeResult | null;
  readonly vp: StudioCodecProbeResult | null;
}

async function probeMotionExportCodecs(width: number, height: number, fps: number): Promise<CodecProbeSet> {
  const probe = defaultVideoEncoderProbe();
  if (!probe || !isWebCodecsVideoExportSupported()) return { avc: null, vp: null };
  const avc = await probeAvc1EncoderConfig({ width, height, fps }, probe);
  const vp = await selectStudioVideoCodec({ width, height, fps }, probe);
  return { avc, vp };
}

function loadCutImage(url: string): Promise<HTMLImageElement | null> {
  if (!url?.trim()) return Promise.resolve(null);
  const attempt = (crossOrigin: boolean): Promise<HTMLImageElement> =>
    new Promise((resolve, reject) => {
      const image = new Image();
      if (crossOrigin) image.crossOrigin = "anonymous";
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error("image load failed"));
      image.src = url;
    });
  return attempt(true)
    .catch(() => attempt(false))
    .catch(() => null);
}

function createBrowserEncoderDeps(
  canvas: HTMLCanvasElement,
  drawFrame: (frameIndex: number) => void,
): WebCodecsVideoExportDeps {
  return {
    createEncoder: (handlers) =>
      new VideoEncoder({
        output: (chunk, metadata) => handlers.output(chunk, metadata),
        error: (error) => handlers.error(error),
      }),
    createFrame: (spec) => {
      drawFrame(spec.index);
      return new VideoFrame(canvas, { timestamp: spec.timestampUs, duration: spec.durationUs });
    },
    yieldToUi: createDefaultWebCodecsYield(),
  };
}

export async function exportMotionEpisode(
  episode: MotionEpisode,
  options: MotionExportOptions,
): Promise<MotionExportOutcome> {
  if (episode.cuts.length === 0) throw new Error("내보낼 컷이 없어요.");

  const needProvenanceAudit = Boolean(
    options.enforceCommercialRightsLock || options.includeRightsBomJson,
  );
  const provenanceReport = needProvenanceAudit
    ? auditEpisodeProvenanceAndRights(episode)
    : null;

  if (
    options.enforceCommercialRightsLock &&
    !options.allowUnverifiedPreviewExport &&
    provenanceReport &&
    !provenanceReport.readyForCommercialDelivery
  ) {
    throw new MotionCommercialRightsLockError(provenanceReport.issues);
  }

  const effectiveAspectRatio = options.aspectRatio ?? DEFAULT_MOTION_ASPECT_RATIO;
  const probeDims = resolveMotionExportDimensions(
    options.format === "gif" ? "gif" : "mp4",
    effectiveAspectRatio,
    options.width,
    options.height,
  );
  const fps = options.fps ?? (options.format === "gif" ? 12 : 24);
  const framePlan = planMotionExportFrames(episode, fps);
  if (episodeDurationSeconds(episode) <= 0) throw new Error("내보낼 컷이 없어요.");

  const probes =
    options.format === "gif"
      ? { avc: null, vp: null }
      : await probeMotionExportCodecs(probeDims.width, probeDims.height, framePlan.fps);
  const plan = resolveMotionExportPlan(options.format, { avc: probes.avc !== null, vp: probes.vp !== null });
  const targetDims = resolveMotionExportDimensions(
    plan.format,
    effectiveAspectRatio,
    options.width,
    options.height,
  );
  const width = targetDims.width;
  const height = targetDims.height;

  const images = new Map<string, HTMLImageElement>();
  for (const [index, cut] of episode.cuts.entries()) {
    const image = await loadCutImage(cut.imageUrl);
    if (!image || !image.naturalWidth || !image.naturalHeight) throw new MotionExportImageError(index + 1);
    images.set(cut.id, image);
  }

  const bouncedAudio = options.includeAudio
    ? synthesizeMotionEpisodeAudio(episode, {
        sampleRate: 22050,
        channels: 1,
        dialogueAudio: options.dialogueAudio,
        customBgmAudio: options.customBgmAudio,
      })
    : null;
  const wavBlob = bouncedAudio
    ? new Blob([bouncedAudio.wavBytes as unknown as BlobPart], { type: "audio/wav" })
    : null;
  const wavFileName = bouncedAudio ? motionAudioWavFileName(episode.titleKo) : null;

  const captionStyle = options.captionStyle ?? DEFAULT_CAPTION_STYLE;
  const captionLang = options.captionLang ?? "ko";
  const wantCaptionTrack = Boolean(options.burnInCaptions || options.includeSubtitles);
  const captionTrack = wantCaptionTrack ? buildCaptionTrack(episode) : null;
  const captionCueCount = captionTrack?.cues.length ?? 0;
  const shouldEmitSidecars = Boolean(options.includeSubtitles && captionTrack && captionCueCount > 0);
  const srtBlob =
    shouldEmitSidecars && captionTrack
      ? new Blob([serializeCaptionsSrt(captionTrack, captionLang)], {
          type: "text/plain;charset=utf-8",
        })
      : null;
  const srtFileName = srtBlob ? captionFileName(episode, "srt") : null;
  const vttBlob =
    shouldEmitSidecars && captionTrack
      ? new Blob(
          [serializeCaptionsVtt(captionTrack, captionLang, captionStyle, options.aspectRatio)],
          {
            type: "text/vtt;charset=utf-8",
          },
        )
      : null;
  const vttFileName = vttBlob ? captionFileName(episode, "vtt") : null;
  const captionsBurnedIn = Boolean(options.burnInCaptions && captionCueCount > 0);
  const cueSheetCsvBlob = options.includeCueSheetCsv
    ? new Blob(
        [
          buildMotionEpisodeCueSheetCsv(
            episode,
            options.scrollRig ?? "zdepth-5layer-parallax",
            options.syncPacing ?? "scroll-velocity-1to1",
            { aspectRatio: effectiveAspectRatio },
          ),
        ],
        { type: "text/csv;charset=utf-8;" },
      )
    : null;
  const cueSheetCsvFileName = cueSheetCsvBlob
    ? motionCueSheetCsvFileName(episode.titleKo, options.aspectRatio)
    : null;

  const rightsBomJsonBlob =
    options.includeRightsBomJson && provenanceReport
      ? new Blob([serializeEpisodeRightsBomJson(episode, provenanceReport)], {
          type: "application/json;charset=utf-8",
        })
      : null;
  const rightsBomFileName = rightsBomJsonBlob
    ? motionRightsBomFileName(episode.titleKo, options.aspectRatio)
    : null;

  const renderWidth = plan.pipeline === "webcodecs-avc" && probes.avc ? probes.avc.config.width : width;
  const renderHeight = plan.pipeline === "webcodecs-avc" && probes.avc ? probes.avc.config.height : height;
  const canvas = document.createElement("canvas");
  canvas.width = renderWidth;
  canvas.height = renderHeight;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("캔버스를 만들 수 없어요.");

  const drawFrame = (frameIndex: number): void => {
    const frame = framePlan.frames[frameIndex];
    if (!frame) return;
    const cut: MotionCut | undefined = episode.cuts[frame.cutIndex];
    if (!cut) return;
    const loaded = images.get(cut.id) ?? null;
    const image: MotionFrameImage | null = loaded
      ? { source: loaded, width: loaded.naturalWidth, height: loaded.naturalHeight }
      : null;
    const values = sampleCameraTransform(cut.direction, frame.cutLocalSeconds);
    drawMotionFrame(ctx, image, values, canvas.width, canvas.height, {
      kind: cut.transitionIn,
      cutLocalSeconds: frame.cutLocalSeconds,
    });
    if (options.burnInCaptions && captionTrack && captionCueCount > 0) {
      const activeCue = findActiveCaptionCueAtTime(captionTrack, frame.atSeconds);
      const cutSafeStyle = resolveSafeSubtitleStyleForCut(
        cut,
        captionStyle,
        effectiveAspectRatio,
      );
      drawSubtitleBurnInOverlay(
        ctx,
        activeCue,
        cutSafeStyle,
        canvas.width,
        canvas.height,
        captionLang,
        options.aspectRatio,
      );
    }
  };

  const fileName = motionExportFileName(episode.titleKo, plan.format, options.aspectRatio);

  if (plan.pipeline === "gif") {
    const gifFrames: GifEncoderFrame[] = [];
    for (const frame of framePlan.frames) {
      drawFrame(frame.index);
      let imageData: ImageData;
      try {
        imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      } catch {
        throw new Error("이미지 출처의 보안 정책(CORS) 때문에 픽셀을 읽을 수 없어 GIF로 만들 수 없어요.");
      }
      gifFrames.push({ rgba: imageData.data, delayCs: gifDelayCentiseconds(1000 / framePlan.fps) });
      options.onProgress?.((frame.index + 1) / framePlan.frames.length / 2);
    }
    const bytes = await encodeGif({
      width: canvas.width,
      height: canvas.height,
      frames: gifFrames,
      onProgress: (progress) => options.onProgress?.(0.5 + progress.ratio / 2),
    });
    return {
      blob: new Blob([bytes as unknown as BlobPart], { type: "image/gif" }),
      plan,
      fileName,
      aspectRatio: effectiveAspectRatio,
      width: canvas.width,
      height: canvas.height,
      audioMuxed: false,
      wavBlob,
      wavFileName,
      captionsBurnedIn,
      captionCueCount,
      srtBlob,
      srtFileName,
      vttBlob,
      vttFileName,
      cueSheetCsvBlob,
      cueSheetCsvFileName,
      rightsBomJsonBlob,
      rightsBomFileName,
    };
  }

  const timeline = planConstantRateTimeline({ frameCount: framePlan.frames.length, fps: framePlan.fps });
  const deps = createBrowserEncoderDeps(canvas, drawFrame);

  if (plan.pipeline === "webcodecs-avc" && probes.avc) {
    const handle = startWebCodecsMp4Export({
      timeline,
      config: probes.avc.config,
      codecString: probes.avc.codecString,
      audioTrack: bouncedAudio
        ? {
            pcmS16Le: bouncedAudio.pcmS16Le,
            sampleRate: bouncedAudio.sampleRate,
            channels: bouncedAudio.channels,
          }
        : null,
      deps,
      onProgress: (progress) => options.onProgress?.(progress.ratio),
    });
    const result = await handle.done;
    return {
      blob: createWebCodecsMp4Blob(result),
      plan,
      fileName,
      aspectRatio: effectiveAspectRatio,
      width: canvas.width,
      height: canvas.height,
      audioMuxed: result.hasAudioTrack,
      wavBlob,
      wavFileName,
      captionsBurnedIn,
      captionCueCount,
      srtBlob,
      srtFileName,
      vttBlob,
      vttFileName,
      cueSheetCsvBlob,
      cueSheetCsvFileName,
      rightsBomJsonBlob,
      rightsBomFileName,
    };
  }

  if (plan.pipeline === "webcodecs-vp" && probes.vp) {
    const candidate = STUDIO_WEBCODECS_CODECS.find((entry) => entry.id === probes.vp!.id);
    if (!candidate) throw new Error("WebM 코덱 설정을 만들 수 없어요.");
    const config = buildVideoEncoderConfig(
      candidate,
      { width: canvas.width, height: canvas.height, fps: framePlan.fps, bitrate: probes.vp.bitrate },
      probes.vp.hardwarePreferenceAccepted ? "prefer-hardware" : "no-preference",
    );
    const handle = startWebCodecsVideoExport({
      timeline,
      config,
      webmCodecId: probes.vp.webmCodecId,
      audioTrack: bouncedAudio
        ? {
            codecId: "A_PCM/INT/LIT",
            sampleRate: bouncedAudio.sampleRate,
            channels: bouncedAudio.channels,
            bitDepth: 16,
          }
        : null,
      audioFrames: bouncedAudio ? bouncedAudio.packets : undefined,
      deps,
      onProgress: (progress) => options.onProgress?.(progress.ratio),
    });
    const result = await handle.done;
    return {
      blob: createWebCodecsVideoBlob(result),
      plan,
      fileName,
      aspectRatio: effectiveAspectRatio,
      width: canvas.width,
      height: canvas.height,
      audioMuxed: result.hasAudioTrack,
      wavBlob,
      wavFileName,
      captionsBurnedIn,
      captionCueCount,
      srtBlob,
      srtFileName,
      vttBlob,
      vttFileName,
      cueSheetCsvBlob,
      cueSheetCsvFileName,
      rightsBomJsonBlob,
      rightsBomFileName,
    };
  }

  throw new Error("내보내기 경로를 정하지 못했어요. 다시 시도해 주세요.");
}
