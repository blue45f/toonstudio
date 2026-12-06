/**
 * 모션 웹툰 숏폼 플랫폼 화면비 프리셋(`9:16` 릴스·쇼츠·틱톡, `3:4` 네이버 컷츠, `1:1` 정방형 피드)과
 * 플랫폼 네이티브 UI 가림 영역(상단 상태·헤더, 우측 좋아요·댓글 액션 레일, 하단 캡션·음원 바) 세이프존 계산기.
 */

export const MOTION_ASPECT_RATIO_IDS = ["9:16", "3:4", "1:1"] as const;

export type MotionAspectRatioId = (typeof MOTION_ASPECT_RATIO_IDS)[number];

/** 기존 플레이어·내보내기(`720×960` / GIF `480×640`)와 100% 하위 호환되는 기본 화면비. */
export const DEFAULT_MOTION_ASPECT_RATIO: MotionAspectRatioId = "3:4";

export interface MotionSafeZoneInsetsRatio {
  readonly top: number;
  readonly bottom: number;
  readonly left: number;
  readonly right: number;
}

export interface MotionSafeZonePixelRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly topInsetPx: number;
  readonly bottomInsetPx: number;
  readonly leftInsetPx: number;
  readonly rightInsetPx: number;
}

export interface MotionAspectRatioPreset {
  readonly id: MotionAspectRatioId;
  readonly slug: "9x16" | "3x4" | "1x1";
  readonly cssAspectRatio: string;
  readonly titleKo: string;
  readonly titleEn: string;
  readonly shortBadgeKo: string;
  readonly shortBadgeEn: string;
  readonly platformHintKo: string;
  readonly platformHintEn: string;
  /** H.264(avc1)·VP9 매크로블록 정렬(16배수)을 만족하는 비디오 내보내기 기본 해상도. */
  readonly videoWidth: number;
  readonly videoHeight: number;
  /** 브라우저 내장 LZW GIF 인코딩 속도와 화질 균형을 맞춘 16배수 GIF 해상도. */
  readonly gifWidth: number;
  readonly gifHeight: number;
  /** 플랫폼 앱 UI(헤더·우측 버튼·하단 캡션 바)에 가려지는 비율(0~1). */
  readonly safeInsetsRatio: MotionSafeZoneInsetsRatio;
  /** WebVTT 사이드카 `line:` 퍼센트(상단·하단 세이프존 내 정렬). */
  readonly vttLinePercent: {
    readonly top: number;
    readonly bottom: number;
  };
}

export const MOTION_ASPECT_RATIO_PRESETS: Readonly<
  Record<MotionAspectRatioId, MotionAspectRatioPreset>
> = {
  "9:16": {
    id: "9:16",
    slug: "9x16",
    cssAspectRatio: "9 / 16",
    titleKo: "9:16 릴스·쇼츠",
    titleEn: "9:16 Reels · Shorts",
    shortBadgeKo: "릴스·쇼츠·틱톡",
    shortBadgeEn: "Reels · Shorts · TikTok",
    platformHintKo: "우측 액션 버튼 15%·하단 캡션 바 20%·상단 헤더 12% 회피",
    platformHintEn: "Clears top 12% header, right 15% action rail, and bottom 20% caption bar",
    videoWidth: 720,
    videoHeight: 1280,
    gifWidth: 432,
    gifHeight: 768,
    safeInsetsRatio: {
      top: 0.12,
      bottom: 0.2,
      left: 0.05,
      right: 0.15,
    },
    vttLinePercent: {
      top: 14,
      bottom: 76,
    },
  },
  "3:4": {
    id: "3:4",
    slug: "3x4",
    cssAspectRatio: "3 / 4",
    titleKo: "3:4 네이버 컷츠",
    titleEn: "3:4 Webtoon Cuts",
    shortBadgeKo: "네이버 컷츠·웹툰",
    shortBadgeEn: "Webtoon Cuts",
    platformHintKo: "상단 헤더 9%·우측 버튼 10%·하단 컨트롤 14% 회피",
    platformHintEn: "Clears top 9% header, right 10% rail, and bottom 14% controls",
    videoWidth: 720,
    videoHeight: 960,
    gifWidth: 480,
    gifHeight: 640,
    safeInsetsRatio: {
      top: 0.09,
      bottom: 0.14,
      left: 0.05,
      right: 0.1,
    },
    vttLinePercent: {
      top: 10,
      bottom: 90,
    },
  },
  "1:1": {
    id: "1:1",
    slug: "1x1",
    cssAspectRatio: "1 / 1",
    titleKo: "1:1 피드 카드",
    titleEn: "1:1 Square Feed",
    shortBadgeKo: "인스타·커뮤니티 피드",
    shortBadgeEn: "Square Feed",
    platformHintKo: "상단 8%·하단 12%·좌우 6% 피드 크롭 여백 보호",
    platformHintEn: "Protects top 8%, bottom 12%, and 6% side feed margins",
    videoWidth: 720,
    videoHeight: 720,
    gifWidth: 480,
    gifHeight: 480,
    safeInsetsRatio: {
      top: 0.08,
      bottom: 0.12,
      left: 0.06,
      right: 0.06,
    },
    vttLinePercent: {
      top: 10,
      bottom: 85,
    },
  },
};

