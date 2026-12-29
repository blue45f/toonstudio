import { studioBg3dImplicitMaterialId } from "../contracts/studio-bg3d-material-editing";
import { collectStudioBg3dEffectivelyVisibleEntityIds, readStudioBg3dHiddenTagSet } from "./studio-bg3d-hierarchy";
import { collectStudioBg3dMaterialSlots } from "./studio-bg3d-material-slots";
import type { StudioBg3dSceneDocument, StudioBg3dSceneNode } from "./studio-bg3d-scene-document-types";
import type { StudioBg3dSceneGlbSource } from "./studio-bg3d-scene-glb-source";

function visibleIds(document: StudioBg3dSceneDocument) {
  return collectStudioBg3dEffectivelyVisibleEntityIds(document.nodes, readStudioBg3dHiddenTagSet(document));
}

/** 고유화된 면은 자기 연결을, 나머지 면은 원본 또는 인스턴스의 공유 재질을 쓴다. */
export function unusedSceneGlbMaterialIds(document: StudioBg3dSceneDocument, visible: ReadonlySet<string>, assets?: StudioBg3dSceneGlbSource["assets"]) {
  const unused = new Set(document.materialEditing?.definitions.map(def => def.id));
  // 재반입한 표시 파일에는 실제 그림이 이미 구워져 있다. 이전 편집용 이미지 사본을 다시 싣지 않는다.
  if (!assets || !unused.size) return unused;
  const roots = new Map([...assets.values()].map(asset => [asset.attachment.hash, asset.root]));
  const attachments = new Map(document.attachments.map(asset => [asset.id, asset.hash]));
  for (const node of document.nodes) {
    if (node.kind !== "model" || !visible.has(node.id)) continue;
    const attachmentHash = attachments.get(node.attachmentId);
    const root = attachmentHash && roots.get(attachmentHash);
    if (!attachmentHash || !root) continue;
    const bindings = new Map(node.materialSlots?.map(slot => [slot.surfaceId, slot.materialId]));
    for (const slot of collectStudioBg3dMaterialSlots(root)) {
      unused.delete(bindings.get(slot.surfaceId)
        ?? studioBg3dImplicitMaterialId({ attachmentHash, materialKey: slot.materialKey }, node));
      if (!unused.size) return unused;
    }
  }
  return unused;
}

function withoutPaint(node: StudioBg3dSceneNode): StudioBg3dSceneNode {
  if (node.kind === "model") {
    const { modelTexturePaint, ...model } = node;
    return modelTexturePaint ? model : node;
  }
  const { texturePaint, ...primitive } = node;
  return texturePaint ? primitive : node;
}

/** 숨김 상태와 권리·재질 연결은 보존하되, 표시 장면에 사용하지 않는 그림과 획은 내보내지 않는다. */
export function sceneGlbDisplayDocument(document: StudioBg3dSceneDocument, assets?: StudioBg3dSceneGlbSource["assets"]): StudioBg3dSceneDocument {
  const visible = visibleIds(document);
  const { pinnedVersionedCut, materialEditing, ...rest } = document;
  // 고정 원본의 일부만 고치면 승인 해시가 깨진다. 현재 장면과 고정 컷 양쪽에 보이는 자료만 허용한다.
  const pinned = pinnedVersionedCut?.source.legacyBg3d;
  let includeCut = true;
  if (pinned) {
    const shown = new Set([...visibleIds(pinned)].filter(id => visible.has(id)));
    if (shown.size < pinned.nodes.length) {
      const unused = unusedSceneGlbMaterialIds(pinned, shown, assets);
      includeCut = !pinned.nodes.some(node => !shown.has(node.id) && withoutPaint(node) !== node)
        && !pinned.materialEditing?.definitions.some(def => def.image && unused.has(def.id));
    }
  }
  const unused = unusedSceneGlbMaterialIds(document, visible, assets);
  return {
    ...rest,
    nodes: document.nodes.map(node => visible.has(node.id) ? node : withoutPaint(node)),
    ...(pinnedVersionedCut && includeCut ? { pinnedVersionedCut } : {}),
    ...(materialEditing ? { materialEditing: { ...materialEditing, definitions: materialEditing.definitions.map(def => {
      const { image, ...settings } = def;
      return image && unused.has(def.id) ? settings : def;
    }) } } : {}),
  };
}
