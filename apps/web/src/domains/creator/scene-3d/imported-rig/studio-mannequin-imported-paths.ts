import { STUDIO_MANNEQUIN_JOINT_IDS, type StudioMannequinJointId } from "../studio-mannequin-model";

export type StudioMannequinImportedJointPaths = Readonly<Partial<Record<StudioMannequinJointId, string>>>;
const PATH_PATTERN = /^(?:0|[1-9]\d*)(?:\/(?:0|[1-9]\d*))*$/u;

/** 저장된 매핑은 명시적인 17~19개 관절과 제한된 자식 index 경로만 받는다. */
export function parseStudioMannequinImportedJointPaths(value: unknown): StudioMannequinImportedJointPaths | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const entries = Object.entries(value), result: Partial<Record<StudioMannequinJointId, string>> = {}, used = new Set<string>();
  if (entries.length < 17 || entries.length > STUDIO_MANNEQUIN_JOINT_IDS.length) return null;
  for (const [key, path] of entries) {
    const id = STUDIO_MANNEQUIN_JOINT_IDS.find(joint => joint === key);
    if (!id || typeof path !== "string" || path.length > 512 || !PATH_PATTERN.test(path) || used.has(path)
      || path.split("/").some(part => !Number.isSafeInteger(Number(part)))) return null;
    used.add(path); result[id] = path;
  }
  if (STUDIO_MANNEQUIN_JOINT_IDS.some(id => id !== "leftShoulder" && id !== "rightShoulder" && !result[id])) return null;
  return Object.freeze(result);
}

