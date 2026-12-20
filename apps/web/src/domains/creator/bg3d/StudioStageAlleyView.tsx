import { useMemo } from "react";
import type { Mesh, Object3D } from "three";

import { registerStudioBg3dDepthExcludedObject } from "./studio-bg3d-capture-exclusion";
import { createStudioStageAlleyView, stageAlleyFrame } from "./studio-stage-alley-view";

interface Props {
  readonly anchorId: string;
  readonly objects: { readonly current: ReadonlyMap<string, Object3D> };
}

export function StudioStageAlleyView({ anchorId, objects }: Props) {
  const streets = useMemo(createStudioStageAlleyView, []);
  const sync = useMemo(stageAlleyFrame, []);
  return (
    <mesh ref={registerStudioBg3dDepthExcludedObject} raycast={() => undefined}
      frustumCulled={false} matrixAutoUpdate={false} matrixWorldAutoUpdate={false}
      renderOrder={-1000} onBeforeRender={function (this: Mesh, _renderer, _scene, camera) {
        sync(this, camera, objects.current.get(anchorId));
      }}>
      <bufferGeometry>
        <bufferAttribute attach="index" args={[streets.indices, 1]} />
        <bufferAttribute attach="attributes-position" args={[streets.positions, 3]} />
        <bufferAttribute attach="attributes-color" args={[streets.colors, 3]} />
      </bufferGeometry>
      {/* 투과 유리용 사전 렌더에 원경을 다시 그리지 않고 머리카락·유리보다 먼저 채운다. */}
      <meshBasicMaterial vertexColors toneMapped={false} fog={false} transparent opacity={1} depthWrite />
    </mesh>
  );
}
