import type { StudioBg3dModelAttachment } from "../../bg3d/studio-bg3d-scene-document-types";
import { normalizeStudioBg3dGlbAttachment } from "../../contracts/studio-bg3d-model-attachment";
import { parseStudioMannequinImportedJointPaths, type StudioMannequinImportedJointPaths } from "./studio-mannequin-imported-paths";

export interface StudioMannequinImportedActorState {
  readonly version: 1;
  readonly model: StudioBg3dModelAttachment;
  readonly joints: StudioMannequinImportedJointPaths;
  readonly calibration: "canonical-rest-v1";
}
export type StudioMannequinImportedState = Readonly<Partial<Record<"lead" | "partner", StudioMannequinImportedActorState>>>;

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

/** 공개 attachment와 관절 경로만 직렬화한다. 내부 저장 key·URL·Three 객체는 문서에 넣지 않는다. */
export function parseStudioMannequinImportedActorState(value: unknown): StudioMannequinImportedActorState | null {
  const input = record(value);
  if (!input || input.version !== 1 || input.calibration !== "canonical-rest-v1"
    || Object.keys(input).some(key => !["version", "model", "joints", "calibration"].includes(key))) return null;
  const model = normalizeStudioBg3dGlbAttachment(input.model), joints = parseStudioMannequinImportedJointPaths(input.joints);
  if (!model || !joints) return null;
  return Object.freeze({ version: 1, model, joints, calibration: "canonical-rest-v1" });
}

export function parseStudioMannequinImportedState(value: unknown): StudioMannequinImportedState | null {
  const input = record(value);
  if (!input || !Object.keys(input).length || Object.keys(input).some(key => key !== "lead" && key !== "partner")) return null;
  const result: Partial<Record<"lead" | "partner", StudioMannequinImportedActorState>> = {};
  for (const id of ["lead", "partner"] as const) {
    if (input[id] === undefined) continue;
    const actor = parseStudioMannequinImportedActorState(input[id]);
    if (!actor) return null;
    result[id] = actor;
  }
  return Object.freeze(result);
}
