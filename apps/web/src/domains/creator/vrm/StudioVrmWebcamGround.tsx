import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";

import { lowestStudioVrmBodyHeight, sampleStudioVrmBodySurface } from "./studio-vrm-body-surface";
import { WEBCAM_FADE_HALF_LIFE } from "./StudioVrmPoserTypes";

import type { VrmTrackingData } from "./studio-vrm-webcam-frame";
import type { VRM } from "@pixiv/three-vrm";

/** 액터가 자세를 쓴 뒤(-3)이고, 손에 든 소품이 자리를 잡기 전(-2.25부터)이다. 소품은 손의 자식이 아니라서 나중에 옮기면 뒤처진다. */
const BEFORE_PROPS = -2.75;

/**
 * 웹캠 자세를 바닥에 놓는다.
 *
 * 인식기는 골반을 원점으로 재므로 사람이 앉아도 골반 높이가 그대로고, 접은 다리만큼 캐릭터가 공중에 뜬다. 두 다리가
 * 다 보이는 동안에는 몸의 가장 낮은 곳을 바닥에 놓고, 보이지 않으면 웹캠을 켜기 전 높이로 돌아간다.
 */
export function StudioVrmWebcamGround({ vrm, webcamActive, capturePaused = false, trackingDataRef, yOffset, floorHeight }: {
  readonly vrm: VRM;
  readonly webcamActive: boolean;
  readonly capturePaused?: boolean;
  readonly trackingDataRef: { readonly current: VrmTrackingData | null };
  /** 웹캠을 켜기 전에 작가가 정한 높이(m). */
  readonly yOffset: number;
  readonly floorHeight: number;
}) {
  /** 0이면 켜기 전 높이, 1이면 바닥. 한 프레임만 잘못 읽어도 몸이 튀지 않게 서서히 옮긴다. */
  const landedRef = useRef(0);
  useEffect(() => { landedRef.current = 0; }, [vrm, webcamActive]);

  useFrame((_, delta) => {
    const frame = webcamActive && !capturePaused ? trackingDataRef.current : null;
    if (!frame || (!frame.standing && landedRef.current === 0)) return;
    landedRef.current += ((frame.standing ? 1 : 0) - landedRef.current) * (1 - 0.5 ** (delta / WEBCAM_FADE_HALF_LIFE));
    // 겉면은 원본 뼈를 따르므로 이번 프레임의 자세를 먼저 넘긴다.
    vrm.humanoid.update();
    vrm.scene.updateMatrixWorld(true);
    const lowest = lowestStudioVrmBodyHeight(sampleStudioVrmBodySurface(vrm));
    if (lowest === null) return;
    const onFloor = vrm.scene.position.y + floorHeight - lowest;
    vrm.scene.position.y = yOffset + (onFloor - yOffset) * landedRef.current;
  }, BEFORE_PROPS);
  return null;
}
