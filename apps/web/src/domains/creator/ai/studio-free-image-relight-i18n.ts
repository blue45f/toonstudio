import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

const COPY: ReadonlyArray<readonly [string, string, string]> = [
  ["open", "AI로 조명 보정", "Relight with AI"],
  ["mode", "조명 보정", "Relight"],
  ["settings", "조명 보정 설정", "Relighting settings"],
  ["preset", "빛의 분위기", "Light mood"],
  ["daylight", "부드러운 낮빛", "Soft daylight"],
  ["sunset", "따뜻한 노을", "Warm sunset"],
  ["moonlight", "차가운 달빛", "Cool moonlight"],
  ["rim", "윤곽을 밝히는 역광", "Rim light"],
  ["direction", "빛이 오는 쪽 · 그림 원본 기준", "Light direction in the source image"],
  ["topLeft", "왼쪽 위", "Upper left"], ["topRight", "오른쪽 위", "Upper right"],
  ["left", "왼쪽", "Left"], ["right", "오른쪽", "Right"], ["front", "앞", "Front"], ["back", "뒤", "Back"],
  ["strength", "보정 강도", "Strength"],
  ["subtle", "은은하게", "Subtle"], ["balanced", "균형 있게", "Balanced"], ["strong", "강하게", "Strong"],
  ["hint", "AI가 그림 전체의 빛과 명암을 다시 그려요. 선과 세부 묘사가 달라질 수 있어요. 결과를 비교한 뒤 새 레이어로 넣고 원본은 숨겨 보관해요.", "AI redraws lighting and shading across the image. Lines and details may change. Compare the result, then add a new layer while keeping the original hidden."],
  ["notice", "그림 전체가 ToonStudio 서버를 거쳐 Cloudflare Workers AI로 전송돼요. 로그인이 필요해요. 결과는 확인 후에만 원고에 넣어요.", "The entire image goes through the ToonStudio server to Cloudflare Workers AI. Sign in to use it. The result is added only after you review it."],
  ["run", "AI 조명 결과 만들기", "Generate relighting preview"],
  ["original", "조명 보정 전 원본", "Original before relighting"],
  ["preview", "AI 조명 보정 결과", "AI relighting result"],
  ["apply", "조명 결과를 새 레이어로 넣기", "Add relighting as a new layer"],
  ["keepOriginal", "적용하면 원본과 기존 조명 출력은 숨겨 보관하고, 새 레이어를 넣어요. 되돌리기 한 번으로 모두 돌아가요.", "Applying hides the original and its existing lighting outputs, then adds a new layer. One undo restores them all."],
  ["layerName", "AI 조명 보정", "AI relighting"],
  ["invalid", "그림이나 조명 설정을 읽지 못했어요. 그림 파일과 설정을 다시 확인해 주세요.", "Couldn't read the image or lighting settings. Check the image file and settings, then try again."],
  ["failed", "조명 결과를 읽지 못했어요. 원본은 그대로예요. 다시 시도해 주세요.", "Couldn't read the relighting result. The original is unchanged. Try again."],
  ["cancelled", "조명 보정을 취소했어요.", "Relighting cancelled."],
];
for (const [locale, index] of [["ko", 1], ["en", 2]] as const) {
  registerI18nLocaleEntries(locale, Object.fromEntries(COPY.map((row) => ["studio.aiRelighting." + row[0], row[index]])));
}
