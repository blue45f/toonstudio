/**
 * 원고가 서버에 한 번에 저장할 수 있는 크기를 넘는지 보고, 넘으면 지금 할 수 있는 일을 알린다.
 *
 * 저장·공유·가져오기를 할 때만 쓰므로 편집기가 처음 읽는 파일에 넣지 않고 그때 불러온다.
 */
import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import { STUDIO_API_MAX_JSON_BYTES, StudioApiPayloadSafetyError, studioApiJsonByteLength } from "./api-payload-safety";

/** 한도를 조금 넘은 크기가 한도와 같아 보이지 않게 올림한 MB. */
const megabytes = (bytes: number): string => String(Math.ceil((bytes / 1024 / 1024) * 10) / 10);

/** 서버에 저장하기에 너무 큰 원고를 알리는 글. 한도를 넘지 않으면 null이다. 본문을 다 재기 전이면 `bytes`는 적어도 그만큼이라는 크기다. */
export function studioSaveSizeNotice(bytes: number, maximumBytes = STUDIO_API_MAX_JSON_BYTES): string | null {
  if (bytes <= maximumBytes) return null;
  return translateBilingualPair(
    "studio.saveSizeLimit",
    "저장할 데이터가 {size}MB 이상이라 서버 저장 한도 {limit}MB를 넘어요. 편집과 이 기기 자동 저장은 그대로 돼요. 원고는 작업 파일이나 아카이브 백업으로 보관하고, 게시할 때는 내보내기의 ‘게시 화면으로 바로 보내기’로 완성 그림만 올려 주세요.",
    "This manuscript needs {size} MB or more to save, over the server limit of {limit} MB. Editing and auto-save on this device still work. Keep it as a work file or an archive backup, and publish only the finished pages from Export.",
  ).replace("{size}", megabytes(bytes)).replace("{limit}", megabytes(maximumBytes));
}

/**
 * `value`에 든 그림(`data:` 주소)의 글자 수. 글을 만들지 않고 더하기만 한다.
 *
 * JSON으로 적은 본문은 언제나 이보다 크다. 그래서 이것만으로 한도를 넘으면 저장할 수 없고, 넘지 않으면 본문을 재 봐야 안다.
 */
export function studioEmbeddedDataBytes(value: unknown): number {
  if (typeof value === "string") return value.startsWith("data:") ? value.length : 0;
  // 좌표와 필압은 숫자로 시작하는 긴 목록이라 들여다보지 않는다.
  if (typeof value !== "object" || value === null || (Array.isArray(value) && typeof value[0] === "number")) return 0;
  // 서버가 따로 지닌 마스크는 저장할 때 본문에서 빠진다. 지금 지니고 있는지는 여기서 알 수 없어 세지 않는다.
  const mayDropMask = Object.hasOwn(value, "filterMaskSurfaceId");
  return Object.entries(value).reduce(
    (total, [key, entry]) => (mayDropMask && key === "filterMaskSrc" ? total : total + studioEmbeddedDataBytes(entry)),
    0,
  );
}

/** 그림만으로도 한도를 넘는 원고를 본문을 만들기 전에 거른다. */
export function assertStudioSavePicturesFit(document: unknown): void {
  const notice = studioSaveSizeNotice(studioEmbeddedDataBytes(document));
  if (notice !== null) throw new StudioApiPayloadSafetyError(notice);
}

/** 보내기 직전에 본문을 잰다. */
export function assertStudioApiJsonPayloadSize(value: unknown, maximumBytes = STUDIO_API_MAX_JSON_BYTES): number {
  if (!Number.isSafeInteger(maximumBytes) || maximumBytes < 1) {
    throw new StudioApiPayloadSafetyError("저장 데이터 용량 제한이 올바르지 않아요.");
  }
  const bytes = studioApiJsonByteLength(value);
  const notice = studioSaveSizeNotice(bytes, maximumBytes);
  if (notice !== null) throw new StudioApiPayloadSafetyError(notice);
  return bytes;
}
