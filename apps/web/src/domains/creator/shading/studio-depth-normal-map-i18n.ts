import { registerI18nLocaleEntries } from "@/shared/lib/i18n";

registerI18nLocaleEntries("ko", {
  "studio.depthNormal.use": "읽은 형태를 노멀맵으로 사용",
  "studio.depthNormal.creating": "RGB 노멀맵을 만드는 중…",
  "studio.depthNormal.hint": "읽은 형태를 원본 픽셀 크기의 RGB 노멀맵(OpenGL · Y 위)으로 옮겨요. 최대 4,194,304픽셀이며 조명을 적용할 때 문서에 저장돼요.",
  "studio.depthNormal.cancel": "노멀맵 만들기 취소",
  "studio.depthNormal.error.invalid-image": "원본이 4,194,304픽셀을 넘어요. 원본 크기를 줄인 뒤 다시 시도해 주세요.",
  "studio.depthNormal.error.normal-file": "노멀맵 PNG가 20MB를 넘어요. 원본 크기를 줄인 뒤 다시 시도해 주세요.",
  "studio.depthNormal.error.failed": "노멀맵을 만들지 못했어요. 형태를 다시 읽은 뒤 시도해 주세요.",
  "studio.depthNormal.sent": "노멀맵 · 다중 광원에서 조명을 확인하고 적용해 주세요.",
  "studio.depthNormal.received": "읽은 형태의 RGB 노멀맵을 받았어요. OpenGL · Y 위로 조명을 미리 보고 있어요.",
});
registerI18nLocaleEntries("en", {
  "studio.depthNormal.use": "Use the estimated shape as a normal map",
  "studio.depthNormal.creating": "Creating the RGB normal map…",
  "studio.depthNormal.hint": "Convert the estimated shape to an RGB normal map at the original pixel size (OpenGL · Y up). Up to 4,194,304 pixels. It is saved to the document when you apply lighting.",
  "studio.depthNormal.cancel": "Cancel normal map creation",
  "studio.depthNormal.error.invalid-image": "The original exceeds 4,194,304 pixels. Resize it and try again.",
  "studio.depthNormal.error.normal-file": "The normal map PNG exceeds 20MB. Resize the original and try again.",
  "studio.depthNormal.error.failed": "Could not create the normal map. Estimate the shape again and retry.",
  "studio.depthNormal.sent": "Review and apply the lighting in Normal map · Multiple lights.",
  "studio.depthNormal.received": "The RGB normal map is ready. Previewing with OpenGL · Y up.",
});
