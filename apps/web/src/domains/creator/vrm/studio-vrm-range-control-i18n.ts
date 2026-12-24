/** 조형 · 생성 구역이 함께 쓰는 값 조절 막대의 ko/en 사전. `{label}`은 막대가 받은 이름이다. */
import { defineStudioVrmTexts } from "./studio-vrm-i18n";

export const { useText: useRangeControlText } = defineStudioVrmTexts("studio.vrmRangeControl.", {
  decrease: "{label} 한 단계 줄이기",
  increase: "{label} 한 단계 늘리기",
  exact: "정확한 값",
  exactLabel: "{label} 정확한 값",
  restoreLabel: "{label} 기본값으로 복원",
  restoreHint: "기본값 {value}로 복원",
  reset: "초기화",
}, {
  decrease: "{label}: decrease by one step",
  increase: "{label}: increase by one step",
  exact: "Exact value",
  exactLabel: "{label}: exact value",
  restoreLabel: "{label}: restore the default",
  restoreHint: "Restore the default, {value}",
  reset: "Reset",
});
