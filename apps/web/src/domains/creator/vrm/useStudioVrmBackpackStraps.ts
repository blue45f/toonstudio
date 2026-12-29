import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect, useRef } from "react";

import { createStudioVrmBackpackStraps } from "./studio-vrm-backpack-straps";
import { markStudioVrmShadowMapDirty } from "./studio-vrm-shadow-dirty";

import type { PropMetricSource } from "./studio-vrm-prop-sockets";
import type { StudioVrmPropAttachment } from "./StudioVrmWardrobePropsProjection";
import type { ComponentProps } from "react";
import type { Object3D } from "three";

type Attachment = ComponentProps<typeof StudioVrmPropAttachment>;

/** 소품의 재질·선화가 설치된 뒤 사용한다. 두 콜백 사이에 리그가 교체되면 원래 끈을 먼저 복원한다. */
export function useStudioVrmBackpackStraps(
  vrm: Attachment["vrm"], object: Object3D | null, item: Attachment["instance"],
  source: PropMetricSource | undefined, paused: boolean,
  renderer: Attachment["renderer"], onProjectionMount: Attachment["onProjectionMount"],
) {
  const gl = useThree((state) => state.gl);
  const straps = useRef<ReturnType<typeof createStudioVrmBackpackStraps>>(null);
  useLayoutEffect(() => {
    if (!object || item.propId !== "backpack") return;
    const current = createStudioVrmBackpackStraps(vrm, object, item, source);
    straps.current = current;
    return () => {
      current?.dispose();
      straps.current = null;
    };
    // 렌더러나 투영 대상 변경으로 선화가 교체되면 새 선화와 몸판을 함께 맞춘다.
  }, [vrm, object, item, source, renderer, onProjectionMount]);
  // 소품의 월드 변환(-2), 정규화 자세의 원본 본 전송(-1)이 끝난 뒤 옷을 표집한다.
  useFrame(() => {
    if (!paused && straps.current) {
      straps.current.update();
      markStudioVrmShadowMapDirty(gl ?? renderer);
    }
  });
}
