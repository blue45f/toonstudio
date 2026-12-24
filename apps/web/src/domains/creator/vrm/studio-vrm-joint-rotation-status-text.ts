import { frozenStatus6Text } from "../status-i18n/studio-runtime-ops-status-i18n";
import { pinOutOfReachText } from "./studio-vrm-pin-status-text";

/** 관절 핸들을 잡았는데 돌릴 수 없을 때, 지금 막고 있는 까닭과 할 수 있는 일. 돌릴 수 있으면 null이다. */
export function jointRotationBlockedText({ webcamActive, idleAnimation, isCapturing, persistentIkReconciling, movingLimb, pinsInPlace }: {
  readonly webcamActive: boolean;
  readonly idleAnimation: boolean;
  readonly isCapturing: boolean;
  /** 고정한 손·발을 바뀐 자세에 다시 맞추는 중인지. */
  readonly persistentIkReconciling: boolean;
  /** 손·발 핸들을 끌고 있는지. */
  readonly movingLimb: boolean;
  /** 고정한 손·발이 모두 제자리에 있는지. */
  readonly pinsInPlace: boolean;
}): string | null {
  if (isCapturing) return frozenStatus6Text("studio.frozenStatus6.vrmJointRotation.capturing", "3D 화면을 캡처하는 중이에요. 끝난 뒤 관절을 돌려 주세요.");
  if (webcamActive) return frozenStatus6Text("studio.frozenStatus6.vrmJointRotation.webcam", "웹캠이 캐릭터를 움직이고 있어요. 표정 탭에서 트래킹을 중지하고 관절을 돌려 주세요.");
  if (idleAnimation) return frozenStatus6Text("studio.frozenStatus6.vrmJointRotation.idle", "대기 모션이 캐릭터를 움직이고 있어요. 「생동감 연출」에서 대기 모션을 끄고 관절을 돌려 주세요.");
  if (persistentIkReconciling) return frozenStatus6Text("studio.frozenStatus6.vrmJointRotation.reconciling", "고정한 손·발을 지금 자세에 맞추는 중이에요. 잠시 뒤 관절을 돌려 주세요.");
  if (movingLimb) return frozenStatus6Text("studio.frozenStatus6.vrmJointRotation.movingLimb", "손·발 핸들을 옮기는 중이에요. 핸들을 놓은 뒤 관절을 돌려 주세요.");
  return pinsInPlace ? null : pinOutOfReachText();
}
