import { jsonStructuresEqual } from "../../contracts/studio-vrm-scene-document-normalize";
import { parseVrmPhysicsSettings } from "../../vrm/studio-vrm-physics";
import { DEFAULT_VRM_MATERIAL_FX, deserializeFullVrmState, type FullVrmState } from "../../vrm/studio-vrm-poser-utils";
import { SCENE_PROP_IDS } from "../../vrm/studio-vrm-procedural-scene-props";
import { parseSceneProps } from "../../vrm/studio-vrm-scene-props";
import { appendStudioVrmFullStateHistory } from "../../vrm/studio-vrm-state-history";
import { prepareSavedHandProps } from "./character-saved-hand-props";

import { cloneJsonCompatibleValue } from "@/shared/lib/json-clone";

import type { CharacterAuthoringSessionEdit } from "../application/character-authoring-authority";
import type { StudioVrmPoserHost } from "../../vrm/StudioVrmPoserHost";

function readStage(h: StudioVrmPoserHost) {
  return {
    lighting: h.lighting, tone: h.lightingTone, env: h.envVariant, material: h.materialFx, physics: h.vrmPhysics,
    props: { active: h.activeProps, attachments: h.propAttachments },
  };
}

export function characterVariantView(host: StudioVrmPoserHost, session: object) {
  return { host, session, items: host.vrmPropItems, stage: readStage(host) };
}

type VariantView = { current: ReturnType<typeof characterVariantView> };
type Stage = ReturnType<typeof readStage>;

function writeField(h: StudioVrmPoserHost, field: keyof Stage, target: Stage, previousSelection: string | null) {
  switch (field) {
    case "lighting": h.setLighting(target.lighting); break;
    case "tone": h.setLightingTone(target.tone); break;
    case "env": h.setEnvVariant(target.env); break;
    case "material": h.setMaterialFx(target.material); break;
    case "physics": h.updatePhysics(target.physics); break;
    case "props": {
      h.setActiveProps(target.props.active);
      h.setPropAttachments(target.props.attachments);
      h.setSelectedPropId(current => {
        if (current && target.props.active.includes(current)) return current;
        return previousSelection && target.props.active.includes(previousSelection) ? previousSelection : null;
      });
    }
  }
}

/** 전체 변형에만 포함되는 장면 값. 카메라 구도, 원고의 고정 관절과 개별 장식은 각 편집기가 소유한다. */
export function prepareSavedCharacterEdit(
  h: StudioVrmPoserHost, raw: FullVrmState, live: VariantView, session: object,
): CharacterAuthoringSessionEdit | false | undefined {
  if (live.current.session !== session || live.current.host !== h) return false;
  const saved = deserializeFullVrmState(raw);
  if (!saved) return false;
  const items = prepareSavedHandProps(h, saved.props, live, session);
  if (items === false) return false;
  const scene = parseSceneProps(saved.sceneProps, SCENE_PROP_IDS);
  if (saved.sceneProps !== undefined && !jsonStructuresEqual(scene, saved.sceneProps)) return false;
  const before = live.current.stage;
  const selected = h.selectedPropId;
  const after: Stage = {
    lighting: saved.lighting ?? before.lighting,
    tone: saved.lightingTone ?? before.tone,
    env: saved.env ?? before.env,
    material: saved.materialFx ?? DEFAULT_VRM_MATERIAL_FX,
    physics: parseVrmPhysicsSettings(saved.physics),
    props: { active: scene.active, attachments: scene.attachments },
  };
  const fields: (keyof Stage)[] = ["lighting", "tone", "env", "material", "physics", "props"];
  let owned = fields.filter(field => before[field] !== undefined
    && (field !== "props" || before.props.active !== undefined)
    && !jsonStructuresEqual(before[field], after[field]));
  if (!owned.length && !items) return;

  const historyRef = h.fullStateHistoryRef;
  const generation = historyRef?.current.generation;
  let firstApply = true;
  const change = (from: Stage, to: Stage, undo: boolean) => {
    const view = live.current;
    const host = view.host;
    const history = host.fullStateHistoryRef?.current;
    if (view.session !== session || host.fullStateHistoryRef !== historyRef || history?.generation !== generation) return;
    // 다음 변형을 열면 직전 화면의 자동 기록이 취소된다. 처음 적용할 때만 그 화면을 이력에 남긴다.
    if (firstApply && !undo && history && (history.index === -1 || host.pendingStageCaptureRef.current === host.captureFullState)
      && host.vrm && host.vrmRef.current === host.vrm && host.installedModelId === host.activeModelId
      && !host.pendingPersistentIkCommandRef.current && !host.persistentIkReconciling && host.persistentIkCaptureIsReady()) {
      const original = cloneJsonCompatibleValue(host.captureRenderState);
      if (original.fingerOverrides) host.poseHandPolicyRef.current?.recordSnapshot(original.fingerOverrides);
      historyRef.current = appendStudioVrmFullStateHistory(history, original, history.generation, host.activeModelId);
    }
    firstApply = false;
    if (undo) items?.undo(); else items?.apply();
    // 바뀐 뒤 별도로 조절한 조명이나 소품은 더 이상 이 명령이 되돌리지 않는다.
    owned = owned.filter(field => jsonStructuresEqual(view.stage[field], from[field]));
    for (const field of owned) {
      writeField(view.host, field, to, undo ? selected : null);
      view.stage = { ...view.stage, [field]: to[field] };
    }
  };
  return { apply: () => change(before, after, false), undo: () => change(after, before, true) };
}
