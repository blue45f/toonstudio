import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { planConstantRateTimeline, type StudioVideoTimeline } from "../../studio-webcodecs-timeline";
import { CREATIVE_INPUT_LIMITS, creativeReferenceByteLength } from "./creative-input";
import type { CreativeReference } from "./creative-provider-schema";
import { validateMaskPositions, type MaskPosition } from "./creative-video-mask-motion";

const t = (ko: string, en: string) => translateBilingualPair("studio.creative.videoMask", ko, en);
export const CREATIVE_VIDEO_MASK_LIMITS = Object.freeze({
  durationSec: 20, fps: 24, pixels: 1920 * 1080, edge: 4096,
  encodedBytes: 8 * 1024 * 1024, workingBytes: 256 * 1024 * 1024,
  encoderQueue: 2, codecDescriptionBytes: 64 * 1024, timeoutMs: 60_000,
});
export interface CreativeVideoMaskRange {
  readonly startSec: number;
  readonly endSec: number;
  readonly positions?: readonly MaskPosition[];
}
export interface CreativeVideoMaskSource { readonly width: number; readonly height: number; readonly durationSec: number; readonly bytes: number; }
export interface CreativeVideoMaskPlan extends CreativeVideoMaskSource {
  readonly startUs: number;
  readonly endUs: number;
  readonly positions: readonly MaskPosition[];
  readonly timeline: StudioVideoTimeline;
}

/** 원본·미리보기·마스크·인코더 큐와 출력 사본을 함께 계산한다. 자동 축소는 하지 않는다. */
export function inspectCreativeVideoMaskSource(source: CreativeReference): CreativeVideoMaskSource {
  const { width, height, durationSec } = source;
  if (source.kind !== "video" || !Number.isFinite(durationSec) || !durationSec || durationSec <= 0 || durationSec > CREATIVE_VIDEO_MASK_LIMITS.durationSec) {
    throw new RangeError(t("마스크를 직접 만들 원본은 실제 길이가 확인된 20초 이하 영상이어야 해요.", "Creating a mask requires a verified source video no longer than 20 seconds."));
  }
  if (!width || !height || !Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 2 || height < 2
    || width > CREATIVE_VIDEO_MASK_LIMITS.edge || height > CREATIVE_VIDEO_MASK_LIMITS.edge || width * height > CREATIVE_VIDEO_MASK_LIMITS.pixels) {
    throw new RangeError(t("직접 만드는 영상 마스크는 원본 크기 207만 픽셀, 한 변 4096픽셀 이내를 지원해요. 다른 크기는 외부 마스크 영상을 추가해 주세요.", "Mask authoring supports original dimensions up to 2.07 megapixels and 4096 pixels per edge. Use an external video mask for other sizes."));
  }
  const encodedBytesUpperBound = Math.ceil(source.dataUrl.length * 3 / 4);
  const workingBytes = source.dataUrl.length * 2 + encodedBytesUpperBound * 2 + width * height * 4 * 10
    + CREATIVE_INPUT_LIMITS.imageBytes * 3 + CREATIVE_VIDEO_MASK_LIMITS.encodedBytes * 5;
  if (!Number.isSafeInteger(workingBytes) || workingBytes > CREATIVE_VIDEO_MASK_LIMITS.workingBytes) {
    throw new RangeError(t("원본과 마스크의 예상 작업 메모리가 256MiB를 넘어요. 더 작은 원본이나 외부 마스크 영상을 사용해 주세요.", "The source and mask exceed the estimated 256 MiB working-memory budget. Use a smaller source or an external video mask."));
  }
  const bytes = creativeReferenceByteLength(source);
  return { width, height, durationSec, bytes };
}

/** 기존 24fps 타임라인에 선택 경계와 위치 변경 시각을 추가한다. */
export function planCreativeVideoMask(source: CreativeReference, range: CreativeVideoMaskRange): CreativeVideoMaskPlan {
  const verified = inspectCreativeVideoMaskSource(source);
  const durationUs = Math.round(verified.durationSec * 1_000_000);
  // 마이크로초 미만 입력은 선택 구간 안쪽으로 좁혀 구간 밖 픽셀을 바꾸지 않는다.
  const startUs = Math.ceil(range.startSec * 1_000_000); const endUs = Math.floor(range.endSec * 1_000_000);
  if (!Number.isFinite(range.startSec) || !Number.isFinite(range.endSec) || range.startSec < 0 || range.endSec > verified.durationSec
    || startUs < 0 || endUs > durationUs || endUs <= startUs || endUs - startUs < 1000) {
    throw new RangeError(t("수정 구간의 시작과 끝을 원본 안에서 0.001초 이상 간격으로 선택해 주세요.", "Choose a source interval at least 0.001 seconds long, with its start before its end."));
  }
  const base = planConstantRateTimeline({ frameCount: Math.ceil(verified.durationSec * CREATIVE_VIDEO_MASK_LIMITS.fps), fps: CREATIVE_VIDEO_MASK_LIMITS.fps });
  validateMaskPositions(range.positions ?? [], startUs, endUs);
  const positions = (range.positions ?? []).map(({ timeUs, x, y }) => ({ timeUs, x, y }));
  const times = [...new Set([0, startUs, endUs, durationUs, ...positions.map((point) => point.timeUs),
    ...base.frames.map((frame) => frame.timestampUs).filter((time) => time < durationUs)])].sort((a, b) => a - b);
  const frames = times.slice(0, -1).map((timestampUs, index) => ({
    index, sourceIndex: index, timestampUs, durationUs: (times[index + 1] ?? durationUs) - timestampUs,
    // 1µs WebM 시간 단위에서는 24fps 간격이 블록의 상대시간 범위를 넘는다.
    // 각 프레임을 독립 키프레임으로 만들어 분할된 클러스터도 안전하게 탐색한다.
    keyFrame: true,
  }));
  return { ...verified, startUs, endUs, positions, timeline: { ...base, frames, durationUs } };
}

export function creativeVideoMaskFrameIsSelected(plan: Pick<CreativeVideoMaskPlan, "startUs" | "endUs">, timestampUs: number): boolean {
  return timestampUs >= plan.startUs && timestampUs < plan.endUs;
}
