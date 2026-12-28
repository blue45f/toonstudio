import { useLayoutEffect, useMemo } from "react";
import { useShallow } from "zustand/react/shallow";

import { resolveStudioVrmGripLocks } from "./studio-vrm-auto-grip-authority";
import { usesDefaultFittedThumbGrip } from "./studio-vrm-microphone-grip";
import { createStudioVrmGripIntent } from "./studio-vrm-grip-settlement";
import { idleGripClearanceItems } from "./studio-vrm-idle-grip-body-clearance";
import { mergeWardrobeCostumeVisibility } from "./studio-vrm-wardrobe";

import type { AutoGripFingerOverrides, VrmPropRigMetrics } from "./studio-vrm-prop-rig";
import type { StudioVrmPropArmLocks } from "./studio-vrm-prop-arm-locks";
import type { PropInstance } from "./studio-vrm-props";
import type { VRM } from "@pixiv/three-vrm";

function createGripFrameIntent(
  vrm: VRM, eligible: readonly PropInstance[], locked: readonly string[], rigRevision: number | undefined,
) {
  // 한 장착 세대가 자기 대기자를 소유한다. 같은 VRM이라도 이전 세대의 캡처를 완료할 수 없다.
  return { ...createStudioVrmGripIntent(vrm), eligible, locked, rigRevision };
}

/** 잠금 결과가 같으면 손끝 보정을 해제하거나 장착을 다시 시작하지 않는다. */
export function useStudioVrmGripLocks<T extends string>(locked: readonly T[], grip: AutoGripFingerOverrides) {
  const select = useShallow((names: readonly T[]) => resolveStudioVrmGripLocks(names, grip));
  return select(locked);
}

type CostumeVisibility = {
  costumeState: Parameters<typeof mergeWardrobeCostumeVisibility>[0];
  wardrobeState: Parameters<typeof mergeWardrobeCostumeVisibility>[1];
  costumeMeshes: Parameters<typeof mergeWardrobeCostumeVisibility>[2];
  wardrobeAutoHide: boolean;
  wardrobeSurfaceReceipts?: Readonly<Partial<Record<string, { readonly mode: string; readonly signature: string }>>>;
};

export function useStudioVrmGripVisibility(host: CostumeVisibility, enabled: boolean) {
  const { costumeState, wardrobeState, costumeMeshes, wardrobeAutoHide, wardrobeSurfaceReceipts } = host;
  return useMemo(() => {
    if (!enabled) return;
    const surfaces = Object.entries(wardrobeSurfaceReceipts ?? {})
      .sort(([a], [b]) => a.localeCompare(b))
      .flatMap(([slot, receipt]) => receipt ? [[slot, receipt.mode, receipt.signature]] : []);
    if (!costumeMeshes?.length && !surfaces.length) return;
    // 실제 의상 부착·핏이 완료된 receipt도 포함한다. 원본 의상의 가림 목록이 같아도 새 표면을 탐색한다.
    const hidden = costumeMeshes?.length
      ? mergeWardrobeCostumeVisibility(costumeState, wardrobeState, costumeMeshes, wardrobeAutoHide).hidden.sort()
      : [];
    return JSON.stringify([hidden, surfaces]);
  }, [costumeMeshes, costumeState, wardrobeAutoHide, enabled, wardrobeState, wardrobeSurfaceReceipts]);
}

export function useStudioVrmGripIntent(
  vrm: VRM | null, items: readonly PropInstance[], metrics: VrmPropRigMetrics,
  locked: readonly string[], poseId: string | undefined, rigRevision: number | undefined,
  armLocks: StudioVrmPropArmLocks = null, visibility?: string,
) {
  const eligible = useMemo(() => vrm ? idleGripClearanceItems(items, metrics, poseId)
    .filter(item => armLocks !== "both" && armLocks !== item.bone) : [],
  [vrm, items, metrics, poseId, armLocks]);
  // 색만 바꾸거나 팔을 고정한 경우에는 캡처 대기를 다시 시작하지 않는다.
  const costume = eligible.length ? visibility : undefined;
  const intent = useMemo(() => {
    if (!vrm) return undefined;
    // 팔을 옮기지 않는 소품도 손가락별 표면 탐색과 완성 프레임 대기가 필요하다.
    if (!eligible.length && !items.some(item => usesDefaultFittedThumbGrip(item, metrics))) return undefined;
    return { ...createGripFrameIntent(vrm, eligible, locked, rigRevision), costume };
  }, [vrm, items, metrics, locked, rigRevision, eligible, costume]);
  useLayoutEffect(() => intent?.publish(), [intent]);
  return intent;
}

export type StudioVrmGripFrameIntent = NonNullable<ReturnType<typeof useStudioVrmGripIntent>>;

/** 그립을 끈 소품과 마지막 소품을 놓는 경우도 새 Canvas 장착 상태를 확인한다. */
export function useStudioVrmPropAttachmentIntent(
  vrm: VRM | null, items: readonly PropInstance[], metrics: VrmPropRigMetrics, rigRevision: number | undefined,
) {
  const intent = useMemo(() => vrm ? {
    ...createStudioVrmGripIntent(vrm), items, metrics, rigRevision,
  } : undefined, [vrm, items, metrics, rigRevision]);
  useLayoutEffect(() => intent?.publish(), [intent]);
  return intent;
}
