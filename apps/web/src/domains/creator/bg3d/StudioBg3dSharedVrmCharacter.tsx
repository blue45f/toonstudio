import { useThree } from "@react-three/fiber";
import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";

import { createStageActorRaycast, stageActorPaintBarrier } from "./studio-bg3d-actor-picking";
import { registerStudioBg3dManuscriptActor } from "./studio-bg3d-manuscript-ink";
import { registerStudioSixPassActor } from "./studio-bg3d-six-pass-cast";
import { studioShared3dCharacterWorldTransform } from "../workspace/shared-3d-scene-bridge";
import { disposeStudioVrmAsset } from "../vrm/studio-vrm-asset-runtime";
import {
  collectStudioVrmCostumeMeshes,
  type StudioVrmCostumeMeshEntry,
} from "../vrm/studio-vrm-costume-runtime";

import { registerStudioBg3dCaptureExcludedObject } from "./studio-bg3d-capture-exclusion";
import type { StudioBg3dSharedCharacterGroundingResult } from "./studio-bg3d-shared-character-grounding";
import {
  createStudioBg3dLinkedVrmRuntimeOwner,
  loadStudioBg3dLinkedVrm,
  type StudioBg3dLinkedVrmRuntimeOwner,
} from "./studio-bg3d-shared-vrm-runtime";
import { measureStudioBg3dSharedCharacterGroundContact, resolveCurrentAppearanceGrounding, type GroundContact } from "./studio-bg3d-vrm-ground-contact";
import { studioBg3dVrmAssemblyKey } from "./studio-bg3d-vrm-placement";
import { stageVrmHeldPlacementKey, type StageVrmHeldProp } from "./studio-stage-vrm-held-prop";
import { StudioBg3dSharedVrmAppearanceRuntime } from "./StudioBg3dSharedVrmAppearanceRuntime";
import { useStudioBg3dLinkedVrmSurfacePaint } from "./useStudioBg3dLinkedVrmSurfacePaint";
import { markStudioBg3dShadowMapDirty } from "./studio-bg3d-shadow-dirty";

import type {
  StudioShared3dCharacterRuntimeStatus,
  StudioShared3dCharacterSource,
} from "../workspace/shared-3d-scene-bridge";
import type { StudioVrmGltfCodecRenderer } from "../vrm/studio-vrm-gltf-codec-runtime";
import type { VRM } from "@pixiv/three-vrm";

export interface StudioBg3dSharedVrmCharacterProps {
  readonly source: StudioShared3dCharacterSource;
  readonly heldProp?: StageVrmHeldProp;
  readonly capturing?: boolean;
  /** Changes whenever a background transform, visibility, loaded model, or physics pose changes. */
  readonly surfaceRevision: string;
  readonly onStatus: (
    runtimeKey: string,
    status: StudioShared3dCharacterRuntimeStatus,
  ) => void;
  readonly selected?: boolean;
  readonly onSelect?: (elementId: string) => void;
  readonly painting?: boolean;
  readonly onGrounding?: (
    runtimeKey: string,
    result: StudioBg3dSharedCharacterGroundingResult | null,
  ) => void;
}

interface StudioBg3dSharedVrmAsset {
  readonly modelRuntimeKey: string;
  readonly vrm: VRM;
  readonly runtimeOwner: StudioBg3dLinkedVrmRuntimeOwner;
  readonly costumeMeshes: StudioVrmCostumeMeshEntry[];
}

/**
 * Runtime projection of one canonical VRM source into the BG3D R3F scene. The component owns only
 * its loaded runtime clone. Stage placement is an override owned by the page Stage while model,
 * pose and appearance remain source-owned; Three object state never becomes authority.
 */
