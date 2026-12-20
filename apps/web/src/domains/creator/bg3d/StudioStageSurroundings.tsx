import { useEffect, useMemo } from "react";

import { registerStudioBg3dDepthExcludedObject } from "./studio-bg3d-capture-exclusion";
import { createStudioMountainCourt } from "./studio-stage-mountain-garden";
import { createStudioStagePaving } from "./studio-stage-paving";
import type { StudioStageSkyId } from "./studio-stage-sky";
import { createStudioStageScenery, type StudioStageLandscape } from "./studio-stage-surroundings";
import { isStudioStageWaterfront, STUDIO_STAGE_DECK_RADIUS } from "./studio-stage-waterfront";

interface Props {
  readonly kind: StudioStageLandscape;
  readonly sky: StudioStageSkyId;
  readonly floor: string;
  readonly rotation: number;
  readonly backdropScale?: number;
}

/** 작화용 원경은 선택·윤곽·법선 패스에서 제외한다. 바닥은 발 위치를 잡고 그림자를 받는다. */
export function StudioStageSurroundings({ kind, sky, floor, rotation, backdropScale = 1 }: Props) {
  const scenery = useMemo(() => createStudioStageScenery(kind, sky), [kind, sky]);
  const waterfront = isStudioStageWaterfront(kind);
  const court = useMemo(() => kind === "mountains" ? createStudioMountainCourt(sky, floor, backdropScale) : null,
    [kind, sky, floor, backdropScale]);
  useEffect(() => () => court?.dispose(), [court]);
  const tiles = useMemo(() => createStudioStagePaving(kind), [kind]);
  useEffect(() => () => tiles.dispose(), [tiles]);
  return (
    <group rotation-y={rotation * Math.PI / 180}>
      <mesh scale={backdropScale} ref={registerStudioBg3dDepthExcludedObject} raycast={() => undefined}>
        <bufferGeometry key={kind + "-" + sky}>
          <bufferAttribute attach="index" args={[scenery.indices, 1]} />
          <bufferAttribute attach="attributes-position" args={[scenery.positions, 3]} />
          <bufferAttribute attach="attributes-color" args={[scenery.colors, 3]} />
        </bufferGeometry>
        {/* 물가와 산수는 장면 안개가 끝나는 거리 너머까지 이어져 깊이별 안개를 정점색으로 그린다. */}
        <meshBasicMaterial key={waterfront || court ? "haze" : "land"} vertexColors toneMapped={false} fog={!waterfront && !court} />
      </mesh>
      <mesh receiveShadow rotation-x={-Math.PI / 2} position={[0, -0.003, 0]}
        raycast={() => undefined} userData={{ studioBg3dGroundSurfaceId: "stage-plane" }}>
        {court ? <primitive object={court} attach="geometry" />
          : waterfront ? <circleGeometry args={[STUDIO_STAGE_DECK_RADIUS, 96]} /> : <planeGeometry args={[66, 66]} />}
        <meshStandardMaterial key={court ? "garden" : "paving"} roughness={1} color={court ? "#fff" : floor}
          vertexColors={Boolean(court)} fog={!court} map={tiles} />
      </mesh>
    </group>
  );
}
