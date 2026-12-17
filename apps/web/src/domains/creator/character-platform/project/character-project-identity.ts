/**
 * 기기마다 다른 로컬 식별자를 옮긴다.
 *
 * 업로드·생성 VRM의 라이브러리 ID는 기기마다 새로 만든 UUID다. 저작 문서는 `documentId`
 * (`character-shaper:<모델 ID>`)·`model.assetId`·위상 리비전(`topology:<모델 ID>:…`)에, 3D 펜선은 획의
 * 위상 리비전(`<모델 ID>:<메시 경로>:geometry-v2:<기하 해시>`)에 그 ID를 품는다. 다른 기기에서 같은 바이트를
 * 새 ID로 설치하면 이 값들이 어긋나 문서 적용이 거절되고 펜선이 "재투영 필요"로 숨는다.
 *
 * 여기서는 저장 당시 ID와 정확히 같은 값, 그리고 위 두 파생 규칙의 ID 자리만 바꾼다(호환 투영 영수증의
 * JSON 지문 문자열 안도 같은 규칙). 기하 해시는 그대로 두므로 모델 바이트가 같을 때만 펜선이 다시 유효해진다.
 * 결과는 기존 계약 검증기로 다시 검증한다.
 */
import { validateCharacterDocumentV3, type CharacterDocumentV3 } from "../document/character-document-document";
import { markCharacterGroomTopology, validateCharacterGroomDocument, type CharacterGroomDocument } from "../groom/character-groom-document";
import { parseCharacterPartPresetV1, type CharacterPartPreset } from "../presets/character-part-preset";
import { validateCharacterSurfaceInkDocument, type CharacterSurfaceInkDocument } from "../surface-ink/character-surface-ink";

export interface CharacterProjectIdentity {
  readonly modelId: string;
  readonly documentId: string;
}

/** 대칭 펜선이 아직 놓이지 못했을 때 붙는 개정 접두사. 안쪽은 원본 획의 개정이라 같은 규칙으로 옮긴다. */
const MIRROR_PENDING_REVISION_PREFIX = "mirror-pending:";

function rebaseRevision(value: string, from: string, to: string): string {
  if (from === to) return value;
  if (value.startsWith(MIRROR_PENDING_REVISION_PREFIX)) {
    return `${MIRROR_PENDING_REVISION_PREFIX}${rebaseRevision(value.slice(MIRROR_PENDING_REVISION_PREFIX.length), from, to)}`;
  }
  if (value.startsWith(`${from}:`)) return `${to}:${value.slice(from.length + 1)}`;
  const topology = `topology:${from}:`;
  return value.startsWith(topology) ? `topology:${to}:${value.slice(topology.length)}` : value;
}

type IdentityReviver = (key: string, value: unknown) => unknown;

/**
 * 호환 투영 영수증의 `sourceFingerprint`는 런타임 투영(모델 `assetId` 포함)을 `JSON.stringify`한 문자열이다.
 * 문자열 안의 ID도 같은 규칙으로 옮겨야 새 기기에서 같은 투영이 내는 지문과 같아진다. JSON 객체가 아니면
 * 형식을 알 수 없으므로 그대로 둔다.
 */
function rebaseFingerprint(value: string, reviver: IdentityReviver): string {
  try {
    const parsed: unknown = JSON.parse(value, reviver);
    return parsed !== null && typeof parsed === "object" ? JSON.stringify(parsed) : value;
  } catch {
    return value;
  }
}

function identityReviver(from: CharacterProjectIdentity, to: CharacterProjectIdentity): IdentityReviver {
  const reviver: IdentityReviver = (key, value) => {
    if (typeof value !== "string") return value;
    if ((key === "documentId" || key === "characterDocumentId") && value === from.documentId) return to.documentId;
    if ((key === "assetId" || key === "meshAssetId") && value === from.modelId) return to.modelId;
    if (key === "topologyRevision") return rebaseRevision(value, from.modelId, to.modelId);
    if (key === "sourceFingerprint") return rebaseFingerprint(value, reviver);
    return value;
  };
  return reviver;
}

function same(from: CharacterProjectIdentity, to: CharacterProjectIdentity): boolean {
  return from.modelId === to.modelId && from.documentId === to.documentId;
}

export function rebaseCharacterDocumentV3Identity(
  document: CharacterDocumentV3,
  from: CharacterProjectIdentity,
  to: CharacterProjectIdentity,
): CharacterDocumentV3 {
  if (same(from, to)) return document;
  const rebased: CharacterDocumentV3 = JSON.parse(JSON.stringify(document), identityReviver(from, to));
  return validateCharacterDocumentV3({
    ...rebased,
    topology: { ...rebased.topology, revision: rebaseRevision(rebased.topology.revision, from.modelId, to.modelId) },
  });
}

export function rebaseCharacterSurfaceInkIdentity(
  document: CharacterSurfaceInkDocument,
  from: CharacterProjectIdentity,
  to: CharacterProjectIdentity,
): CharacterSurfaceInkDocument {
  if (same(from, to)) return document;
  const rebased: CharacterSurfaceInkDocument = JSON.parse(JSON.stringify(document), identityReviver(from, to));
  return validateCharacterSurfaceInkDocument(rebased);
}

/** 그룸만 따로 복원할 때는 현재 문서의 위상 리비전에 묶는다. 맞지 않는 가이드는 재투영 필요로 표시된다. */
export function rebaseCharacterGroomIdentity(
  groom: CharacterGroomDocument,
  from: CharacterProjectIdentity,
  to: CharacterProjectIdentity,
  currentTopologyRevision: string,
): CharacterGroomDocument {
  const rebased: CharacterGroomDocument = same(from, to) ? groom : JSON.parse(JSON.stringify(groom), identityReviver(from, to));
  return markCharacterGroomTopology(validateCharacterGroomDocument(rebased), currentTopologyRevision);
}

export function rebaseCharacterProjectPresets(
  presets: readonly CharacterPartPreset[],
  from: CharacterProjectIdentity,
  to: CharacterProjectIdentity,
): readonly CharacterPartPreset[] {
  if (same(from, to)) return presets;
  return Object.freeze(presets.map((preset) => parseCharacterPartPresetV1(
    preset.sourceModel.assetId === from.modelId
      ? { ...preset, sourceModel: { ...preset.sourceModel, assetId: to.modelId } }
      : preset,
  )));
}

/**
 * 이 캐릭터와 관련된 개인 파츠 프리셋: 이 모델에서 저장했거나, 담긴 파츠가 지금 문서의 레시피에 쓰이는 것.
 * 다른 캐릭터용 프리셋까지 옮기지 않는다.
 */
export function pickCharacterProjectPresets(
  presets: readonly CharacterPartPreset[],
  document: Pick<CharacterDocumentV3, "recipe">,
  modelId: string,
): readonly CharacterPartPreset[] {
  const used = new Set<string>();
  for (const selection of Object.values(document.recipe.slots)) if (selection) used.add(selection.entryId);
  for (const selection of document.recipe.accessories) used.add(selection.entryId);
  for (const selection of Object.values(document.recipe.handPose)) if (selection) used.add(selection.entryId);
  return Object.freeze(presets.filter((preset) => preset.sourceModel.assetId === modelId
    || (preset.payload.selections ?? []).some((selection) => used.has(selection.entryId))
    || Object.values(preset.payload.handPose ?? {}).some((selection) => selection !== undefined && used.has(selection.entryId))));
}