export function isMotionAspectRatioId(value: unknown): value is MotionAspectRatioId {
  return (
    typeof value === "string" &&
    (MOTION_ASPECT_RATIO_IDS as readonly string[]).includes(value)
  );
}

export function getMotionAspectRatioPreset(
  aspectRatio: MotionAspectRatioId = DEFAULT_MOTION_ASPECT_RATIO,
): MotionAspectRatioPreset {
  return MOTION_ASPECT_RATIO_PRESETS[aspectRatio] ?? MOTION_ASPECT_RATIO_PRESETS["3:4"];
}

/**
 * 포맷(`mp4`·`webm`·`gif`)과 화면비 프리셋에 맞는 목표 픽셀 해상도를 반환한다.
 * 호출자가 `customWidth`·`customHeight`를 명시한 경우 사용자 지정 크기를 우선한다.
 */
export function resolveMotionExportDimensions(
  format: "gif" | "mp4" | "webm",
  aspectRatio: MotionAspectRatioId = DEFAULT_MOTION_ASPECT_RATIO,
  customWidth?: number,
  customHeight?: number,
): { width: number; height: number } {
  const preset = getMotionAspectRatioPreset(aspectRatio);
  const defaultWidth = format === "gif" ? preset.gifWidth : preset.videoWidth;
  const defaultHeight = format === "gif" ? preset.gifHeight : preset.videoHeight;
  return {
    width: customWidth && customWidth > 0 ? Math.round(customWidth) : defaultWidth,
    height: customHeight && customHeight > 0 ? Math.round(customHeight) : defaultHeight,
  };
}

/**
 * 주어진 캔버스·스테이지 크기 안에서 플랫폼 UI에 가려지지 않는 안전 사각형(Safe-Zone)을 계산한다.
 */
export function computeSafeZoneRect(
  frameWidth: number,
  frameHeight: number,
  aspectRatio: MotionAspectRatioId = DEFAULT_MOTION_ASPECT_RATIO,
): MotionSafeZonePixelRect {
  const safeW = Math.max(1, Math.round(frameWidth));
  const safeH = Math.max(1, Math.round(frameHeight));
  const { safeInsetsRatio } = getMotionAspectRatioPreset(aspectRatio);

  const leftInsetPx = Math.round(safeW * safeInsetsRatio.left);
  const rightInsetPx = Math.round(safeW * safeInsetsRatio.right);
  const topInsetPx = Math.round(safeH * safeInsetsRatio.top);
  const bottomInsetPx = Math.round(safeH * safeInsetsRatio.bottom);

  const width = Math.max(1, safeW - leftInsetPx - rightInsetPx);
  const height = Math.max(1, safeH - topInsetPx - bottomInsetPx);

  return {
    x: leftInsetPx,
    y: topInsetPx,
    width,
    height,
    topInsetPx,
    bottomInsetPx,
    leftInsetPx,
    rightInsetPx,
  };
}
