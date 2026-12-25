/** 3D 워드로브 · 의상과 신체 색 · 데생 인형 보기 · 서버 공유 포즈 구역의 ko/en 사전. 구역이 평가될 때 동기 등록한다. */
import { defineStudioVrmTexts } from "./studio-vrm-i18n";

import type { StudioVrmGarmentFitReport } from "./studio-vrm-garment-fit";
import type { WardrobeSlot } from "./studio-vrm-wardrobe";

const LAYER_POSE_NOTE_KO = "현재 포즈의 굽힘 여유를 포함한 값이에요.";

export const { useText: useWardrobeText } = defineStudioVrmTexts("studio.vrmWardrobe.", {
  title: "몸 맞춤 3D 워드로브",
  guide: "실제 스킨 골격의 체형을 다시 재고, 팔꿈치·무릎을 지나는 옷은 같은 골격의 혼합 웨이트로 부드럽게 변형해요. 안쪽 옷보다 겉옷이 바깥에 오도록 여유도 맞춰요. 천 물리는 다음 실험 단계이며 지금은 안정적인 포즈 변형과 겹침 예방에 집중해요.",
  fitReady: "몸과 의상 레이어 사이에 권장 여유가 확보됐어요.",
  fitPartialRig: "이 VRM은 일부 휴머노이드 본이 없어 읽을 수 있는 체형과 안전 기준값을 함께 사용했어요.",
  fitFallback: "이 VRM은 체형 치수를 읽지 못해 안전 기준값으로 맞췄어요.",
  fitBody: "{item}이(가) 몸에 {gap}mm 정도 가까워 관절을 크게 굽히면 겹칠 수 있어요.",
  fitPose: "{item}이(가) 현재 포즈에서 {gap}mm의 동작 여유가 부족해요. 자동 맞춤 또는 권장 여유값을 적용해 주세요.",
  fitAdjusted: "{item}에 {gap}mm의 안전 여유를 자동 적용했어요.",
  fitPoseAdjusted: "{item}에 현재 포즈용 {gap}mm 동작 여유를 자동 적용했어요.",
  fitLayer: "{inner}과(와) {outer} 사이 여유가 {gap}mm 부족해요. 겉 의상을 자동 맞춤으로 바꿔 주세요.",
  fitLayerPose: "{inner}과(와) {outer} 사이 여유가 {gap}mm 부족해요. " + LAYER_POSE_NOTE_KO + " 겉 의상을 자동 맞춤으로 바꿔 주세요.",
  applySuggested: "권장 여유값 적용",
  sets: "원클릭 코디 세트",
  takeOff: "해제",
  color: "색",
  slotColor: "{slot} 색상",
  fabric: "소재",
  slotFabric: "{slot} 소재",
  bodyFit: "몸 맞춤",
  slotFitMode: "{slot} 몸 맞춤 방식",
  auto: "자동",
  manual: "직접",
  ease: "여유",
  slotEase: "{slot} 기본 여유",
  easeShown: "겹침을 막기 위해 화면에는 {percent}% 여유로 표시돼요. 저장된 기본값은 바뀌지 않아요.",
  autoHide: "원본 의상 겹침 방지",
  autoHideHint: "같은 부위의 VRM 원본 옷만 자동으로 숨겨요.",
  autoHideLabel: "같은 부위 기존 의상 자동 숨김",
  on: "사용 중",
  off: "꺼짐",
  takeOffAll: "전체 해제",
  itemPreview: "{name} 3D 의상 미리보기",
  setPreview: "{name} 코디 미리보기",
  costumePreview: "{name} 색상 프리셋 미리보기",
  mannequin: "중립 데생 인형 보기",
  mannequinHint: "캐릭터의 텍스처와 발광을 숨기고 명암, 실루엣, 관절만 확인해요. 원래 외형은 언제든 복원돼요.",
  turnOn: "켜기",
  legacyScale: "이전 문서의 장면 배율",
  legacyScaleHint: "이 문서는 예전 키 {height}× · 체격 {width}× 값을 그대로 재생해요. 새 문서의 체형은 아바타 조형 > 체형에서 관절 비율 하나로 편집해요.",
  legacyScaleConvert: "새 체형 편집으로 전환",
  colors: "의상 및 신체 색상 변경",
  colorsHint: "캐릭터의 부위별 색상을 자유롭게 변경해 보세요.",
  costumes: "테마 추천 의상셋",
  parts: "부위별 정밀 채색",
  partTops: "상의/드레스",
  partBottoms: "하의/신발",
  partHair: "머리카락",
  partBody: "피부(몸)",
  partFace: "얼굴",
  pickColor: "{part} 색상 선택",
  hexColor: "{part} HEX 색상",
  resetColors: "색상 초기화",
}, {
  title: "Body-fit 3D wardrobe",
  guide: "Measures the body shape from the skinned skeleton. Clothes that cross the elbows and knees bend smoothly with blended weights from the same skeleton. Ease is adjusted so outerwear stays outside the inner layers. Cloth physics is the next experimental step. For now, the focus is on stable pose deformation and preventing overlap.",
  fitReady: "The body and outfit layers have the recommended ease.",
  fitPartialRig: "This VRM is missing some humanoid bones, so the fit combines the measurements it has with safe defaults.",
  fitFallback: "The body measurements of this VRM could not be read, so the fit uses safe defaults.",
  fitBody: "{item}: about {gap} mm too close to the body. It may overlap when joints bend far.",
  fitPose: "{item}: {gap} mm short on room to move in the current pose. Use auto fit or apply the suggested ease.",
  fitAdjusted: "{item}: {gap} mm of safe ease added automatically.",
  fitPoseAdjusted: "{item}: {gap} mm of ease added automatically for the current pose.",
  fitLayer: "{inner} and {outer}: {gap} mm short on ease between the layers. Switch the outer layer to auto fit.",
  fitLayerPose: "{inner} and {outer}: {gap} mm short on ease between the layers, including the bend in the current pose. Switch the outer layer to auto fit.",
  applySuggested: "Apply suggested ease",
  sets: "One-click outfit sets",
  takeOff: "Take off",
  color: "Color",
  slotColor: "{slot} color",
  fabric: "Fabric",
  slotFabric: "{slot} fabric",
  bodyFit: "Body fit",
  slotFitMode: "{slot} body fit mode",
  auto: "Auto",
  manual: "Manual",
  ease: "Ease",
  slotEase: "{slot} base ease",
  easeShown: "Shown with {percent}% ease to prevent overlap. The saved base value does not change.",
  autoHide: "Prevent overlap with original clothes",
  autoHideHint: "Hides only the VRM’s own clothes on the same body part.",
  autoHideLabel: "Auto-hide original clothes on the same body part",
  on: "On",
  off: "Off",
  takeOffAll: "Take off all",
  itemPreview: "3D outfit preview: {name}",
  setPreview: "Outfit set preview: {name}",
  costumePreview: "Color preset preview: {name}",
  mannequin: "Neutral drawing mannequin view",
  mannequinHint: "Hides the character’s textures and glow so you can check only shading, silhouette, and joints. You can restore the original look at any time.",
  turnOn: "Turn on",
  legacyScale: "Scene scale from an earlier document",
  legacyScaleHint: "This document keeps its earlier values: height {height}× · build {width}×. In new documents, body shape is edited with joint proportions alone, under Sculpt > Body.",
  legacyScaleConvert: "Switch to new body shape editing",
  colors: "Outfit and body colors",
  colorsHint: "Change the color of each part of the character.",
  costumes: "Themed outfit sets",
  parts: "Colors by part",
  partTops: "Top/dress",
  partBottoms: "Bottom/shoes",
  partHair: "Hair",
  partBody: "Skin (body)",
  partFace: "Face",
  pickColor: "{part}: pick a color",
  hexColor: "{part}: HEX color",
  resetColors: "Reset colors",
});

