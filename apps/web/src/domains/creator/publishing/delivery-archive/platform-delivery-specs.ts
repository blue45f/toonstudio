/**
 * 올릴 곳마다 원고를 나누는 크기와 파일 이름.
 *
 * 공식 안내에서 확인한 값은 글로벌 웹툰(WEBTOON CANVAS)뿐이다. 네이버·카카오·레진은 공개된
 * 안내를 찾지 못해 이 저장소가 적어 둔 값이라, 화면과 목록에 그렇게 알린다.
 * 출처는 `assistant/webtoon-platform-spec-validator.ts`에 적혀 있다.
 */

export const DELIVERY_PLATFORM_IDS = Object.freeze([
  "naver_webtoon",
  "kakao_page",
  "lezhin",
  "global_webtoon",
] as const);

export type DeliveryPlatformId = (typeof DELIVERY_PLATFORM_IDS)[number];

export const DELIVERY_IMAGE_FORMATS = Object.freeze(["jpg", "png"] as const);
export type DeliveryImageFormat = (typeof DELIVERY_IMAGE_FORMATS)[number];

export interface DeliveryPlatformSpec {
  readonly id: DeliveryPlatformId;
  readonly labelKo: string;
  readonly labelEn: string;
  readonly targetWidthPx: number;
  readonly maxSliceHeightPx: number;
  readonly maxSliceBytes: number;
  readonly maxEpisodeBytes: number;
  readonly maxSliceCount: number;
  readonly defaultFormat: DeliveryImageFormat;
  readonly allowedFormats: readonly DeliveryImageFormat[];
  readonly colorSpace: "srgb";
  readonly recommendedJpegQuality: number;
  readonly minSafeMarginPx: number;
  readonly fileNamePattern: string;
  readonly specNoteKo: string;
  readonly specNoteEn: string;
  /** 연재처의 공식 안내에서 확인한 값인가. 아니면 막는 근거로 쓰지 않는다. */
  readonly officiallyConfirmed: boolean;
}

const MB = 1024 * 1024;

export const DELIVERY_PLATFORM_SPECS: Readonly<Record<DeliveryPlatformId, DeliveryPlatformSpec>> =
  Object.freeze({
    naver_webtoon: Object.freeze({
      id: "naver_webtoon",
      labelKo: "네이버 웹툰",
      labelEn: "Naver Webtoon",
      targetWidthPx: 690,
      maxSliceHeightPx: 1600,
      maxSliceBytes: 2 * MB,
      maxEpisodeBytes: 20 * MB,
      maxSliceCount: 100,
      defaultFormat: "jpg",
      allowedFormats: Object.freeze(["jpg", "png"] as const),
      colorSpace: "srgb",
      recommendedJpegQuality: 0.92,
      minSafeMarginPx: 16,
      fileNamePattern: "EP01_001.jpg",
      specNoteKo: "가로 690px · 조각당 최대 높이 1600px · 조각당 2MB / 화수 총 20MB 이내",
      specNoteEn: "Width 690px · max slice height 1600px · 2MB per slice / 20MB per episode",
      officiallyConfirmed: false,
    }),
    kakao_page: Object.freeze({
      id: "kakao_page",
      labelKo: "카카오페이지",
      labelEn: "KakaoPage",
      targetWidthPx: 720,
      maxSliceHeightPx: 1280,
      maxSliceBytes: 2 * MB,
      maxEpisodeBytes: 20 * MB,
      maxSliceCount: 100,
      defaultFormat: "jpg",
      allowedFormats: Object.freeze(["jpg", "png"] as const),
      colorSpace: "srgb",
      recommendedJpegQuality: 0.92,
      minSafeMarginPx: 16,
      fileNamePattern: "EP01_001.jpg",
      specNoteKo: "가로 720px · 조각당 최대 높이 1280px · 조각당 2MB / 화수 총 20MB 이내",
      specNoteEn: "Width 720px · max slice height 1280px · 2MB per slice / 20MB per episode",
      officiallyConfirmed: false,
    }),
    lezhin: Object.freeze({
      id: "lezhin",
      labelKo: "레진코믹스",
      labelEn: "Lezhin Comics",
      targetWidthPx: 800,
      maxSliceHeightPx: 1600,
      maxSliceBytes: 3 * MB,
      maxEpisodeBytes: 50 * MB,
      maxSliceCount: 120,
      defaultFormat: "jpg",
      allowedFormats: Object.freeze(["jpg", "png"] as const),
      colorSpace: "srgb",
      recommendedJpegQuality: 0.94,
      minSafeMarginPx: 16,
      fileNamePattern: "EP01_001.jpg",
      specNoteKo: "가로 800px · 조각당 최대 높이 1600px · 조각당 3MB / 화수 총 50MB 이내",
      specNoteEn: "Width 800px · max slice height 1600px · 3MB per slice / 50MB per episode",
      officiallyConfirmed: false,
    }),
    global_webtoon: Object.freeze({
      id: "global_webtoon",
      labelKo: "글로벌 웹툰",
      labelEn: "Global WEBTOON",
      targetWidthPx: 800,
      maxSliceHeightPx: 1280,
      maxSliceBytes: 2 * MB,
      maxEpisodeBytes: 20 * MB,
      maxSliceCount: 100,
      defaultFormat: "jpg",
      allowedFormats: Object.freeze(["jpg", "png"] as const),
      colorSpace: "srgb",
      recommendedJpegQuality: 0.92,
      minSafeMarginPx: 16,
      fileNamePattern: "EP01_001.jpg",
      specNoteKo: "가로 800px · 조각당 최대 높이 1280px · 조각당 2MB / 화수 총 20MB 이내",
      specNoteEn: "Width 800px · max slice height 1280px · 2MB per slice / 20MB per episode",
      officiallyConfirmed: true,
    }),
  });

export function isDeliveryPlatformId(value: string): value is DeliveryPlatformId {
  return (DELIVERY_PLATFORM_IDS as readonly string[]).includes(value);
}

export function getDeliveryPlatformSpec(platformId: DeliveryPlatformId): DeliveryPlatformSpec {
  return DELIVERY_PLATFORM_SPECS[platformId];
}

export function resolveDeliveryFormat(
  platformId: DeliveryPlatformId,
  requested?: DeliveryImageFormat,
): DeliveryImageFormat {
  const spec = DELIVERY_PLATFORM_SPECS[platformId];
  if (requested && spec.allowedFormats.includes(requested)) {
    return requested;
  }
  return spec.defaultFormat;
}

export function formatEpisodeCode(episodeNumber: number): string {
  if (!Number.isSafeInteger(episodeNumber) || episodeNumber < 1) {
    throw new Error("화수 번호는 1 이상의 정수여야 해요.");
  }
  return `EP${String(episodeNumber).padStart(2, "0")}`;
}

/** 나눈 그림의 파일 이름(`EP01_001.jpg`)을 만든다. */
export function formatEpisodeSliceFileName(
  episodeNumber: number,
  sliceIndex1Based: number,
  format: DeliveryImageFormat = "jpg",
): string {
  if (!Number.isSafeInteger(sliceIndex1Based) || sliceIndex1Based < 1) {
    throw new Error("슬라이스 순번은 1 이상의 정수여야 해요.");
  }
  const epCode = formatEpisodeCode(episodeNumber);
  const sliceCode = String(sliceIndex1Based).padStart(3, "0");
  return `${epCode}_${sliceCode}.${format}`;
}

export function deliveryFormatMimeType(format: DeliveryImageFormat): "image/jpeg" | "image/png" {
  return format === "png" ? "image/png" : "image/jpeg";
}
