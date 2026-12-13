import { useEffect, useMemo } from "react";

import { registerStudioBg3dDepthExcludedObject } from "./studio-bg3d-capture-exclusion";
import { createStudioStagePaving } from "./studio-stage-paving";
import type { StudioStageSkyId } from "./studio-stage-sky";
import { createStudioStageScenery, type StudioStageLandscape } from "./studio-stage-surroundings";

interface Props {
  readonly kind: StudioStageLandscape;
  readonly sky: StudioStageSkyId;
  readonly floor: string;
  readonly rotation: number;
}

/** 작화용 원경은 선택·윤곽·법선 패스에서 제외한다. 바닥은 발 위치를 잡고 그림자를 받는다. */
export function StudioStageSurroundings({ kind, sky, floor, rotation }: Props) {
  const scenery = useMemo(() => createStudioStageScenery(kind, sky), [kind, sky]);
  const tiles = useMemo(() => createStudioStagePaving(kind), [kind]);
  useEffect(() => () => tiles.dispose(), [tiles]);
  return (
    <group rotation-y={rotation * Math.PI / 180}>
      <mesh ref={registerStudioBg3dDepthExcludedObject} raycast={() => undefined}>
        <bufferGeometry key={kind + "-" + sky}>
          <bufferAttribute attach="index" args={[scenery.indices, 1]} />
          <bufferAttribute attach="attributes-position" args={[scenery.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[scenery.colors, 3]} />
        </bufferGeometry>
        <meshBasicMaterial vertexColors toneMapped={false} />
      </mesh>
      <mesh receiveShadow rotation-x={-Math.PI / 2} position={[0, -0.003, 0]}
        raycast={() => undefined} userData={{ studioBg3dGroundSurfaceId: "stage-plane" }}>
        <planeGeometry args={[66, 66]} />
        <meshStandardMaterial roughness={1} color={floor} map={tiles} />
      </mesh>
    </group>
  );
}
