/**
 * AI 조명 보정 화면의 ko/en 문구 사전.
 *
 * 화면은 t(key, 한국어 기본 문구)로 부르므로 키가 없으면 영어 모드에서도
 * 한국어 기본 문구가 그대로 보였다. 이 모듈을 그리는 청크가 side-effect
 * import해 동기 등록한다. ko 값은 화면 기본 문구와 같아야 한다.
 */
import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  "studio.aiRelighting.apply": "조명 결과를 새 레이어로 넣기",
  "studio.aiRelighting.back": "뒤",
  "studio.aiRelighting.balanced": "균형 있게",
  "studio.aiRelighting.daylight": "부드러운 낮빛",
  "studio.aiRelighting.direction": "빛이 오는 쪽 · 그림 원본 기준",
  "studio.aiRelighting.front": "앞",
  "studio.aiRelighting.hint": "AI가 그림 전체의 빛과 명암을 다시 그려요. 선과 세부 묘사가 달라질 수 있어요. 결과를 비교한 뒤 새 레이어로 넣고 원본은 숨겨 보관해요.",
  "studio.aiRelighting.keepOriginal": "적용하면 원본과 기존 조명 출력은 숨겨 보관하고, 새 레이어를 넣어요. 되돌리기 한 번으로 모두 돌아가요.",
  "studio.aiRelighting.left": "왼쪽",
  "studio.aiRelighting.mode": "조명 보정",
  "studio.aiRelighting.moonlight": "차가운 달빛",
  "studio.aiRelighting.notice": "그림 전체가 ToonStudio 서버를 거쳐 Cloudflare Workers AI로 전송돼요. 로그인이 필요해요. 결과는 확인 후에만 원고에 넣어요.",
  "studio.aiRelighting.open": "AI로 조명 보정",
  "studio.aiRelighting.original": "조명 보정 전 원본",
  "studio.aiRelighting.preset": "빛의 분위기",
  "studio.aiRelighting.preview": "AI 조명 보정 결과",
  "studio.aiRelighting.right": "오른쪽",
  "studio.aiRelighting.rim": "윤곽을 밝히는 역광",
  "studio.aiRelighting.run": "AI 조명 결과 만들기",
  "studio.aiRelighting.settings": "조명 보정 설정",
  "studio.aiRelighting.strength": "보정 강도",
  "studio.aiRelighting.strong": "강하게",
  "studio.aiRelighting.subtle": "은은하게",
  "studio.aiRelighting.sunset": "따뜻한 노을",
  "studio.aiRelighting.topLeft": "왼쪽 위",
  "studio.aiRelighting.topRight": "오른쪽 위",
});

registerI18nLocaleEntries("en", {
  "studio.aiRelighting.apply": "Add relight result as a new layer",
  "studio.aiRelighting.back": "Back",
  "studio.aiRelighting.balanced": "Balanced",
  "studio.aiRelighting.daylight": "Soft daylight",
  "studio.aiRelighting.direction": "Light direction · relative to the original image",
  "studio.aiRelighting.front": "Front",
  "studio.aiRelighting.hint": "AI redraws the light and shading across the whole image. Lines and details may change. Compare the result, then add it as a new layer; the original stays hidden and kept.",
  "studio.aiRelighting.keepOriginal": "Applying keeps the original and previous relight output hidden and adds a new layer. One undo brings everything back.",
  "studio.aiRelighting.left": "Left",
  "studio.aiRelighting.mode": "Relight",
  "studio.aiRelighting.moonlight": "Cool moonlight",
  "studio.aiRelighting.notice": "The whole image is sent through the ToonStudio server to Cloudflare Workers AI. Sign-in is required. The result goes into your manuscript only after you check it.",
  "studio.aiRelighting.open": "Relight with AI",
  "studio.aiRelighting.original": "Original before relighting",
  "studio.aiRelighting.preset": "Light mood",
  "studio.aiRelighting.preview": "AI relight result",
  "studio.aiRelighting.right": "Right",
  "studio.aiRelighting.rim": "Rim light outlining the subject",
  "studio.aiRelighting.run": "Create relit result",
  "studio.aiRelighting.settings": "Relight settings",
  "studio.aiRelighting.strength": "Relight strength",
  "studio.aiRelighting.strong": "Strong",
  "studio.aiRelighting.subtle": "Subtle",
  "studio.aiRelighting.sunset": "Warm sunset",
  "studio.aiRelighting.topLeft": "Top left",
  "studio.aiRelighting.topRight": "Top right",
});
