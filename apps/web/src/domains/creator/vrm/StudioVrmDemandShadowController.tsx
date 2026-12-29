import { useFrame, useThree } from "@react-three/fiber";
import { useLayoutEffect } from "react";

import {
  configureStudioVrmDemandShadows,
  markStudioVrmShadowMapDirty,
} from "./studio-vrm-shadow-dirty";

/**
 * VRM 포저·셰이퍼 뷰포트의 수요 기반 shadow map 제어기.
 *
 * - 마운트·컨텍스트 복구·포즈/외형/조명/소품/의상/배경 변경 시 1회 베이킹한다.
 * - 대기 애니메이션·물리 미리보기·웹캠·관절/IK 드래그 등 연속 변형 중에는 매 프레임 갱신한다.
 * - 순수 카메라 회전·확대·턴테이블 중에는 `shadowMap.needsUpdate`를 올리지 않아 그림자 재베이킹을 생략한다.
 */
export function StudioVrmDemandShadowController({
  activeMotion,
  sceneDeps,
}: {
  readonly activeMotion: boolean;
  readonly sceneDeps: readonly unknown[];
}) {
  const gl = useThree((state) => state.gl);

  useLayoutEffect(() => {
    const cleanup = configureStudioVrmDemandShadows(gl);
    return () => {
      cleanup?.();
    };
  }, [gl]);

  useLayoutEffect(() => {
    markStudioVrmShadowMapDirty(gl);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 장면·인물·조명 상태 목록만 구독해 카메라 이동과 턴테이블에서는 그림자를 재베이킹하지 않는다.
  }, [gl, ...sceneDeps]);

  useFrame(() => {
    if (!activeMotion) return;
    markStudioVrmShadowMapDirty(gl);
  });

  return null;
}