export const { useText: useSharedPosesText } = defineStudioVrmTexts("studio.vrmSharedPoses.", {
  title: "서버 공유 포즈 라이브러리",
  share: "포즈 서버에 공유",
  cancelShare: "공유 취소",
  guide: "다른 웹툰 작가들이 공유한 포즈를 내 캐릭터에 즉시 입히고, 나만의 멋진 포즈를 서버에 올려 공유하세요!",
  retry: "다시 시도",
  author: "작성자: {name}",
  anonymous: "익명",
  downloads: "다운로드 {count}회",
  delete: "포즈 삭제",
  deleteHint: "서버에서 삭제",
  showMore: "더 보기 ({count}개)",
  loadMore: "더 보기",
}, {
  title: "Shared pose library",
  share: "Share pose to server",
  cancelShare: "Cancel sharing",
  guide: "Apply poses shared by other webtoon artists to your character, or upload your own to the server to share.",
  retry: "Try again",
  author: "By {name}",
  anonymous: "Anonymous",
  downloads: "Downloads: {count}",
  delete: "Delete pose",
  deleteHint: "Delete from server",
  showMore: "Show more ({count})",
  loadMore: "Load more",
});

/**
 * 맞춤 점검의 첫 알림을 고른 언어로 만든다. 점검 결과의 `message`는 한국어 정본이라, 종류와 수치로 같은 문장을 다시 짓는다.
 */
export function wardrobeFitText(
  report: Pick<StudioVrmGarmentFitReport, "issues" | "metricSource" | "slots">,
  text: ReturnType<typeof useWardrobeText>,
  names: (id: string) => string,
): string {
  const issue = report.issues[0];
  if (!issue) return text("fitReady");
  const nameAt = (slot: WardrobeSlot | undefined) => {
    const itemId = slot && report.slots[slot]?.itemId;
    return itemId ? names(`item.${itemId}`) : "";
  };
  const [slot, outerSlot] = issue.slots;
  const item = nameAt(slot);
  const millimetres = (metres: number) => Math.max(1, Math.round(metres * 1000));
  const gap = millimetres(issue.estimatedPenetrationM);
  const added = millimetres((slot && report.slots[slot]?.autoAdjustmentM) ?? 0);
  switch (issue.code) {
    case "metric-fallback":
      return text(report.metricSource === "partial-rig" ? "fitPartialRig" : "fitFallback");
    case "body-clearance":
      return text("fitBody", { item, gap });
    case "pose-clearance":
      return text("fitPose", { item, gap });
    case "auto-adjusted":
      return text("fitAdjusted", { item, gap: added });
    case "pose-auto-adjusted":
      return text("fitPoseAdjusted", { item, gap: added });
    case "layer-clearance":
      // 굽힘 여유가 들었는지는 점검 결과의 문장에만 남아 있다.
      return text(issue.message.includes(LAYER_POSE_NOTE_KO) ? "fitLayerPose" : "fitLayer", {
        inner: item,
        outer: nameAt(outerSlot),
        gap,
      });
  }
}
