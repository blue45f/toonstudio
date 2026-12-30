import { STUDIO_VRM_HUMANOID_BONES } from "@toonstudio/contracts/studio-vrm-scene-fields";
import { Euler, Quaternion } from "three";

import { serializeCharacterDocumentV3, validateCharacterDocumentV3, type CharacterDocumentV3 } from "./character-document-document";
import { jsonStructuresEqual } from "../../contracts/studio-vrm-scene-document-normalize";
import { createCharacterDocumentSave } from "./character-document-save";
import { mergeCharacterDrawing } from "./character-drawing-merge";
import { readCharacterDrawing } from "./character-drawing-snapshot";

import type { StudioVrmSceneDocument } from "../../vrm/studio-vrm-scene-document";
import type { CharacterDocumentV3Repository } from "./character-document-repository";

export type CharacterPlacementScene = Pick<StudioVrmSceneDocument, "characterDocumentId"> &
  Partial<Pick<StudioVrmSceneDocument, "pose" | "expressions" | "characterDrawing" | "presetHands">>;

export type ProjectPlacementFingers = (
  fingers: StudioVrmSceneDocument["pose"]["fingerOverrides"], hands: NonNullable<StudioVrmSceneDocument["presetHands"]>,
) => CharacterDocumentV3["pose"]["bones"];

/** A saved cut contains XYZ rotations baked from the rendered VRM. The live editor may still be loading. */
export function readCharacterPlacementContext(
  projection: CharacterDocumentV3,
  scene: CharacterPlacementScene,
  modelBaseYaw: number,
  projectFingers?: ProjectPlacementFingers,
): CharacterDocumentV3 {
  if (!scene.pose) return projection;
  const shot = scene.pose;
  const bones: Record<string, readonly [number, number, number, number]> = {};
  for (const name of STUDIO_VRM_HUMANOID_BONES) {
    const saved = shot.bones[name];
    if (!saved) continue;
    const { x, y, z, w } = new Quaternion().setFromEuler(new Euler(...saved.rotation, "XYZ"));
    bones[name] = [x, y, z, w];
  }
  // 다른 컷·원본의 자동 손을 물려받지 않는다. 수동 손은 컷의 저작 축 원본만 사용한다.
  const { presetHands: _previous, ...pose } = projection.pose;
  const presetHands = scene.characterDocumentId === projection.documentId ? scene.presetHands : undefined;
  if (presetHands?.length && projectFingers) Object.assign(bones, projectFingers(shot.fingerOverrides, presetHands));
  const yaw = new Quaternion().setFromEuler(new Euler(0, modelBaseYaw + shot.bodyRotationY, 0));
  return {
    ...projection,
    pose: { ...pose, ...(presetHands?.length ? { presetHands } : {}), bones, root: {
      position: [shot.translations.root[0], shot.yOffset, shot.translations.root[2]],
      rotation: [yaw.x, yaw.y, yaw.z, yaw.w],
    } },
    expression: scene.expressions ? { ...projection.expression, weights: scene.expressions } : projection.expression,
  };
}

/** 같은 저작 캐릭터의 외형과 한 컷에만 속하는 연기·촬영 상태를 합친다. */
function withCutContext(character: CharacterDocumentV3, cut: CharacterDocumentV3): CharacterDocumentV3 {
  if (character.documentId !== cut.documentId || character.model.assetId !== cut.model.assetId) {
    throw new Error("현재 컷과 연결된 캐릭터 문서 또는 모델이 다릅니다.");
  }
  const slots = { ...character.recipe.slots };
  for (const key of ["pose", "expression"] as const) {
    const value = cut.recipe.slots[key];
    if (value) slots[key] = value;
    else delete slots[key];
  }
  return {
    ...character,
    recipe: { ...character.recipe, slots, handPose: cut.recipe.handPose },
    pose: cut.pose,
    expression: cut.expression,
    camera: cut.camera,
    output: cut.output,
    linkedLayers: cut.linkedLayers,
  };
}

export type CharacterAppearanceScope = "appearance" | "hair" | "outfit";
export type CharacterAppearancePart = Extract<CharacterAppearanceScope, "hair" | "outfit">;

