import { PRODUCT_TOUR_RUNTIME_AUDIO } from "./product-tour-audio.generated";

/**
 * 제품 투어 내레이션 시간 지도.
 *
 * 2026-12-10 실측(ffprobe): 내레이션·BGM·호환 MP4 파일은 모두 558초짜리 원본이다.
 * 그런데 2026-12-01 통일 커밋(7da47178d4)이 매니페스트·메타데이터의 큐 타이밍만
 * 292초 페이지 타임라인으로 고치고 미디어를 다시 자르지 않았다. 그래서
 * 매니페스트의 큐 시작 시각(292초 기준)과 실제 음성(558초 기준)이 어긋난다.
 * VTT 자막(`toonstudio-product-tour.ko.vtt`, 558초 원본 타이밍)은 실제 음성과
 * 일치하고, 30개 큐 문안도 매니페스트와 순서·내용이 완전히 같다.
 *
 * 이 모듈은 페이지 시각(292초 타임라인)을 미디어 시각(558초 파일)으로 바꾸는
 * 구분선형(piecewise-linear) 지도를 제공한다. 앵커는 각 큐의 시작·종료 시각이며,
 * 큐 안에서는 기울기가 1(같은 녹음, 자연 속도)이고, 큐 사이 무음 구간만
 * 압축한다. BGM은 연속 음악이라 지도가 필요 없다. BGM 덕킹은 이미 매니페스트
 * 큐 구간을 따르는데, 지도 재생에서는 실제 발화가 그 구간에 들어오므로
 * 덕킹 타이밍도 함께 맞는다.
 *
 * 미디어를 292초로 다시 자르면 이 모듈은 불필요해진다. 그때는 생성기
 * (`tools/media/brand-film/generate-product-tour-runtime-audio.mjs`)를 다시
 * 돌려 매니페스트를 갱신하고 이 모듈과 테스트를 함께 제거한다.
 */

/** ffprobe 실측 내레이션·BGM 파일 길이(초). 매니페스트의 292초와 다르다. */
export const PRODUCT_TOUR_NARRATION_MEDIA_DURATION = 558;

/** 재생기가 미디어 시각과 어긋났다고 판단하는 허용 오차(초). */
export const PRODUCT_TOUR_NARRATION_RESYNC_TOLERANCE_SECONDS = 0.35;

/**
 * VTT 자막에서 읽은 미디어 큐 시작 시각(초). 매니페스트 큐와 같은 순서·같은
 * 문안 30개다. VTT를 재생성하면 이 표도 함께 갱신해야 한다.
 */
export const PRODUCT_TOUR_NARRATION_MEDIA_CUE_STARTS: readonly number[] = [
  0.8, 12.2, 31, 49, 59.5, 79.5, 109, 120, 146, 175,
  191.5, 209, 229, 248, 274, 301, 319, 336, 355, 372,
  389, 409, 428, 450, 475, 492, 508.5, 523, 536, 550,
];

/** VTT 자막에서 읽은 미디어 큐 종료 시각(초). 지도 검증용이다. */
export const PRODUCT_TOUR_NARRATION_MEDIA_CUE_ENDS: readonly number[] = [
  5.371, 21.771, 39.96, 52.392, 67.548, 88.748, 112.608, 128.072, 154.286, 181.368,
  197.94, 214.312, 235.512, 255.688, 283.286, 305.112, 326.448, 344, 360.552, 376.472,
  396.592, 415.608, 434.68, 456.728, 480.429, 499.832, 515.228, 530.208, 543.232, 555.192,
];

export interface ProductTourNarrationCueWindow {
  readonly index: number;
  readonly pageStart: number;
  readonly pageEnd: number;
  readonly mediaStart: number;
  readonly mediaEnd: number;
}

interface NarrationAnchor {
  readonly page: number;
  readonly media: number;
}

function buildNarrationAnchors(): readonly NarrationAnchor[] {
  const anchors: NarrationAnchor[] = [{ page: 0, media: 0 }];
  const cues = PRODUCT_TOUR_RUNTIME_AUDIO.cues;
  for (let index = 0; index < cues.length; index += 1) {
    const cue = cues[index];
    const mediaStart = PRODUCT_TOUR_NARRATION_MEDIA_CUE_STARTS[index];
    if (cue === undefined || mediaStart === undefined) break;
    anchors.push({ page: cue.start, media: mediaStart });
    anchors.push({ page: cue.start + cue.duration, media: mediaStart + cue.duration });
  }
  anchors.push({
    page: PRODUCT_TOUR_RUNTIME_AUDIO.duration,
    media: PRODUCT_TOUR_NARRATION_MEDIA_DURATION,
  });
  return anchors;
}

const NARRATION_ANCHORS = buildNarrationAnchors();

/** 페이지 시각이 매니페스트 큐 구간 안에 있으면 그 큐의 페이지·미디어 구간을 돌려준다. */
export function productTourNarrationCueAt(pageSeconds: number): ProductTourNarrationCueWindow | null {
  if (!Number.isFinite(pageSeconds)) return null;
  const cues = PRODUCT_TOUR_RUNTIME_AUDIO.cues;
  for (let index = 0; index < cues.length; index += 1) {
    const cue = cues[index];
    const mediaStart = PRODUCT_TOUR_NARRATION_MEDIA_CUE_STARTS[index];
    const mediaEnd = PRODUCT_TOUR_NARRATION_MEDIA_CUE_ENDS[index];
    if (cue === undefined || mediaStart === undefined || mediaEnd === undefined) return null;
    const pageEnd = cue.start + cue.duration;
    if (pageSeconds >= cue.start && pageSeconds < pageEnd) {
      return { index, pageStart: cue.start, pageEnd, mediaStart, mediaEnd };
    }
  }
  return null;
}

/** 페이지 시각(292초 타임라인)을 내레이션 파일 시각(558초)으로 바꾼다. */
export function productTourNarrationMediaTime(pageSeconds: number): number {
  const timeline = PRODUCT_TOUR_RUNTIME_AUDIO.duration;
  const safe = Number.isFinite(pageSeconds)
    ? Math.min(Math.max(0, pageSeconds), timeline)
    : 0;
  for (let index = 1; index < NARRATION_ANCHORS.length; index += 1) {
    const previous = NARRATION_ANCHORS[index - 1];
    const next = NARRATION_ANCHORS[index];
    if (previous === undefined || next === undefined) break;
    if (safe <= next.page) {
      const span = next.page - previous.page;
      if (span <= 0) return next.media;
      const ratio = (safe - previous.page) / span;
      return previous.media + ratio * (next.media - previous.media);
    }
  }
  return PRODUCT_TOUR_NARRATION_MEDIA_DURATION;
}
