/** 3D 화면 아래에 뜨는 접지 · 균형 경고의 ko/en 사전. `…Hint`는 넓은 화면에서 뒤에 붙는 해결 방법이다. */
import { defineStudioVrmTexts } from "./studio-vrm-i18n";
import type { StudioVrmPoseBalanceWarning } from "./studio-vrm-pose-balance";

type BalanceTextId = StudioVrmPoseBalanceWarning | `${StudioVrmPoseBalanceWarning}Hint`;

export const { useText: useStudioVrmPoseBalanceText } = defineStudioVrmTexts("studio.vrmPoseBalance.", {
  buried: "몸이 바닥 아래로 파고들었어요.",
  buriedHint: "「발 접지·균형 맞춤」으로 올려 보세요.",
  airborne: "바닥에 닿은 곳이 없어요.",
  airborneHint: "공중 포즈가 아니면 발을 바닥에 붙여 보세요.",
  offSupport: "무게중심이 지지 범위를 벗어났어요.",
  offSupportHint: "넘어질 수 있는 포즈예요.",
  nearEdge: "무게중심이 지지 범위 가장자리에 가까워요.",
  nearEdgeHint: "발 위치를 넓히면 안정돼요.",
  footLifted: "한쪽 발이 바닥에서 살짝 떠 있어요.",
  footLiftedHint: "발을 바닥까지 내려 보세요.",
  handBuried: "손이 몸에 파묻혀 보여요.",
  handBuriedHint: "조금 떼어 보세요.",
} satisfies Readonly<Record<BalanceTextId, string>>, {
  buried: "The body sinks below the floor.",
  buriedHint: "Raise it with “Plant the feet and balance”.",
  airborne: "Nothing touches the floor.",
  airborneHint: "Unless this is a midair pose, put the feet on the floor.",
  offSupport: "The center of gravity is outside the support area.",
  offSupportHint: "This pose could fall over.",
  nearEdge: "The center of gravity is near the edge of the support area.",
  nearEdgeHint: "A wider stance is steadier.",
  footLifted: "One foot is slightly off the floor.",
  footLiftedHint: "Lower it to the floor.",
  handBuried: "A hand looks buried in the body.",
  handBuriedHint: "Move it away a little.",
});
