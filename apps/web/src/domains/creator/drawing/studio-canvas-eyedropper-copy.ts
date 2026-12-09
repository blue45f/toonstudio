import { translateBilingualPair } from "@/shared/lib/i18n-bilingual-copy";
import type { StudioCanvasEyedropperState } from "./studio-canvas-eyedropper-context";

type Translator = (ko: string, en: string) => string;
const COPY = {
  sampling: ["캔버스 색을 가져오는 중…", "Sampling the canvas color…"],
  sampled: ["색을 가져왔어요.", "Color sampled."],
  empty: ["이 위치에 채집할 색이 없어요.", "There is no color to sample at this point."],
  selectLayer: ["먼저 채집할 레이어를 선택해 주세요.", "Select a layer to sample first."],
  hidden: ["현재 레이어가 숨겨져 있어 색을 가져오지 않았어요.", "No color was sampled because the active layer is hidden."],
  excluded: ["현재 레이어가 제외 설정에 해당해 색을 가져오지 않았어요.", "No color was sampled because the active layer is excluded."],
  unsupported: ["현재 문서 효과는 정밀 스포이드에서 지원하지 않아요.", "The precision eyedropper does not support the current document effects."],
  unavailable: ["색을 가져오지 못했어요. 이미지가 준비된 뒤 다시 시도해 주세요.", "The color could not be sampled. Try again after the image is ready."],
  cancelled: ["문서나 채집 조건이 바뀌어 색 채집을 취소했어요.", "Sampling was cancelled because the document or sampling conditions changed."],
  selectedLayer: ["선택한 레이어", "Selected layer"],
  merged: ["표시색", "Displayed color"],
  "active-layer": ["현재 레이어", "Active layer"],
  "top-layer": ["최상위 레이어", "Top layer"],
  sampledLabel: ["채집", "Sample"],
  transparent: ["투명", "Transparent"],
} as const;

export function studioCanvasEyedropperCopy(
  key: keyof typeof COPY,
  translate: Translator = (ko, en) => translateBilingualPair("studio.canvasEyedropper", ko, en),
): string {
  const [ko, en] = COPY[key];
  return translate(ko, en);
}

export function studioCanvasEyedropperStatusCopy(state: StudioCanvasEyedropperState, translate: Translator): string {
  if (state.phase === "idle") return "";
  if (state.phase === "sampled" && state.result?.status === "sampled") {
    return `${studioCanvasEyedropperCopy("sampled", translate)} ${state.result.sample.hex}`;
  }
  if (state.phase === "empty" && state.result?.status === "empty") {
    const key = state.result.reason === "no-active-layer" ? "selectLayer"
      : state.result.reason === "active-layer-hidden" ? "hidden"
      : state.result.reason === "active-layer-excluded" ? "excluded" : "empty";
    return studioCanvasEyedropperCopy(key, translate);
  }
  return studioCanvasEyedropperCopy(state.phase, translate);
}
