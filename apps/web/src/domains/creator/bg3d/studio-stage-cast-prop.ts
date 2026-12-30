import { isStageWearableProp } from "./studio-stage-tabletop";
import { isStageGripNode, isStageReleaseOnlyNode, type UnifiedSceneGraphNode } from "./studio-unified-scene-graph-controller";

/** 원화 소품은 착용용 소켓이 없다. 검증한 장면 개체에만 손 동작을 제공한다. */
export function isStageCastProp(prop: UnifiedSceneGraphNode) {
  if (prop.gripSide && isStageReleaseOnlyNode(prop)) return !prop.locked && prop.visible !== false;
  return !!prop.propAssetId && !prop.locked && prop.visible !== false
    && (isStageWearableProp(prop.propAssetId) || prop.kind === "prop" && prop.sourceType === "customModel" && isStageGripNode(prop));
}
