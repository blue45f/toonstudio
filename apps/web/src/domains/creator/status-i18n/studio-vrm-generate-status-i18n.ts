/**
 * 조형 패널 "새 VRM 캐릭터" 구역(표정 편집·헤어 흔들림·의상·아바타 정보) 상태 문구 사전.
 *
 * `registerI18nLocaleEntries`로 ko/en 키를 등록한다. 화면은 `vrmGenerateStatusText(키, …, 한국어 폴백)`
 * 으로 부르므로 키가 없거나 로케일이 비어도 한국어 폴백이 그대로 보인다(studio-frozen5-status-i18n 와
 * 같은 패턴). ko 값은 폴백과 글자 단위로 같고 en 은 신규 번역이며, 두 로케일의 키 집합은 항상 같다
 * (studio-vrm-generate-status-i18n.test.ts 가 고정한다).
 *
 * 차단·실패·빈 상태·완료 안내와 저장 상태만 다룬다. 폼 라벨·본문·표정·흔들림 이름은 주변 조형 패널과
 * 같이 대상이 아니다. 내보내기 검증 사유는 studio-vrm-export-error 의 고정 한글 어휘를 그대로 쓴다.
 */

import {
  FALLBACK_CHAIN,
  getLang,
  registerI18nLocaleEntries,
  resolveTranslationForDisplay,
} from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  "studio.vrmGenerateStatus.generated": "{name} VRM을 만들었습니다. 라이브러리에 넣고 뷰포트에서 미리볼 수 있어요.",
  "studio.vrmGenerateStatus.metaInvalid": "아바타 정보에 고칠 항목이 {count}개 있어요. 위 폼에서 표시된 칸을 채워 주세요.",
  "studio.vrmGenerateStatus.thumbnailMissing": "썸네일로 쓸 이미지를 아직 고르지 않았어요. 이미지를 고르거나 자동·넣지 않음을 골라 주세요.",
  "studio.vrmGenerateStatus.thumbnailUnreadable": "이미지를 읽지 못했어요. 다른 PNG·JPEG 이미지를 골라 주세요.",
  "studio.vrmGenerateStatus.vrm0Unavailable": "VRM 0.0 파일을 만들지 못했어요. 이 캐릭터는 VRM 1.0 파일로 내려받아 주세요.",
  "studio.vrmGenerateStatus.vrm0ModuleUnavailable": "VRM 0.0 변환 도구를 불러오지 못했어요. 인터넷 연결을 확인한 뒤 페이지를 새로 고쳐 주세요. 새로 고치면 VRM 을 다시 만들어야 해요.",
  "studio.vrmGenerateStatus.thumbnailSquareFailed": "정사각형으로 자르지 못했어요. 정사각형 이미지를 골라 주세요.",
  "studio.vrmGenerateStatus.profileMemoryOnly": "기기에 저장할 수 없어 제작자 정보를 이번 화면에서만 유지해요. 닫거나 새로고침하기 전에 내보내기 내용을 확인해 주세요.",
  "studio.vrmGenerateStatus.profileDefaults": "폼을 쓰지 않으면 기본 정보(제작: ToonStudio, 제작자 전용)로 내보냅니다.",
  "studio.vrmGenerateStatus.profileRemembered": "이 기기에 기억해 둔 제작자 정보와 이용 조건을 쓰고 있어요.",
  "studio.vrmGenerateStatus.profileWillRemember": "VRM 을 만들면 제작자 정보와 이용 조건을 이 기기에 기억해 다음 캐릭터에도 씁니다.",
  "studio.vrmGenerateStatus.profileNotRemembered": "제작자 정보를 이 기기에 기억하지 않아요. 이번에 만드는 VRM 에만 들어갑니다.",
  "studio.vrmGenerateStatus.hairSwayNoHair": "흔들릴 헤어가 없어요. 헤어 탭에서 실루엣을 고르면 흔들림을 조율할 수 있습니다.",
  "studio.vrmGenerateStatus.hairSwayNoChains": "이 헤어에는 흔들리는 가닥이 없어요. 더 긴 실루엣을 고르면 흔들림을 조율할 수 있습니다.",
  "studio.vrmGenerateStatus.hairSwayBraidBones": "땋은 머리는 구슬 하나에 본이 하나라 본 수를 바꿀 수 없어요. 구슬 수는 헤어 길이로 정해집니다.",
  "studio.vrmGenerateStatus.skirtLengthFixed": "이 체형은 다리가 짧아 치마 길이를 바꿀 수 없어요. 밑단은 기본 하의 높이에 맞춰집니다.",
  "studio.vrmGenerateStatus.thumbnailShotUnavailable": "이 기기에서는 3D 로 찍을 수 없어 조형 미리보기 그림을 썸네일로 써요.",
  "studio.vrmGenerateStatus.thumbnailShotFailed": "3D 로 찍지 못했어요. VRM 을 만들 때는 조형 미리보기 그림을 썸네일로 써요.",
  "studio.vrmGenerateStatus.customExpressionLimit": "커스텀 표정은 {max}개까지 둘 수 있어요.",
  "studio.vrmGenerateStatus.customExpressionNameEmpty": "이름에는 글자나 숫자가 하나 이상 있어야 해요.",
  "studio.vrmGenerateStatus.customExpressionNameTooLong": "이름은 {max}자까지 쓸 수 있어요.",
  "studio.vrmGenerateStatus.customExpressionNameInvalid": "이름에는 글자·숫자·공백과 _ - . 만 쓸 수 있어요.",
  "studio.vrmGenerateStatus.customExpressionNameReserved": "{name}은(는) VRM 기본 표정 이름이라 쓸 수 없어요.",
  "studio.vrmGenerateStatus.customExpressionNameDuplicate": "다른 커스텀 표정이 이미 {name} 이름을 쓰고 있어요.",
});

