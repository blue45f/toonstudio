import type { StagePictureFaceValues } from "../reverse-kit/stage-picture-faces";
import type { resolveStageFaceSupport } from "./studio-stage-character-controls";

export type StageFaceFields = ReturnType<typeof resolveStageFaceSupport>["fields"];
export type StageExpressionPart = "mouth" | "eyes" | "brows";

function partOf(field: StageFaceFields[number]["field"]): StageExpressionPart {
  if (field === "mouth" || field === "jaw") return "mouth";
  if (field === "leftEye" || field === "rightEye" || field === "bothEyes") return "eyes";
  return "brows";
}

/** 0에 가까운 오차는 움직임으로 취급하지 않는다. 감지되지 않은 부위나 지원하지 않는 방향은 건드리지 않는다. */
export function planStagePictureExpression(
  fields: StageFaceFields, values: StagePictureFaceValues, parts: ReadonlySet<StageExpressionPart>, intensity: number,
) {
  const keys = new Set<string>();
  const weights: { key: string; weight: number }[] = [];
  const available = new Set<StageExpressionPart>();
  const preview: StagePictureFaceValues = {};
  const separate = fields.some(item => item.field === "leftEye" || item.field === "rightEye");
  const amplitude = Number.isFinite(intensity) ? Math.min(1.5, Math.max(0.25, intensity)) : 1;
  for (const { field, positive, negative } of fields) {
    const both = field === "bothEyes";
    const measured = both ? (
      separate || values.leftEye === undefined || values.rightEye === undefined
        ? undefined : Math.min(values.leftEye, values.rightEye)
    ) : values[field];
    if (measured === undefined || !Number.isFinite(measured) || Math.abs(measured) > 1) continue;
    const destination = measured < 0 ? negative : positive;
    if (measured !== 0 && !destination.length) continue;
    const part = partOf(field);
    const strength = Math.min(1, Math.max(0, Math.abs(measured) - 0.04) / 0.96 * amplitude);
    const weight = Math.round(strength * 1000) / 1000;
    available.add(part);
    if (!parts.has(part)) continue;
    for (const key of [...positive, ...negative]) keys.add(key);
    if (weight > 0) for (const key of destination) weights.push({ key, weight });
    if (both) preview.leftEye = preview.rightEye = weight;
    else preview[field] = measured < 0 ? -weight : weight;
  }
  return { keys, weights, available, preview };
}
