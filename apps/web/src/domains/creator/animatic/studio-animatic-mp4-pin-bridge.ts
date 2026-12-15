import type { ShortsWebtoonCutInput } from "../export/shorts-webcodecs-mp4/shorts-presets-catalog";
import type { ShortsMp4ExportPackageResult } from "../export/shorts-webcodecs-mp4/shorts-mp4-audio-muxer";
import type { StudioAnimaticPageLike } from "../timeline/animatic-timeline";

export interface AnimaticReviewPinNote {
  readonly id: string;
  readonly timeMs: number;
  readonly xPct: number;
  readonly yPct: number;
  readonly commentKo: string;
  readonly resolved: boolean;
  readonly createdAt: string;
}

export interface AnimaticWebCodecsBundleResult {
  readonly mp4Blob: Blob;
  readonly wavBlob: Blob | null;
  readonly srtBlob: Blob;
  readonly mp4FileName: string;
  readonly wavFileName: string;
  readonly srtFileName: string;
  readonly frameCount: number;
  readonly packageResult: ShortsMp4ExportPackageResult;
}

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 50;
  return Math.max(2, Math.min(98, Math.round(value * 10) / 10));
}

export function formatTimecodeMs(timeMs: number): string {
  const safeMs = Math.max(0, Math.round(timeMs));
  const totalSec = Math.floor(safeMs / 1000);
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  const tenths = Math.floor((safeMs % 1000) / 100);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
}

export function addAnimaticReviewPin(
  pins: readonly AnimaticReviewPinNote[],
  input: {
    readonly timeMs: number;
    readonly xPct: number;
    readonly yPct: number;
    readonly commentKo?: string;
  },
): readonly AnimaticReviewPinNote[] {
  const index = pins.length + 1;
  const nextPin: AnimaticReviewPinNote = {
    id: `pin-${Date.now().toString(36)}-${index}`,
    timeMs: Math.max(0, Math.round(input.timeMs)),
    xPct: clampPercent(input.xPct),
    yPct: clampPercent(input.yPct),
    commentKo: input.commentKo?.trim() || `타임코드 ${formatTimecodeMs(input.timeMs)} 검수 메모 #${index}`,
    resolved: false,
    createdAt: new Date().toISOString(),
  };
  return [...pins, nextPin];
}

export function toggleAnimaticReviewPinResolved(
  pins: readonly AnimaticReviewPinNote[],
  pinId: string,
): readonly AnimaticReviewPinNote[] {
  return pins.map((pin) => (pin.id === pinId ? { ...pin, resolved: !pin.resolved } : pin));
}

export function removeAnimaticReviewPin(
  pins: readonly AnimaticReviewPinNote[],
  pinId: string,
): readonly AnimaticReviewPinNote[] {
  return pins.filter((pin) => pin.id !== pinId);
}

export function convertAnimaticPagesToShortsCuts(
  pages: readonly StudioAnimaticPageLike[],
  pins: readonly AnimaticReviewPinNote[],
): readonly ShortsWebtoonCutInput[] {
  const pinSummary =
    pins.length > 0
      ? pins.slice(0, 3).map((p) => `[${formatTimecodeMs(p.timeMs)}] ${p.commentKo}`).join(" · ")
      : undefined;

  if (pages.length === 0) {
    return [
      {
        cutId: "ANIM-01",
        width: 1080,
        height: 1920,
        titleKo: "애니매틱 1컷",
        dialogue: pinSummary ?? "웹툰 애니매틱 데모 장면",
        emotion: "calm",
        durationSec: 2.0,
        cameraMotion: "ken-burns-in",
        easing: "ease-in-out-sine",
      },
    ];
  }

  return pages.map((page, idx) => {
    const labelText = page.name?.trim() || `페이지 ${idx + 1}`;
    const matchingPin = pins[idx];
    return {
      cutId: page.id || `ANIM-${idx + 1}`,
      width: 1080,
      height: Math.max(480, page.canvasH ?? 1920),
      titleKo: labelText,
      dialogue: matchingPin ? `${labelText} — ${matchingPin.commentKo}` : idx === 0 && pinSummary ? pinSummary : labelText,
      emotion: idx % 3 === 1 ? "impact" : "calm",
      durationSec: 1.8,
      cameraMotion: idx % 2 === 0 ? "ken-burns-in" : "vertical-pan",
      easing: "ease-in-out-sine",
    };
  });
}

/**
 * `shorts-webcodecs-mp4` 엔진을 클릭 시 동적 로드해 실제 MP4 + WAV + SRT 패키지를 생성한다(초기 번들 0B).
 */
export async function exportAnimaticWebCodecsBundle(
  pages: readonly StudioAnimaticPageLike[],
  projectTitle: string,
  pins: readonly AnimaticReviewPinNote[],
): Promise<AnimaticWebCodecsBundleResult> {
  const [{ compileShortsTimeline }, { encodeAndAssembleShortsPackage, createShortsBinaryBlob, createShortsTextBlob, buildShortsExportFileName }] =
    await Promise.all([
      import("../export/shorts-webcodecs-mp4/shorts-timeline-compiler"),
      import("../export/shorts-webcodecs-mp4/shorts-mp4-audio-muxer"),
    ]);

  const cuts = convertAnimaticPagesToShortsCuts(pages, pins);
  const timeline = compileShortsTimeline(cuts, {
    aspectRatio: "9:16",
    fps: 30,
    includeSubtitles: true,
    includeAudioCues: true,
    locale: "ko",
  });

  const packageResult = await encodeAndAssembleShortsPackage(timeline, {
    includeAudio: true,
    allowSyntheticFallback: true,
  });

  const mp4Blob = createShortsBinaryBlob(packageResult.mp4.bytes, packageResult.mp4.mimeType);
  const wavBlob = packageResult.wav
    ? createShortsBinaryBlob(packageResult.wav.bytes, packageResult.wav.mimeType)
    : null;
  const srtBlob = createShortsTextBlob(packageResult.srt, "application/x-subrip;charset=utf-8");

  return {
    mp4Blob,
    wavBlob,
    srtBlob,
    mp4FileName: buildShortsExportFileName(projectTitle, "9:16", "mp4"),
    wavFileName: buildShortsExportFileName(projectTitle, "9:16", "wav"),
    srtFileName: buildShortsExportFileName(projectTitle, "9:16", "srt"),
    frameCount: timeline.frames.length,
    packageResult,
  };
}
