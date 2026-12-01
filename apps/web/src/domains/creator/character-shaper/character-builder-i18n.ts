/**
 * 캐릭터 조형 출력 도크의 PNG 저장 버튼과 참고 서랍의 2D 설정화 프리셋 조합 추천 ko/en 문구 사전.
 *
 * 두 화면은 `t(key, 한국어 기본 문구)`로 문구를 부르지만 키가 어느 사전에도 없어서, 영어를 비롯한 한국어 밖의 화면에도
 * 한국어 기본 문구가 그대로 보였다. `registerI18nLocaleEntries`로 ko/en 키를 등록하고(ai/studio-free-image-layer-edit-i18n.ts와
 * 같은 지연 등록 패턴), 두 화면이 이 모듈을 side-effect import 해서 그 청크가 평가될 때 동기로 등록된다. ko 값은 소스의
 * 한국어 기본 문구와 같아야 한다. 같은 네임스페이스의 나머지 키는 스튜디오 JSON 팩(character)이 맡는다.
 *
 * ko/en 밖의 로케일은 폴백 사슬(en → ko)을 따른다. 스튜디오 JSON 팩(키 수 래칫)에는 넣지 않는다.
 * 키 짝·자리표시·실제 참조·기본 문구 일치는 character-builder-i18n.test.ts가 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  // 출력 도크 (CharacterShaperOutputDock)
  "studio.character.workspace.savePng": "저장",
  // 참고 서랍 (CharacterShaperReferenceDrawer)
  "studio.character.reference.comboSection": "2D 설정화 프리셋 조합 추천",
  "studio.character.reference.comboTitle": "2D 설정화 AI 프리셋 추천",
  "studio.character.reference.comboNote": "기기 안에서 실루엣과 색을 분석해 체형, 헤어, 의상 프리셋을 골라요. 서버로 보내지 않아요.",
  "studio.character.reference.comboAnalyzing": "설정화를 분석하는 중",
  "studio.character.reference.comboApplyOne": "이 프리셋 적용",
  "studio.character.reference.comboApplyAll": "조합 전체 적용",
  "studio.character.reference.browseManually": "프리셋 직접 고르기",
  "studio.character.reference.comboRetry": "다시 분석",
});

registerI18nLocaleEntries("en", {
  // 출력 도크 (CharacterShaperOutputDock)
  "studio.character.workspace.savePng": "Save",
  // 참고 서랍 (CharacterShaperReferenceDrawer)
  "studio.character.reference.comboSection": "Preset combination suggestions from a 2D character sheet",
  "studio.character.reference.comboTitle": "AI preset suggestions from a 2D character sheet",
  "studio.character.reference.comboNote": "Analyzes the silhouette and colors on this device to pick body, hair and outfit presets. Nothing is sent to a server.",
  "studio.character.reference.comboAnalyzing": "Analyzing the character sheet",
  "studio.character.reference.comboApplyOne": "Apply this preset",
  "studio.character.reference.comboApplyAll": "Apply the whole combination",
  "studio.character.reference.browseManually": "Choose presets yourself",
  "studio.character.reference.comboRetry": "Analyze again",
});