/** 헤어 가이드에 속한 재질만 바꾼다. 임의의 메시 재질을 가이드로 지정한 외부 문서는 거절한다. */
function recallHairMaterials(current: CharacterDocumentV3, saved: CharacterDocumentV3) {
  const groups = [...current.groom.groups, ...saved.groom.groups];
  const overrides = [...current.look.materialOverrides];
  for (const id of new Set(groups.map(group => group.materialId))) {
    const next = saved.look.materialOverrides.find(item => item.materialId === id);
    const index = overrides.findIndex(item => item.materialId === id);
    if (index < 0 && !next) continue;
    if (id !== "material:hair") throw new Error("다른 부위와 공유하는 헤어 재질은 따로 불러올 수 없어요.");
    if (index >= 0) overrides.splice(index, 1, ...(next ? [next] : []));
    else if (next) overrides.push(next);
  }
  return overrides;
}

function assertMatchingAppearanceModel(current: CharacterDocumentV3, saved: CharacterDocumentV3) {
  const { model, topology } = current;
  const other = saved.topology;
  const surfaces = new Set(topology.stableSurfaceIds);
  if (model.assetId !== saved.model.assetId || model.assetVersion !== saved.model.assetVersion || model.contentSha256 !== saved.model.contentSha256
    || model.mode !== saved.model.mode || model.topologyFamily !== saved.model.topologyFamily
    || model.topologyRevision !== saved.model.topologyRevision || model.rigRevision !== saved.model.rigRevision
    || model.morphRevision !== saved.model.morphRevision || model.rendererRevision !== saved.model.rendererRevision
    || topology.family !== other.family || topology.revision !== other.revision || topology.rigRevision !== other.rigRevision
    || topology.morphRevision !== other.morphRevision || topology.rendererRevision !== other.rendererRevision
    || surfaces.size !== other.stableSurfaceIds.length || other.stableSurfaceIds.some(id => !surfaces.has(id))) {
    throw new Error("저장한 외형의 원본 모델이나 뼈대가 현재 캐릭터와 달라요.");
  }
}

/** 저장한 변형은 현재 캐릭터의 문서에만 귀속된다. */
export function recallCharacterAppearance(
  current: CharacterDocumentV3, saved: CharacterDocumentV3, scope: CharacterAppearanceScope = "appearance",
): CharacterDocumentV3 {
  if (current.documentId !== saved.documentId) throw new Error("현재 캐릭터에 저장한 변형이 아니에요.");
  if (scope !== "appearance") return reuseCharacterPart(current, saved, scope);
  assertMatchingAppearanceModel(current, saved);
  const { recipe, deformation, groom, look, surfacePaint, surfaceInk, geometryStrokes } = withCutContext(saved, current);
  return validateCharacterDocumentV3({ ...current, recipe, deformation, groom, look, surfacePaint, surfaceInk, geometryStrokes });
}

/** 같은 모델의 다른 원고에서도 지정한 부위만 옮긴다. 연기·체형·출처는 현재 원고의 값이다. */
export function reuseCharacterPart(
  current: CharacterDocumentV3, saved: CharacterDocumentV3, scope: CharacterAppearancePart,
): CharacterDocumentV3 {
  if (scope !== "hair" && scope !== "outfit") throw new Error("불러올 외형 범위를 확인해 주세요.");
  assertMatchingAppearanceModel(current, saved);
  const { recipe, groom, look } = saved;
  const hair = scope === "hair";
  const parts = hair ? ["hair"] as const : ["top", "bottom", "shoes"] as const;
  if (!parts.some(part => recipe.slots[part]) && !(hair && groom.groups.length)) {
    throw new Error("저장한 변형에 선택한 부위가 없어요.");
  }
  // 손·얼굴과 장식은 현재 문서에 두고, 선택한 부위 안에서만 빠진 장착과 색을 원본으로 되돌린다.
  const slots = { ...current.recipe.slots };
  for (const part of parts) {
    const selection = recipe.slots[part];
    if (selection) slots[part] = selection;
    else delete slots[part];
  }
  const colors = { ...current.look.colors };
  for (const key of hair ? ["hairBase", "hairTip"] : parts) {
    if (Object.hasOwn(look.colors, key)) colors[key] = look.colors[key];
    else delete colors[key];
  }
  if (hair && current.groom.groups.some(group => group.locked
    && JSON.stringify(group) !== JSON.stringify(groom.groups.find(next => next.groupId === group.groupId)))) {
    throw new Error("잠근 헤어 가이드를 바꿀 수 없어요.");
  }
  return validateCharacterDocumentV3({
    ...current,
    recipe: { ...current.recipe, slots },
    groom: hair ? groom : current.groom,
    look: hair
      ? { ...current.look, colors, materialOverrides: recallHairMaterials(current, saved) }
      : { ...current.look, colors, garments: look.garments },
  });
}

