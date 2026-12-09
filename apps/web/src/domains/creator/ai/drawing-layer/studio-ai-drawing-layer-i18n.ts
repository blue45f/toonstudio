import { registerI18nLocaleEntries, translateNow, useT } from "@/shared/lib/i18n";

export const STUDIO_AI_DRAWING_COPY = {
  title: ["AI 선화·그림자", "AI line art and shadows"],
  mode: ["만들 결과", "Output"],
  lineart: ["AI 선따기", "AI line art"],
  lineartStyle: ["선화 방식", "Line-art method"],
  lineartBasic: ["기본", "Basic"],
  lineartPreserve: ["원본 보존", "Preserve source"],
  lineartPreserveHint: ["원본의 선 위치와 윤곽을 기준으로 선을 다듬고, 떨어진 위치의 새 선은 제외해요. 선이 없는 단색 이미지는 사용할 수 없으며 원본 레이어는 유지돼요.", "Refine lines around the original strokes and contours; remove new lines away from them. Uniform images without contours cannot use this method. The source layer stays unchanged."],
  shadow: ["AI 그림자", "AI shadows"],
  lineartHint: ["선택한 입력을 일반 이미지 참조 AI로 다시 그린 뒤 흰 배경의 회색 선화 PNG로 만들어요. 선과 세부 묘사가 달라질 수 있어요.", "A general image-reference model redraws the input, then the result becomes grayscale line art on white. Lines and details may change."],
  shadowHint: ["일반 이미지 참조 AI로 그림자 전용 매트를 요청하고, 흑색·투명 PNG로 변환해요. 원본 RGB를 섞지 않아요. 그림자 위치와 형태는 직접 확인해 주세요.", "A general image-reference model generates a shadow-only matte, which becomes a black transparent PNG. Original RGB is not mixed in. Check shadow placement and shapes yourself."],
  scope: ["보낼 입력 범위", "Input to send"],
  selected: ["선택한 이미지", "Selected image"],
  visible: ["보이는 원고", "Visible manuscript"],
  scopeHint: ["현재 페이지 좌표로 합성해요. 숨긴 레이어와 화면 체커·선택 표시는 제외해요. 지원하지 않는 효과가 있으면 전송하지 않아요.", "Capture uses current page coordinates. Hidden layers, checkerboards, and selection controls are excluded. Unsupported effects stop the request."],
  selectedHint: ["선택 이미지만 문서 위치·변형·마스크를 반영해 단독으로 렌더해요. 아래 레이어에 의존하는 효과는 먼저 확정해 주세요.", "The selected image is rendered alone with its document position, transforms, and masks. Resolve effects that depend on lower layers first."],
  direction: ["빛이 오는 쪽", "Light direction"],
  topLeft: ["왼쪽 위", "Upper left"],
  topRight: ["오른쪽 위", "Upper right"],
  left: ["왼쪽", "Left"],
  right: ["오른쪽", "Right"],
  preparing: ["보낼 원고를 준비하는 중…", "Preparing the manuscript input…"],
  source: ["AI에 보낼 실제 입력", "Actual input sent to AI"],
  preview: ["새 레이어 결과 미리보기", "New-layer result preview"],
  transfer: ["위 입력 전체가 ToonStudio 서버를 거쳐 Cloudflare Workers AI로 전송돼요. 로그인이 필요하고 생성 한 번에 무료 장수를 사용해요.", "The complete input shown above goes through ToonStudio to Cloudflare Workers AI. Sign-in is required and each generation uses the free image quota."],
  rights: ["입력에 보이는 모든 그림·글을 AI로 보낼 권리와 허락이 있어요.", "I have the rights and permission to send all visible artwork and text in this input to AI."],
  signedOut: ["로그인한 뒤 생성할 수 있어요.", "Sign in before generating."],
  unavailable: ["이미지 참조 AI 또는 현재 원고 캡처를 사용할 수 없어요.", "Image-reference AI or manuscript capture is unavailable."],
  locked: ["마스터 편집·검토 잠금·공동 작업 잠금을 해제한 뒤 다시 시도해 주세요.", "Leave master editing and release review or collaboration locks, then try again."],
  selectedRequired: ["보이는 이미지 레이어를 선택하거나 입력 범위를 보이는 원고로 바꿔 주세요.", "Select a visible image layer or switch the input to Visible manuscript."],
  empty: ["입력에 보이는 그림이 없어요. 원고를 확인해 주세요.", "There is no visible artwork in the input. Check the manuscript."],
  unsupported: ["이 원고의 효과를 정확히 캡처할 수 없어 전송하지 않았어요. 필요한 레이어를 래스터로 확정한 뒤 다시 준비해 주세요.", "The manuscript effects could not be captured exactly, so nothing was sent. Resolve the affected layers to raster, then prepare again."],
  changed: ["입력 범위·문서·그림이 바뀌어 이전 결과를 적용하지 않았어요. 다시 준비해 주세요.", "The input scope, document, or artwork changed. The previous result was not applied. Prepare again."],
  invalid: ["이미지 형식·크기·픽셀을 확인할 수 없어요. 다른 입력으로 대체하지 않았어요.", "The image format, size, or pixels could not be validated. No other input was substituted."],
  emptyResult: ["AI가 유효한 선화·그림자 매트를 주지 않았어요. 원본은 그대로예요.", "AI did not return a valid line-art or shadow matte. The original is unchanged."],
  cancelled: ["취소했어요. 생성이 시작된 뒤라면 무료 장수가 사용될 수 있어요.", "Cancelled. The free quota may be used if generation already started."],
  busy: ["다른 이미지 AI 작업이 끝난 뒤 다시 시도해 주세요.", "Wait for the other image AI request to finish."],
  quota: ["무료 장수를 모두 썼거나 요청이 잠시 제한돼 있어요.", "The free quota is exhausted or requests are temporarily limited."],
  rightsRequired: ["전송할 입력의 권리와 허락을 먼저 확인해 주세요.", "Confirm rights and permission for this input before sending it."],
  ready: ["결과를 확인한 뒤에만 새 레이어로 넣어요.", "Review the result before adding it as a new layer."],
  rendering: ["AI 결과를 기다리는 중…", "Waiting for the AI result…"],
  regenerate: ["다시 준비", "Prepare again"],
  generate: ["미리보기 생성", "Generate preview"],
  apply: ["새 레이어로 넣기", "Add as a new layer"],
  discard: ["결과 버리기", "Discard result"],
  cancel: ["취소", "Cancel"],
  close: ["닫기", "Close"],
  applied: ["새 레이어를 넣었어요. 되돌리기 한 번으로 제거할 수 있어요.", "Added the new layer. One undo removes it."],
  refused: ["지금은 원고를 수정할 수 없어요. 저장·잠금 상태를 확인해 주세요.", "The manuscript cannot be changed now. Check saving and lock status."],
  preserve: ["원본 레이어는 그대로 두고 페이지 크기의 새 레이어 하나만 추가해요. 선화는 흰 배경, 그림자는 독립 투명 오버레이예요.", "Original layers are preserved and one page-sized layer is added. Line art has a white background; shadows are an independent transparent overlay."],
  quality: ["이 도구는 전용 선따기·그림자 모델이나 픽셀 정합을 보장하지 않아요. 미리보기에서 결과를 확인해 주세요.", "This tool does not guarantee a dedicated line-art/shadow model or pixel-perfect alignment. Review the preview."],
} as const;

export type StudioAiDrawingCopyKey = keyof typeof STUDIO_AI_DRAWING_COPY;
for (const [locale, index] of [["ko", 0], ["en", 1]] as const) {
  registerI18nLocaleEntries(locale, Object.fromEntries(Object.entries(STUDIO_AI_DRAWING_COPY).map(([key, value]) => ["studio.aiDrawingLayer." + key, value[index]])));
}
export function studioAiDrawingText(key: StudioAiDrawingCopyKey): string {
  return translateNow("studio.aiDrawingLayer." + key, STUDIO_AI_DRAWING_COPY[key][0]);
}
export function useStudioAiDrawingText() {
  const t = useT();
  return (key: StudioAiDrawingCopyKey) => t("studio.aiDrawingLayer." + key, STUDIO_AI_DRAWING_COPY[key][0]);
}
