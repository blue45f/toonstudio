/**
 * LT 변환 대화 상자와 사진 선화 배경 패널의 ko/en 문구 사전. 닫기·원본·미리보기 키(studio.ltConvert.close·tabOriginal·preview)는
 * 선화 추출 대화 상자(StudioOnnxLineExtractPanel)도 함께 쓴다. 그 대화 상자 고유 문구(studio.lineExtract.*)는
 * studio-manuscript-line-labels.ts가 계속 맡는다.
 *
 * 세 화면은 `t(key, 한국어 기본 문구)`로 문구를 부르지만 키가 어느 사전에도 없어서, 영어를 비롯한 한국어 밖의 화면에도
 * 한국어 기본 문구가 그대로 보였다. `registerI18nLocaleEntries`로 ko/en 키를 등록하고(ai/studio-free-image-layer-edit-i18n.ts와
 * 같은 지연 등록 패턴), 문구를 그리는 화면이 이 모듈을 side-effect import 해서 그 청크가 평가될 때 동기로 등록된다.
 * ko 값은 소스의 한국어 기본 문구와 같아야 한다. `{v0}` 자리는 화면이 `.replace("{v0}", …)`로 채운다.
 *
 * ko/en 밖의 로케일은 폴백 사슬(en → ko)을 따른다. 스튜디오 JSON 팩(키 수 래칫)에는 넣지 않는다.
 * 키 짝·자리표시·실제 참조·기본 문구 일치는 studio-lt-convert-i18n.test.ts가 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  // LT 변환 대화 상자 (StudioLtConvertDialog) · 닫기·원본·미리보기는 StudioOnnxLineExtractPanel도 씀
  "studio.ltConvert.title": "LT 변환",
  "studio.ltConvert.description": "3D 뷰 또는 이미지를 선화 레이어와 톤 레이어로 분리해요.",
  "studio.ltConvert.close": "닫기",
  "studio.ltConvert.preview": "미리보기",
  "studio.ltConvert.tabOriginal": "원본",
  "studio.ltConvert.tabLine": "선화",
  "studio.ltConvert.tabTone": "톤",
  "studio.ltConvert.capturing": "소스를 불러오는 중…",
  "studio.ltConvert.sourceFailed": "소스를 불러오지 못했어요.",
  "studio.ltConvert.importImage": "이미지 파일 불러오기",
  "studio.ltConvert.previewCanvas": "LT 변환 미리보기",
  "studio.ltConvert.toneDensity": "톤 농도",
  "studio.ltConvert.toneDensityValue": "{v0}단계",
  "studio.ltConvert.lineThickness": "선 굵기",
  "studio.ltConvert.lineThicknessValue": "{v0}px",
  "studio.ltConvert.lineThreshold": "선 임계값",
  "studio.ltConvert.screentone": "도트 스크린톤",
  "studio.ltConvert.edgeThinning": "선 세선화 (NMS)",
  "studio.ltConvert.extractBlackFill": "먹베타 추출",
  "studio.ltConvert.blackFillThreshold": "먹베타 임계값",
  "studio.ltConvert.depthAttenuation": "Z-Depth 깊이 감쇠 (1.8 / 1.1 / 0.5px)",
  "studio.ltConvert.alphaCutoutMask": "유리·철망 알파 컷아웃 마스크 패스 분리",
  "studio.ltConvert.applyNote": "적용하면 선화와 톤, 2개의 레이어가 생성돼요.",
  "studio.ltConvert.cancel": "취소",
  "studio.ltConvert.applyVectorLine": "주선을 벡터로 적용",
  "studio.ltConvert.downloadLine": "선화 PNG 저장",
  "studio.ltConvert.downloadTone": "톤 PNG 저장",
  "studio.ltConvert.addingLayers": "레이어 추가 중…",
  "studio.ltConvert.applyLayers": "원고에 선화·톤 추가",
  "studio.ltConvert.convertFailed": "변환에 실패했어요.",
  "studio.ltConvert.vectorLineEmpty": "벡터로 남길 주선을 찾지 못했어요.",
  "studio.ltConvert.vectorLineApplied": "주선 {v0}개를 편집 가능한 벡터 패스로 남겼어요.",
  // 사진 선화 배경 (StudioPhotoLtBackgroundPanel)
  "studio.photoLtBackground.title": "사진으로 선화 배경 만들기",
  "studio.photoLtBackground.description": "사진 한 장을 선화 배경으로 바꿔 캔버스 맨 뒤에 깔아요. 원본 사진은 바뀌지 않아요.",
  "studio.photoLtBackground.pickPhoto": "사진 고르기",
  "studio.photoLtBackground.emptyHint": "배경으로 쓸 사진 한 장을 골라 주세요",
  "studio.photoLtBackground.decoding": "사진을 읽는 중…",
  "studio.photoLtBackground.decodeFailed": "사진을 읽지 못했어요.",
  "studio.photoLtBackground.retry": "다른 사진 고르기",
  "studio.photoLtBackground.preview": "선화 배경 미리보기",
  "studio.photoLtBackground.presetGroup": "선화 느낌",
  "studio.photoLtBackground.includeTone": "명암(톤)도 함께 깔기",
  "studio.photoLtBackground.fitGroup": "캔버스에 맞추는 법",
  "studio.photoLtBackground.fitCover": "꽉 채우기",
  "studio.photoLtBackground.fitContain": "전체 보이기",
  "studio.photoLtBackground.changePhoto": "사진 바꾸기",
  "studio.photoLtBackground.place": "선화 배경으로 배치",
  "studio.photoLtBackground.placed": "선화 배경을 캔버스에 배치했어요 (레이어 {v0}개)",
  "studio.photoLtBackground.convertFailed": "선화 변환에 실패했어요.",
  "studio.photoLtBackground.placeFailed": "배치에 실패했어요.",
});

registerI18nLocaleEntries("en", {
  // LT 변환 대화 상자 (StudioLtConvertDialog) · 닫기·원본·미리보기는 StudioOnnxLineExtractPanel도 씀
  "studio.ltConvert.title": "LT conversion",
  "studio.ltConvert.description": "Splits a 3D view or an image into a line art layer and a tone layer.",
  "studio.ltConvert.close": "Close",
  "studio.ltConvert.preview": "Preview",
  "studio.ltConvert.tabOriginal": "Original",
  "studio.ltConvert.tabLine": "Line art",
  "studio.ltConvert.tabTone": "Tone",
  "studio.ltConvert.capturing": "Loading the source…",
  "studio.ltConvert.sourceFailed": "Couldn't load the source.",
  "studio.ltConvert.importImage": "Import image file",
  "studio.ltConvert.previewCanvas": "LT conversion preview",
  "studio.ltConvert.toneDensity": "Tone density",
  "studio.ltConvert.toneDensityValue": "Level {v0}",
  "studio.ltConvert.lineThickness": "Line width",
  "studio.ltConvert.lineThicknessValue": "{v0}px",
  "studio.ltConvert.lineThreshold": "Line threshold",
  "studio.ltConvert.screentone": "Dot screentone",
  "studio.ltConvert.edgeThinning": "Line thinning (NMS)",
  "studio.ltConvert.extractBlackFill": "Extract solid blacks",
  "studio.ltConvert.blackFillThreshold": "Solid black threshold",
  "studio.ltConvert.depthAttenuation": "Z-depth line falloff (1.8 / 1.1 / 0.5px)",
  "studio.ltConvert.alphaCutoutMask": "Separate alpha cutout mask pass for glass and wire mesh",
  "studio.ltConvert.applyNote": "Applying creates two layers: line art and tone.",
  "studio.ltConvert.cancel": "Cancel",
  "studio.ltConvert.applyVectorLine": "Apply main lines as vectors",
  "studio.ltConvert.downloadLine": "Save line art PNG",
  "studio.ltConvert.downloadTone": "Save tone PNG",
  "studio.ltConvert.addingLayers": "Adding layers…",
  "studio.ltConvert.applyLayers": "Add line art and tone to the manuscript",
  "studio.ltConvert.convertFailed": "Conversion failed.",
  "studio.ltConvert.vectorLineEmpty": "No main lines were found to keep as vectors.",
  "studio.ltConvert.vectorLineApplied": "Kept {v0} main lines as editable vector paths.",
  // 사진 선화 배경 (StudioPhotoLtBackgroundPanel)
  "studio.photoLtBackground.title": "Make a line art background from a photo",
  "studio.photoLtBackground.description": "Turns one photo into a line art background laid behind everything on the canvas. The original photo isn't changed.",
  "studio.photoLtBackground.pickPhoto": "Choose a photo",
  "studio.photoLtBackground.emptyHint": "Choose one photo to use as the background",
  "studio.photoLtBackground.decoding": "Reading the photo…",
  "studio.photoLtBackground.decodeFailed": "Couldn't read the photo.",
  "studio.photoLtBackground.retry": "Choose another photo",
  "studio.photoLtBackground.preview": "Line art background preview",
  "studio.photoLtBackground.presetGroup": "Line style",
  "studio.photoLtBackground.includeTone": "Add shading (tone) too",
  "studio.photoLtBackground.fitGroup": "Fit to canvas",
  "studio.photoLtBackground.fitCover": "Fill",
  "studio.photoLtBackground.fitContain": "Show all",
  "studio.photoLtBackground.changePhoto": "Change photo",
  "studio.photoLtBackground.place": "Place as line art background",
  "studio.photoLtBackground.placed": "Placed the line art background on the canvas ({v0} layers)",
  "studio.photoLtBackground.convertFailed": "Line art conversion failed.",
  "studio.photoLtBackground.placeFailed": "Placement failed.",
});