type Drawing = NonNullable<CharacterPlacementScene["characterDrawing"]>;

/** 설정이 없는 컷은 이후 원본에 추가된 눈 하이라이트를 상속하지 않는다. */
function withEyeHighlight(look: CharacterDocumentV3["look"], eyeHighlight: Drawing["eyeHighlight"]) {
  const { eyeHighlight: _previous, ...rest } = look;
  return eyeHighlight ? { ...rest, eyeHighlight } : rest;
}

/** 펜선과 헤어, 눈 설정은 원본이 나중에 변경되어도 이 컷에서 보던 그대로 연다. */
function withDrawing(current: CharacterDocumentV3, drawing: Drawing): CharacterDocumentV3 {
  const { groom, surfaceInk } = readCharacterDrawing(drawing, current.model.assetId);
  const look = groom.groups.some(group => group.guides.length) ? {
    ...current.look,
    colors: { ...current.look.colors, hairBase: drawing.hairBase },
    materialOverrides: recallHairMaterials(current, {
      ...current, groom, look: { ...current.look, materialOverrides: drawing.materials },
    }),
  } : current.look;
  const eyes = withEyeHighlight(look, drawing.eyeHighlight);
  if (drawing.irisColor === undefined || drawing.irisColor === (look.colors.iris ?? null)) {
    return validateCharacterDocumentV3({ ...current, groom, surfaceInk, look: eyes });
  }
  return validateCharacterDocumentV3({
    ...current, groom, surfaceInk, look: { ...eyes, colors: { ...look.colors, iris: drawing.irisColor } },
  });
}

/** 컷을 다시 열 때 외형을 읽고, 편집한 외형만 같은 정본에 저장한다. */
export function createCharacterPlacementSession(
  stored: CharacterDocumentV3,
  cut: CharacterDocumentV3,
  repository: Pick<CharacterDocumentV3Repository, "save"> & Partial<Pick<CharacterDocumentV3Repository, "load">>,
  existsInRepository: boolean,
  drawing?: Drawing,
  current?: () => boolean,
) {
  const base = withCutContext(stored, cut);
  const initial = drawing ? withDrawing(base, drawing) : base;
  const writer = createCharacterDocumentSave(repository, existsInRepository ? stored : null, initial, (edited, previous, confirmed) => {
    const canonical = confirmed ?? stored;
    let appearance = withCutContext(edited, canonical);
    if (drawing && confirmed) {
      // 포즈만 수정한 컷의 예전 펜선으로 보관함의 새 그림을 덮지 않는다.
      const colors = { ...edited.look.colors };
      if (colors.hairBase === previous.look.colors.hairBase) {
        if (Object.hasOwn(canonical.look.colors, "hairBase")) colors.hairBase = canonical.look.colors.hairBase;
        else delete colors.hairBase;
      }
      const hair = (doc: CharacterDocumentV3) => doc.look.materialOverrides.find(item => item.materialId === "material:hair");
      const { eyeHighlight, irisColor, groom, surfaceInk } = mergeCharacterDrawing(previous, edited, canonical);
      if (irisColor === null && !Object.hasOwn(canonical.look.colors, "iris")) delete colors.iris;
      else colors.iris = irisColor;
      appearance = {
        ...appearance, groom, surfaceInk,
        look: {
          ...withEyeHighlight(edited.look, eyeHighlight), colors, materialOverrides: jsonStructuresEqual(hair(edited), hair(previous))
            ? recallHairMaterials(edited, canonical) : edited.look.materialOverrides,
        },
      };
    }
    const next = {
      ...appearance,
      revision: canonical.revision,
      updatedAt: canonical.updatedAt,
      sourceReceipts: canonical.sourceReceipts,
    };
    const sameAppearance = serializeCharacterDocumentV3(next) === serializeCharacterDocumentV3(canonical);
    return sameAppearance ? canonical : {
      ...next, revision: Math.max(edited.revision, canonical.revision + 1), updatedAt: edited.updatedAt,
    };
  }, current);
  return { document: initial, save: writer.save };
}
