import { useI18n } from "@/shared/lib/i18n";

/** 기존 포저의 차단 경계에서도 같은 언어로 이유를 설명한다. */
export function useStudioMannequinImportedMessages() {
  const ko = useI18n(state => state.lang).startsWith("ko");
  return {
    bodyLocked: ko ? "가져온 모델의 체형·손가락·절차형 프리셋은 변경할 수 없어요. 관절과 손발 핸들로 포즈를 조정해 주세요."
      : "Body proportions, fingers, and procedural presets are unavailable for this imported model. Adjust its joints or hand and foot handles.",
    poseLocked: ko ? "이 모델에 매핑하지 않은 쇄골 포즈는 적용할 수 없어요. 현재 포즈는 그대로 유지했어요."
      : "This rig has no mapped clavicle for that pose. The current pose is unchanged.",
    restoreFailed: ko ? "저장 모델을 복원하지 못했어요. 현재 장면은 유지돼요. 이 기기에 원본 모델을 다시 가져왔는지 확인해 주세요."
      : "The stored model could not be restored. The current scene is unchanged. Check that the model is available on this device.",
  };
}
