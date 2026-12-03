/**
 * 필터 갤러리 대화상자 안 결과 미리보기 창의 문구. 키는 studio.filterGallery.preview.<이름>이고, 한국어 기본값과 영어를 함께
 * 등록한다(다른 언어는 대체 순서를 따른다). 문구 안의 {이름} 자리는 값으로 채운다.
 */
import { FALLBACK_CHAIN, getLang, registerI18nLocaleEntries, resolveTranslationForDisplay } from "@/shared/lib/i18n";
import { formatI18nTemplate } from "@/shared/lib/i18n-bilingual-copy";

const PREVIEW_COPY = {
  title: { ko: "결과 미리보기", en: "Result preview" },
  showOriginal: { ko: "원본 보기", en: "Show original" },
  actualSize: { ko: "실제 크기", en: "Actual size" },
  actualSizeRegion: { ko: "실제 크기 미리보기(스크롤해 살펴보기)", en: "Actual-size preview (scroll to explore)" },
  original: { ko: "원본", en: "Original" },
  result: { ko: "결과", en: "Result" },
  resultImage: { ko: "효과를 적용한 결과", en: "Result with effects applied" },
  staleResultImage: { ko: "마지막으로 계산한 결과(최신 아님)", en: "Last computed result (out of date)" },
  computing: { ko: "계산 중…", en: "Computing…" },
  enableCanvasPreview: { ko: "캔버스 미리보기 켜기", en: "Turn on canvas preview" },
  pickCenterHint: {
    ko: "미리보기를 누르거나 끌어 효과의 중심이나 가장 가까운 핀을 옮겨요.",
    en: "Press or drag on the preview to move the effect's center or the nearest pin.",
  },
  unsized: {
    ko: "이 대상은 미리볼 크기를 알 수 없어요. 캔버스 미리보기로 확인하세요.",
    en: "This target has no known size to preview. Check the canvas preview.",
  },
  tooLarge: {
    ko: "이미지가 커서({size}) 캔버스처럼 필터를 계산하지 않아요.",
    en: "The image is too large ({size}), so filters are not computed, just like on the canvas.",
  },
  noSource: { ko: "미리볼 원본이 없어요. 캔버스 미리보기로 확인하세요.", en: "There is no source to preview. Check the canvas preview." },
  sourceLoading: { ko: "원본을 불러오는 중…", en: "Loading the source…" },
  maskLoading: { ko: "필터 마스크를 불러오는 중…", en: "Loading the filter mask…" },
  maskError: {
    ko: "필터 마스크를 읽지 못했어요. 캔버스 미리보기로 확인하세요.",
    en: "Could not read the filter mask. Check the canvas preview.",
  },
  stackSkipped: {
    ko: "작업량 상한을 넘어 효과 스택이 빠진 결과예요(캔버스와 같음)",
    en: "The effect stack is over the work limit and left out (same as the canvas)",
  },
  canvasUnavailable: { ko: "이 브라우저에서는 미리보기를 그릴 수 없어요.", en: "This browser cannot draw the preview." },
  sourceOrigin: {
    ko: "원본 픽셀을 읽지 못했어요(이미지 출처 제한). 캔버스 미리보기로 확인하세요.",
    en: "Could not read the source pixels (image origin restriction). Check the canvas preview.",
  },
  sourcePrepare: {
    ko: "원본을 준비하지 못했어요(메모리 부족 등). 캔버스 미리보기로 확인하세요.",
    en: "Could not prepare the source (for example, out of memory). Check the canvas preview.",
  },
  sourceLoadFailed: {
    ko: "원본 이미지를 불러오지 못했어요. 캔버스 미리보기로 확인하세요.",
    en: "Could not load the source image. Check the canvas preview.",
  },
  workerRequired: {
    ko: "이 브라우저에서는 이 작업량을 대화상자 안에서 계산할 수 없어요. 캔버스 미리보기로 확인하세요.",
    en: "This browser cannot compute this much work inside the dialog. Check the canvas preview.",
  },
  computeFailed: {
    ko: "미리보기를 계산하지 못했어요. 캔버스 미리보기로 확인하세요.",
    en: "Could not compute the preview. Check the canvas preview.",
  },
} as const satisfies Readonly<Record<string, { readonly ko: string; readonly en: string }>>;

export type StudioFilterGalleryPreviewCopyKey = keyof typeof PREVIEW_COPY;

const KEY_PREFIX = "studio.filterGallery.preview.";
const COPY_ENTRIES = Object.entries(PREVIEW_COPY);

registerI18nLocaleEntries("ko", Object.fromEntries(COPY_ENTRIES.map(([name, copy]) => [`${KEY_PREFIX}${name}`, copy.ko])));
registerI18nLocaleEntries("en", Object.fromEntries(COPY_ENTRIES.map(([name, copy]) => [`${KEY_PREFIX}${name}`, copy.en])));

/** 현재 언어의 미리보기 문구. 번역이 없으면 한국어 기본값을 쓴다. */
export function studioFilterGalleryPreviewCopy(
  key: StudioFilterGalleryPreviewCopyKey,
  values?: Readonly<Record<string, string | number>>,
): string {
  const text = resolveTranslationForDisplay(getLang(), `${KEY_PREFIX}${key}`, FALLBACK_CHAIN, PREVIEW_COPY[key].ko);
  return values ? formatI18nTemplate(text, values) : text;
}
