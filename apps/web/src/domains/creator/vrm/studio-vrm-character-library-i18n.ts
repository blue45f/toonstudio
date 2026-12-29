/**
 * 캐릭터 라이브러리(캐릭터 탭의 모델 구역)의 ko/en 사전.
 *
 * 번들 모델의 이용 고지는 한국어 정본이 `SAMPLE_VRMS`의 `licenseNotice`다. 고지를 더하면 영어도 여기에 함께 적는다.
 */
import { defineStudioVrmTexts } from "./studio-vrm-i18n";
import { SAMPLE_VRMS } from "./vrm-library";

export const { useText: useCharacterLibraryText } = defineStudioVrmTexts("studio.vrmCharacterLibrary.", {
  title: "캐릭터 라이브러리",
  shown: "표시 {visible}/{total}명",
  chooseFile: "VRM 캐릭터 파일 선택",
  upload: "VRM 업로드",
  conditions: "저장 용량과 모델 이용 조건",
  policy: "기본 캐릭터는 확대해서 품질을 확인한 모델만 보여요. 직접 올렸거나 원고에 쓴 모델은 그대로 남아요. 이용 조건을 확인할 수 없는 모델은 이 기기에서 미리 볼 수 있어요. 조건을 확인할 때까지 모델 파일을 포함한 보관·내보내기·공유는 할 수 없어요.",
  findFree: "무료 VRM·의상 찾기",
  findFreeIntro: "아래 공식/커뮤니티 허브에서 무료 배포 모델을 다운로드해 보세요. 다운로드한 .vrm 파일을 ToonStudio에 자유롭게 추가할 수 있어요.",
  hubDescription: "'Free' 태그가 달린 수많은 고품질 무료 3D 캐릭터 다운로드",
  boothName: "BOOTH (무료 VRM 아바타)",
  boothDescription: "의상, 헤어, 악세사리 등 3D 소스 무료 배포 카탈로그",
  authoring: "더 깊은 원본 모델 제작 · VRoid 가져오기",
  authoringIntro: "ToonStudio의 조형 탭은 현재 VRM 리그를 보존한 빠른 비파괴 편집에 적합해요. 새 스킨 메시·직접 그린 텍스처·VRM 파일 내보내기까지 필요하면 VRoid Studio에서 원본을 만든 뒤 가져오세요.",
  guideTitle: "툰스튜디오 적용 가이드:",
  guideInstall: "PC/Mac 버전 VRoid Studio를 다운로드하여 설치해요.",
  guideCustomize: "원하는 슬롯(얼굴, 체형, 헤어, 옷 등)의 프리셋을 골라 취향대로 커스텀해요.",
  guideExportBefore: "우측 상단 [내보내기(Export)] 아이콘 ➜",
  guideExportAfter: "을 클릭해요.",
  guideUploadBefore: "정보(이름, 라이선스 등)를 입력하고 내보낸",
  guideUploadFile: ".vrm 파일",
  guideUploadAfter: "을 ToonStudio에 업로드해 보세요!",
  authoringDownload: "VRoid Studio 공식 다운로드",
  reload: "라이브러리 다시 불러오기",
  searchPlaceholder: "이름 검색",
  search: "캐릭터 라이브러리 검색",
  recent: "최근 캐릭터",
  noMatch: "\"{query}\"와 일치하는 캐릭터가 없어요.",
  select: "{name} 선택",
  remove: "{name} 삭제",
  licenseDocument: "라이선스 문서",
  scrollForMore: "스크롤하면 자동으로 더 표시 · {count}명 남음",
  scrollForSaved: "스크롤하면 저장된 캐릭터를 이어서 불러와요",
  showMore: "캐릭터 {count}명 더 보기",
  remaining: "· {count}명 남음",
  showFirst: "처음 {count}명만 보기",
}, {
  title: "Character library",
  shown: "Showing {visible} of {total}",
  chooseFile: "Choose VRM character files",
  upload: "Upload VRM",
  conditions: "Storage limits and model terms",
  policy: "Of the built-in characters, only those that passed a close-up visual check are listed. VRM files you upload and models used in existing documents always stay available. You can preview a model on this device even if its terms of use are missing or damaged, but archiving, exporting, and sharing the model file stay blocked until the terms are confirmed.",
  findFree: "Find free VRM models and outfits",
  findFreeIntro: "Download free models from the official and community sites below, then add the .vrm files to ToonStudio.",
  hubDescription: "Free 3D characters, tagged “Free”",
  boothName: "BOOTH (free VRM avatars)",
  boothDescription: "Free 3D outfits, hair, and accessories",
  authoring: "Make your own model · Import from VRoid",
  authoringIntro: "The Sculpt tab in ToonStudio is for quick, non-destructive edits that keep the current VRM rig. If you need new skinned meshes, hand-painted textures, or VRM file export, make the model in VRoid Studio and import it.",
  guideTitle: "How to use it in ToonStudio:",
  guideInstall: "Download and install VRoid Studio for PC or Mac.",
  guideCustomize: "Pick presets for the face, body shape, hair, clothes, and other slots, then adjust them to your taste.",
  guideExportBefore: "Select the Export icon at the top right ➜",
  guideExportAfter: ".",
  guideUploadBefore: "Fill in the details (name, license, and so on), export the",
  guideUploadFile: ".vrm file",
  guideUploadAfter: ", then upload it to ToonStudio.",
  authoringDownload: "Download VRoid Studio (official site)",
  reload: "Reload library",
  searchPlaceholder: "Search names",
  search: "Search the character library",
  recent: "Recent characters",
  noMatch: "No characters match “{query}”.",
  select: "Select {name}",
  remove: "Delete {name}",
  licenseDocument: "License document",
  scrollForMore: "Scroll to show more · {count} left",
  scrollForSaved: "Scroll to load more saved characters",
  showMore: "Show {count} more",
  remaining: "· {count} left",
  showFirst: "Show only the first {count}",
});

const BUNDLED_LICENSE_EN: Readonly<Record<string, string>> = {
  "alicia.label": "Niconi Solid License",
  "alicia.summary": "Alicia Solid · © DWANGO Co., Ltd. — The Niconi Solid License applies. Include this license notice whenever you redistribute the model or reuse it in other work.",
};

export const { useText: useBundledLicenseText } = defineStudioVrmTexts(
  "studio.vrmBundledLicense.",
  Object.fromEntries(SAMPLE_VRMS.flatMap(({ id, licenseNotice }): [string, string][] => (licenseNotice
    ? [[`${id}.label`, licenseNotice.label], [`${id}.summary`, licenseNotice.summary]]
    : []))),
  BUNDLED_LICENSE_EN,
);