registerI18nLocaleEntries("en", {
  "studio.vrmGenerateStatus.generated": "Created the {name} VRM. Add it to the library and preview it in the viewport.",
  "studio.vrmGenerateStatus.metaInvalid": "The avatar info has {count} item(s) to fix. Fill in the highlighted fields in the form above.",
  "studio.vrmGenerateStatus.thumbnailMissing": "No thumbnail image has been picked yet. Pick an image, or choose automatic or none.",
  "studio.vrmGenerateStatus.thumbnailUnreadable": "Could not read the image. Pick a different PNG or JPEG image.",
  "studio.vrmGenerateStatus.vrm0Unavailable": "Could not make the VRM 0.0 file. Download this character as a VRM 1.0 file instead.",
  "studio.vrmGenerateStatus.vrm0ModuleUnavailable": "Could not load the VRM 0.0 converter. Check your connection, then reload the page. After reloading, create the VRM again.",
  "studio.vrmGenerateStatus.thumbnailSquareFailed": "Could not crop the image to a square. Pick a square image.",
  "studio.vrmGenerateStatus.profileMemoryOnly": "Device storage is unavailable, so author information stays on this screen only. Check your export before closing or refreshing.",
  "studio.vrmGenerateStatus.profileDefaults": "If you leave the form untouched, the VRM is exported with the default info (made with ToonStudio, author only).",
  "studio.vrmGenerateStatus.profileRemembered": "Using the author info and usage terms remembered on this device.",
  "studio.vrmGenerateStatus.profileWillRemember": "Creating the VRM remembers your author info and usage terms on this device for your next character.",
  "studio.vrmGenerateStatus.profileNotRemembered": "The author info is not remembered on this device. It only goes into the VRM you create now.",
  "studio.vrmGenerateStatus.hairSwayNoHair": "There is no hair to sway. Pick a silhouette in the Hair tab to tune the sway.",
  "studio.vrmGenerateStatus.hairSwayNoChains": "This hairstyle has no swaying strands. Pick a longer silhouette to tune the sway.",
  "studio.vrmGenerateStatus.hairSwayBraidBones": "Braids carry one bone per bead, so their bone count can't be changed. Hair length sets the number of beads.",
  "studio.vrmGenerateStatus.skirtLengthFixed": "This body has short legs, so the skirt length can't be changed. The hem sits at the default bottoms' height.",
  "studio.vrmGenerateStatus.thumbnailShotUnavailable": "This device can't take a 3D shot, so the shaping preview picture is used as the thumbnail.",
  "studio.vrmGenerateStatus.thumbnailShotFailed": "Could not take the 3D shot. The shaping preview picture will be used as the thumbnail when you create the VRM.",
  "studio.vrmGenerateStatus.customExpressionLimit": "You can keep up to {max} custom expressions.",
  "studio.vrmGenerateStatus.customExpressionNameEmpty": "A name needs at least one letter or number.",
  "studio.vrmGenerateStatus.customExpressionNameTooLong": "Names can be up to {max} characters long.",
  "studio.vrmGenerateStatus.customExpressionNameInvalid": "Names can only use letters, numbers, spaces, and _ - .",
  "studio.vrmGenerateStatus.customExpressionNameReserved": "{name} is a built-in VRM expression name. Pick another name.",
  "studio.vrmGenerateStatus.customExpressionNameDuplicate": "Another custom expression already uses the name {name}.",
});

/** 현재 로케일로 상태 문구를 푼다. 키가 없으면 한국어 폴백을 쓰고 `{이름}` 자리표시를 채운다. */
export function vrmGenerateStatusText(key: string, koFallback: string): string;
export function vrmGenerateStatusText(
  key: string,
  params: Readonly<Record<string, string | number>>,
  koFallback: string,
): string;
export function vrmGenerateStatusText(
  key: string,
  paramsOrFallback: Readonly<Record<string, string | number>> | string,
  koFallback?: string,
): string {
  const params = typeof paramsOrFallback === "string" ? undefined : paramsOrFallback;
  const fallback = typeof paramsOrFallback === "string" ? paramsOrFallback : koFallback ?? "";
  const text = resolveTranslationForDisplay(getLang(), key, FALLBACK_CHAIN, fallback);
  if (!params) return text;
  return text.replace(/\{([A-Za-z0-9_]+)\}/gu, (placeholder, token: string) =>
    Object.hasOwn(params, token) ? String(params[token]) : placeholder,
  );
}