export default function StudioBg3dSharedVrmCharacter({
  source,
  heldProp,
  capturing,
  surfaceRevision,
  onStatus,
  selected = false,
  onSelect,
  painting,
  onGrounding,
}: StudioBg3dSharedVrmCharacterProps) {
  const threeScene = useThree((state) => state.scene);
  // MToon compiles to one backend or the other, never both, so the renderer that will draw this
  // character decides which build gets loaded. Reading it from the R3F store keeps the decision at
  // the only place that actually knows — an engine fallback remounts the Canvas, which remounts
  // this component, which reloads the character against the renderer that replaced it.
  const materialVariant = useThree((state) =>
    (state.gl as { readonly isWebGPURenderer?: boolean }).isWebGPURenderer === true
      ? ("webgpu-node" as const)
      : ("webgl-shader" as const));
  const renderer = useThree((state) =>
    ((state as { readonly gl?: StudioVrmGltfCodecRenderer | null }).gl ?? null));
  const [loadedAsset, setAsset] = useState<StudioBg3dSharedVrmAsset | null>(null);
  const asset = loadedAsset?.modelRuntimeKey === source.modelRuntimeKey ? loadedAsset : null;
  const paintStatus = useStudioBg3dLinkedVrmSurfacePaint(asset?.vrm.scene ?? null, source.scene.surfacePaint, source.teamCutResources);
  const groundContactRef = useRef<{ identityKey: string; contact: GroundContact } | null>(null);
  const reportCurrentStatus = useEffectEvent(
    (status: StudioShared3dCharacterRuntimeStatus) =>
      onStatus(source.runtimeKey, status),
  );
  const loadCurrentModel = useEffectEvent(() =>
    loadStudioBg3dLinkedVrm(source.scene, {
      materialVariant,
      ...(renderer ? { renderer } : {}),
      ...(source.teamCutResources ? { teamCutResources: source.teamCutResources } : {}),
    }));
  const reportCurrentGrounding = useEffectEvent(
    (result: StudioBg3dSharedCharacterGroundingResult | null) =>
      onGrounding?.(source.runtimeKey, result),
  );

  useEffect(() => {
    let cancelled = false;
    let ownedVrm: VRM | null = null;
    let ownedRuntime: StudioBg3dLinkedVrmRuntimeOwner | null = null;
    setAsset(null);
    groundContactRef.current = null;
    reportCurrentStatus("loading");
    reportCurrentGrounding(null);

    // 같은 커밋에서 바로 해제된 마운트는 모델 파일이나 코덱을 요청하지 않는다.
    void Promise.resolve().then(() => cancelled ? null : loadCurrentModel()).then((loaded) => {
      if (!loaded) return;
      ownedVrm = loaded;
      if (cancelled) {
        disposeStudioVrmAsset(loaded);
        ownedVrm = null;
        return;
      }
      // Capture the model-owned rest hierarchy before any pose, root transform, legacy bodyScale,
      // material state, or procedural attachment becomes externally addressable.
      const runtimeResult = createStudioBg3dLinkedVrmRuntimeOwner(
        loaded,
        source.modelRuntimeKey,
      );
      if (!runtimeResult.ok) {
        disposeStudioVrmAsset(loaded);
        ownedVrm = null;
        reportCurrentStatus("unavailable");
        return;
      }
      ownedRuntime = runtimeResult.owner;
      const costumeMeshes = collectStudioVrmCostumeMeshes(loaded);
      setAsset({ vrm: loaded, modelRuntimeKey: source.modelRuntimeKey, runtimeOwner: runtimeResult.owner, costumeMeshes });
    }).catch(() => {
      if (!cancelled) {
        if (ownedRuntime) {
          ownedRuntime.dispose();
          ownedRuntime = null;
        }
        if (ownedVrm) disposeStudioVrmAsset(ownedVrm);
        ownedVrm = null;
        reportCurrentStatus("unavailable");
      }
    });

    return () => {
      cancelled = true;
      setAsset(null);
      groundContactRef.current = null;
      if (ownedRuntime) {
        // Dispose restores the cached neutral rig while this exact generation is still current.
        // The owner invalidates its generation immediately afterwards, before the VRM is released.
        ownedRuntime.dispose();
        ownedRuntime = null;
      }
      if (ownedVrm) {
        disposeStudioVrmAsset(ownedVrm);
        ownedVrm = null;
      }
      reportCurrentGrounding(null);
    };
  }, [source.elementId, source.modelRuntimeKey]);

  const appearanceIdentityKey = stageVrmHeldPlacementKey(source, heldProp);
  // 실패한 외형은 장착물이 해제된 상태다. 같은 위치에서 자동 재시도하지 않고 다음 이동에서만 교체한다.
  const [recovery, setRecovery] = useState<{ generation: number; failedAt?: string }>({ generation: 0 });
  if (recovery.failedAt && recovery.failedAt !== appearanceIdentityKey) {
    setRecovery({ generation: recovery.generation + 1 });
  }

  useLayoutEffect(() => {
    if (!asset || paintStatus === "ready") return;
    groundContactRef.current = null;
    reportCurrentGrounding(null);
    reportCurrentStatus(paintStatus);
  }, [asset, appearanceIdentityKey, paintStatus]);

  function handleAppearanceStatus(
    identityKey: string,
    status: StudioShared3dCharacterRuntimeStatus,
  ) {
    if (identityKey !== appearanceIdentityKey) return;
    if (status !== "ready") {
      if (status === "unavailable" && !recovery.failedAt) setRecovery({ ...recovery, failedAt: identityKey });
      groundContactRef.current = null;
      onGrounding?.(source.runtimeKey, null);
      onStatus(source.runtimeKey, status);
      return;
    }
    if (!asset) return;
    if (recovery.failedAt) setRecovery({ generation: recovery.generation });
    const wardrobe = source.compatibility.appearanceProjection.wardrobe;
    const includesProjectedShoes = wardrobe.status === "supported"
      && wardrobe.slots.some(slot => slot.slot === "shoes");
    const contact = measureStudioBg3dSharedCharacterGroundContact(asset.vrm, includesProjectedShoes);
    groundContactRef.current = { identityKey, contact };
    onGrounding?.(
      source.runtimeKey,
      resolveCurrentAppearanceGrounding(contact, source, threeScene),
    );
    onStatus(source.runtimeKey, "ready");
  }

  // 같은 포즈·외형·배치에서 배경만 바뀌면 저장해 둔 지지점에서 바닥만 다시 찾는다.
  useLayoutEffect(() => {
    const ready = groundContactRef.current;
    if (!asset || ready?.identityKey !== appearanceIdentityKey) return;
    reportCurrentGrounding(resolveCurrentAppearanceGrounding(ready.contact, source, threeScene));
  }, [appearanceIdentityKey, asset, source, surfaceRevision, threeScene]);

  useLayoutEffect(() => {
    if (!asset || paintStatus !== "ready") return;
    markStudioBg3dShadowMapDirty(renderer);
    return registerStudioBg3dManuscriptActor(asset.vrm, source.scene.model.source);
  }, [asset, paintStatus, renderer, source.scene.model.source]);

  const pickActor = useMemo(() => {
    if (!asset) return undefined;
    return createStageActorRaycast(name => asset.vrm.humanoid.getRawBoneNode(name), asset.vrm.scene);
  }, [asset]);

  if (!asset || paintStatus !== "ready") return null;
  const { vrm } = asset;
  const transform = studioShared3dCharacterWorldTransform(
    source.scene,
    source.stageTransform,
  );

  return (
    <group ref={object => registerStudioSixPassActor(object, source)}>
      <primitive object={vrm.scene} dispose={null} />
      <StudioBg3dSharedVrmAppearanceRuntime
        key={`${recovery.generation}:${studioBg3dVrmAssemblyKey(source)}`}
        vrm={vrm}
        source={source}
        heldProp={heldProp}
        capturing={capturing}
        runtimeOwner={asset.runtimeOwner}
        costumeMeshes={asset.costumeMeshes}
        onStatus={handleAppearanceStatus}
      />
      {onSelect && pickActor ? (
        <group
          ref={registerStudioBg3dCaptureExcludedObject}
          userData={{ studioBg3dSharedCharacterSelection: true }}
          scale={transform.scale}
          raycast={pickActor}
          {...(painting ? stageActorPaintBarrier : {})}
          onClick={(event) => {
            event.stopPropagation();
            onSelect(source.elementId);
          }}
        />
      ) : null}
      {onSelect && selected ? (
        <group ref={registerStudioBg3dCaptureExcludedObject} userData={{ studioBg3dSharedCharacterSelection: true }}
          position={[transform.position[0], transform.position[1] + 0.012, transform.position[2]]}
          rotation={[-Math.PI / 2, 0, 0]} scale={transform.scale[0]}>
          {/* 선택한 인물과 손을 가리지 않도록 발밑만 표시한다. */}
          <mesh renderOrder={9} raycast={() => null}>
            <ringGeometry args={[0.404, 0.477, 64]} />
            <meshBasicMaterial color={0x183559} opacity={0.84} transparent depthWrite={false} toneMapped={false} />
          </mesh>
          <mesh renderOrder={10} raycast={() => null}>
            <ringGeometry args={[0.42, 0.46, 64]} />
            <meshBasicMaterial color={0x7dd3fc} transparent depthWrite={false} toneMapped={false} />
          </mesh>
        </group>
      ) : null}
    </group>
  );
}
