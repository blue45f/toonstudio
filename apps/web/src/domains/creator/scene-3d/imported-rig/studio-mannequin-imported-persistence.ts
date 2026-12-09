import type { StudioMannequinPersistentState, StudioMannequinPose } from "../studio-mannequin-poses";
import { parseStudioMannequinImportedState, type StudioMannequinImportedActorState } from "./studio-mannequin-imported-state";

export const STUDIO_MANNEQUIN_IMPORTED_DOCUMENT_VERSION = 4;

/** 쇄골이 없는 실제 rig의 중복 가상 관절에 저장 포즈를 몰래 합산하지 않는다. */
export function canApplyStudioMannequinImportedPose(actor: StudioMannequinImportedActorState | undefined, pose: StudioMannequinPose): boolean {
  if (!actor) return true;
  return (["leftShoulder", "rightShoulder"] as const).every(joint => actor.joints[joint]
    || (pose.joints[joint] ?? [0, 0, 0]).every(value => Number.isFinite(value) && Math.abs(value) <= 1e-7));
}

/** 정본 v1~3 serializer의 정규화를 재사용하며 새 모델이 있을 때만 v4를 만든다. */
export function serializeStudioMannequinImportedDocument(
  state: StudioMannequinPersistentState,
  serializeBase: (state: StudioMannequinPersistentState) => string,
  maxBytes: number,
): string {
  const { imported, ...baseState } = state;
  const models = parseStudioMannequinImportedState(imported);
  if (!models || (models.partner && !baseState.partner)
    || !canApplyStudioMannequinImportedPose(models.lead, baseState.pose)
    || (baseState.partner && !canApplyStudioMannequinImportedPose(models.partner, baseState.partner.pose))) {
    throw new Error("The imported mannequin state cannot be serialized.");
  }
  const base: unknown = JSON.parse(serializeBase(baseState));
  if (!base || typeof base !== "object" || Array.isArray(base)) throw new Error("The canonical mannequin document is invalid.");
  const result = JSON.stringify({ ...base, version: STUDIO_MANNEQUIN_IMPORTED_DOCUMENT_VERSION, imported: models });
  if (new TextEncoder().encode(result).byteLength > maxBytes) throw new Error("The mannequin state exceeds the document size limit.");
  return result;
}

/** 저장 파일에 model 원문/내부 key가 없어도 기존 정본 parser로 pose·rig·partner를 먼저 검증한다. */
export function parseStudioMannequinImportedDocument(
  value: Record<string, unknown>,
  parseBase: (value: unknown) => StudioMannequinPersistentState | null,
  versions: { readonly single: number; readonly duo: number; readonly rig: number },
): StudioMannequinPersistentState | null {
  const imported = parseStudioMannequinImportedState(value.imported);
  if (!imported) return null;
  const { imported: _model, ...baseValue } = value;
  const base = parseBase({ ...baseValue, version: value.rig === undefined ? (value.partner === undefined ? versions.single : versions.duo) : versions.rig });
  if (!base || (imported.partner && !base.partner)
    || !canApplyStudioMannequinImportedPose(imported.lead, base.pose)
    || (base.partner && !canApplyStudioMannequinImportedPose(imported.partner, base.partner.pose))) return null;
  return { ...base, imported };
}

/** 기존 버전은 전혀 재작성하지 않고 새 envelope만 동일 24KiB 경계 안에서 분기한다. */
export function readStudioMannequinImportedEnvelope(
  raw: unknown,
  parseBase: (value: unknown) => StudioMannequinPersistentState | null,
  maxBytes: number,
  versions: { readonly single: number; readonly duo: number; readonly rig: number },
): { readonly handled: false } | { readonly handled: true; readonly state: StudioMannequinPersistentState | null } {
  let value: unknown = raw;
  if (typeof raw === "string") {
    if (raw.length > maxBytes) return { handled: false };
    try { value = JSON.parse(raw); } catch { return { handled: false }; }
  }
  if (!value || typeof value !== "object" || Array.isArray(value) || !("version" in value)
    || value.version !== STUDIO_MANNEQUIN_IMPORTED_DOCUMENT_VERSION) return { handled: false };
  try {
    if (new TextEncoder().encode(typeof raw === "string" ? raw : JSON.stringify(value)).byteLength > maxBytes) {
      return { handled: true, state: null };
    }
    return { handled: true, state: parseStudioMannequinImportedDocument(value as Record<string, unknown>, parseBase, versions) };
  } catch { return { handled: true, state: null }; }
}
