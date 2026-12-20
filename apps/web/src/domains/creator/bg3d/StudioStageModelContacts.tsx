import { useFrame } from "@react-three/fiber";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { InstancedMesh } from "three";

import type { BgCustomModelInstance } from "../workspace/background-3d-model";
import { registerStudioBg3dDepthExcludedObject } from "./studio-bg3d-capture-exclusion";
import { createStudioBg3dContactShadowAlphaTexture } from "./studio-bg3d-contact-shadow-texture";
import { createStageContactFloor, type StageContactScene } from "./studio-stage-contact-floor";
import { createStageContactBatch, stageContactFootprint } from "./studio-stage-model-contact";
import { isStageSupportModel } from "./studio-stage-support-surface";

interface Props extends StageContactScene {
  readonly models: readonly BgCustomModelInstance[];
  readonly softOnly: boolean;
  readonly classes?: ReadonlyMap<string, string>;
}

// 따뜻한 하늘과 야간 배경에 공통으로 쓰는 3D 바닥의 그림자 색이다.
const contactInk = 0x472f40;
const ignorePick = () => undefined;

/** 그림자 맵을 생략한 기기에서도 새 웹툰 장면의 접지점을 한 번의 그리기로 표시한다. */
export function StudioStageModelContacts(props: Props) {
  const { objects, models, classes, softOnly, visibleIds } = props;
  const ref = useRef<InstancedMesh | null>(null);
  const [mask] = useState(createStudioBg3dContactShadowAlphaTexture);
  const [floor] = useState(createStageContactFloor);
  const batch = useMemo(() => createStageContactBatch(models.length), [models.length]);
  useEffect(() => {
    mask.needsUpdate = true;
    return () => { mask.dispose(); };
  }, [mask]);
  const register = useCallback((mesh: InstancedMesh | null) => {
    ref.current = mesh;
    if (mesh) mesh.count = 0;
    registerStudioBg3dDepthExcludedObject(mesh);
  }, []);
  useFrame(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const host = { attachmentByStorageModelIdRef: props.attachments };
    floor.begin(props);
    let index = 0;
    for (let i = 0; i < models.length; i++) {
      const model = models[i];
      if (model.parentId || model.visible === false || model.billboard || visibleIds?.has(model.id) === false) continue;
      const group = objects.current.get(model.id);
      if (!group?.visible) continue;
      const footprint = stageContactFootprint(group);
      if (!footprint || footprint.root?.visible === false) continue;
      const kind = classes?.get(model.modelId);
      const actor = kind === "character" || kind === "creature" || (!kind && Boolean(footprint.feet));
      if ((!actor && kind !== "prop") || isStageSupportModel(host, model)) continue;
      index = batch.append(mesh, index, group, actor, softOnly, floor.read);
    }
    batch.finish(mesh, index);
  });
  return (
    <instancedMesh ref={register} args={[undefined, undefined, batch.capacity]} frustumCulled={false}
      renderOrder={30} raycast={ignorePick} userData={{ studioBg3dRendererOverlay: true }}>
      <planeGeometry args={[1, 1]}>
        <primitive object={batch.colors} attach="attributes-color" />
      </planeGeometry>
      <meshBasicMaterial color={contactInk} vertexColors alphaMap={mask}
        transparent depthWrite={false} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
    </instancedMesh>
  );
}
