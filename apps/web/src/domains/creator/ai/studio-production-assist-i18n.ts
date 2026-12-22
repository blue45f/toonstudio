/**
 * 제작 보조(프로덕션 감수) 표면의 ko/en 문구 사전.
 *
 * 모델을 부르지 않은 기본 템플릿이 고정 점수(제복/문장 97%·날씨 96%)나 '원천 차단해요' 같은 보장 문구를 내세우지 않게,
 * 기본 템플릿은 점검 목록과 확인할 거리로 보이고 점수는 AI 감수 결과일 때만 'AI 감수 결과'로 밝혀 보인다(REA 12 후속).
 * 마스터 카드 연출 코칭 띠(border·grip)는 AI가 대본을 읽고 답했을 때만 보이며 점수가 없다. 실시간 감수를 눌렀는데 연결이 없거나 호출이
 * 실패해 기본 템플릿이 돌아오면, 그 사실과 다음 행동을 role="status" 알림으로 보인다.
 *
 * `registerI18nLocaleEntries`로 ko/en 키를 등록한다(studio-lora-style-i18n.ts와 같은 지연 등록 패턴). 화면은
 * `t(key, 한국어 기본 문구)`나 `["키", "기본 문구"]` 문구 표로 부르므로 기본 문구는 아래 ko 값과 같아야 한다. 이 문구를
 * 그리는 청크가 이 모듈을 side-effect import 해서 그 청크가 평가될 때 동기로 등록된다. 기본 템플릿 요약은 스키마 모듈
 * (assist/assist-webtoon-production-schemas)이 키 표로 내보내 템플릿 데이터와 화면이 같은 문구를 쓴다.
 *
 * 스튜디오 JSON 팩(키 수 래칫)에는 넣지 않는다. 자리표시는 `{이름}`이다. 키 짝·자리표시·실제 참조·기본 문구 일치는
 * studio-production-assist-i18n.test.ts가 고정한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  "studio.productionAssist.liveFailed": "AI 실시간 감수를 받지 못해 기본 템플릿을 보여 드려요. AI 연결을 확인해 보고 실시간 감수를 다시 실행해 보세요.",
  "studio.productionAssist.wardrobe.checklistTitle": "다중 인물·군중 제복/문장 점검 목록 (기본 템플릿 · 점수 없음)",
  "studio.productionAssist.wardrobe.liveScore": "AI 감수 결과 · 제복/문장 규율 준수도 {score}%",
  "studio.productionAssist.wardrobe.templateSummary": "아래 복식 규칙은 예시 템플릿이에요. 주연·조연·배경 엑스트라의 소속, 계급장(견장 줄 수), 가문 휘장 위치가 컷마다 섞이지 않는지 내 설정에 맞춰 확인해 보세요.",
  "studio.productionAssist.weather.checklistTitle": "날씨·젖은 모발/의상·그림자 길이 점검 목록 (기본 템플릿 · 점수 없음)",
  "studio.productionAssist.weather.liveScore": "AI 감수 결과 · 날씨·젖음·그림자 길이 연속성 {score}%",
  "studio.productionAssist.weather.templateSummary": "아래 컷별 수치는 예시 템플릿이에요. 비를 맞은 뒤 다음 컷에서 머리카락과 옷이 갑자기 마르지 않는지, 빗줄기 각도와 시간에 따른 그림자 길이가 거꾸로 가지 않는지 컷마다 확인해 보세요.",
  "studio.productionAssist.cutLabel": "컷 {cut}",
  "studio.productionAssist.border.title": "컷 테두리와 여백",
  "studio.productionAssist.border.frame.rectangle": "네모난 컷",
  "studio.productionAssist.border.frame.diagonal": "비스듬한 컷",
  "studio.productionAssist.border.frame.fullBleed": "테두리 없이 화면 가득",
  "studio.productionAssist.border.frame.inset": "겹쳐 넣은 작은 컷",
  "studio.productionAssist.border.frame.shattered": "깨진 테두리",
  "studio.productionAssist.border.tilt": "기울기 {degrees}°",
  "studio.productionAssist.border.thickness": "테두리 {px}px",
  "studio.productionAssist.border.gutter": "아래 여백 {px}px",
  "studio.productionAssist.border.popOut": "컷 밖으로",
  "studio.productionAssist.grip.title": "손에 쥐는 물건",
  "studio.productionAssist.grip.hand.right": "오른손",
  "studio.productionAssist.grip.hand.left": "왼손",
  "studio.productionAssist.grip.hand.both": "두 손",
  "studio.productionAssist.grip.none": "대본에 손에 쥐는 물건이 나오지 않아요.",
});

registerI18nLocaleEntries("en", {
  "studio.productionAssist.liveFailed": "The live AI check could not be completed, so the basic template is shown instead. Check your AI connection and run the live check again.",
  "studio.productionAssist.wardrobe.checklistTitle": "Cast and crowd uniform and crest checklist (basic template · no score)",
  "studio.productionAssist.wardrobe.liveScore": "AI check result · uniform and crest rule compliance {score}%",
  "studio.productionAssist.wardrobe.templateSummary": "The uniform rules below are a sample template. Check against your own setting that the affiliation, rank insignia (epaulette stripes) and family crest position of the leads, supporting cast and background extras do not get mixed up from cut to cut.",
  "studio.productionAssist.weather.checklistTitle": "Weather, wet hair and clothes, and shadow length checklist (basic template · no score)",
  "studio.productionAssist.weather.liveScore": "AI check result · weather, wetness and shadow length continuity {score}%",
  "studio.productionAssist.weather.templateSummary": "The per-cut values below are a sample template. Check in every cut that hair and clothes do not suddenly dry after the rain, and that the rain angle and the shadow length over time do not run backwards.",
  "studio.productionAssist.cutLabel": "Cut {cut}",
  "studio.productionAssist.border.title": "Panel borders and gutters",
  "studio.productionAssist.border.frame.rectangle": "rectangular panel",
  "studio.productionAssist.border.frame.diagonal": "slanted panel",
  "studio.productionAssist.border.frame.fullBleed": "borderless, full width",
  "studio.productionAssist.border.frame.inset": "small overlapping panel",
  "studio.productionAssist.border.frame.shattered": "broken border",
  "studio.productionAssist.border.tilt": "tilt {degrees}°",
  "studio.productionAssist.border.thickness": "border {px}px",
  "studio.productionAssist.border.gutter": "gutter below {px}px",
  "studio.productionAssist.border.popOut": "breaking out of the panel:",
  "studio.productionAssist.grip.title": "Hand-held object",
  "studio.productionAssist.grip.hand.right": "right hand",
  "studio.productionAssist.grip.hand.left": "left hand",
  "studio.productionAssist.grip.hand.both": "both hands",
  "studio.productionAssist.grip.none": "No one holds an object in this script.",
});
