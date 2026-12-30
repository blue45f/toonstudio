import type { StudioShared3dCharacterSource } from "../workspace/shared-3d-scene-bridge";

export function studioBg3dVrmPlacementKey(source: StudioShared3dCharacterSource): string {
  return JSON.stringify([source.runtimeKey, source.placementHash, source.compatibility.appearanceProjection.signature,
    ...(source.heldArtwork ? [source.heldArtwork] : [])]);
}

export function studioBg3dVrmAssemblyKey(source: StudioShared3dCharacterSource): string {
  const { signature, handProps } = source.compatibility.appearanceProjection;
  // 양손 소품의 보조 손은 이전 월드 좌표에서 보간하므로 위치가 바뀌면 다시 장착한다.
  const twoHands = handProps.status === "supported" && handProps.props.some(prop => prop.secondaryHand);
  return JSON.stringify([source.modelRuntimeKey, source.runtimeKey, signature, source.stageId,
    source.stageTransform.rotationY, twoHands || source.heldArtwork ? source.placementHash : null,
    ...(source.heldArtwork ? [source.heldArtwork] : [])]);
}
