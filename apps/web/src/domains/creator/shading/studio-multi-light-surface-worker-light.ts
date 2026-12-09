import { copyStudioMultiLightSurfaceArtisticResponse } from "./studio-multi-light-surface-artistic";
import { hasOnlyKeys, isFiniteNumber, isPlainRecord } from "./studio-multi-light-surface-worker-values";

/** 직렬화된 광원을 복제한다. 실제 연산은 워커 호스트의 오라클이 담당한다. */
export function copyTuple3(
  value: unknown,
): readonly [number, number, number] | null {
  if (
    !Array.isArray(value)
    || value.length !== 3
    || !value.every(isFiniteNumber)
  ) return null;
  return Object.freeze([value[0], value[1], value[2]]);
}

function copyAttenuation(value: unknown) {
  if (
    !isPlainRecord(value)
    || !hasOnlyKeys(value, ["kind", "range", "minimumDistance"])
    || (
      value.kind !== "inverse-square"
      && value.kind !== "smooth-range"
    )
    || !isFiniteNumber(value.range)
    || !isFiniteNumber(value.minimumDistance)
  ) return null;
  return Object.freeze({
    kind: value.kind,
    range: value.range,
    minimumDistance: value.minimumDistance,
  });
}

export function copyLight(value: unknown) {
  if (
    !isPlainRecord(value)
    || typeof value.id !== "string"
    || value.id.length === 0
    || !isFiniteNumber(value.intensity)
  ) return null;
  const artistic = Object.hasOwn(value, "artistic") ? copyStudioMultiLightSurfaceArtisticResponse(value.artistic) : undefined;
  if (artistic === null) return null;
  const extra = artistic && (artistic.backlightStrength > 0 || artistic.rimStrength > 0) ? { artistic } : {};
  const color = copyTuple3(value.color);
  if (!color) return null;
  if (
    value.kind === "directional"
    && hasOnlyKeys(
      value,
      ["id", "kind", "direction", "color", "intensity"], ["artistic"],
    )
  ) {
    const direction = copyTuple3(value.direction);
    return direction
      ? Object.freeze({
          id: value.id,
          kind: "directional" as const,
          direction,
          color,
          intensity: value.intensity,
          ...extra,
        })
      : null;
  }
  if (
    value.kind === "point"
    && hasOnlyKeys(
      value,
      ["id", "kind", "position", "color", "intensity", "attenuation"], ["artistic"],
    )
  ) {
    const position = copyTuple3(value.position);
    const attenuation = copyAttenuation(value.attenuation);
    return position && attenuation
      ? Object.freeze({
          id: value.id,
          kind: "point" as const,
          position,
          color,
          intensity: value.intensity,
          attenuation,
          ...extra,
        })
      : null;
  }
  if (
    value.kind === "spot"
    && hasOnlyKeys(value, [
      "id",
      "kind",
      "position",
      "direction",
      "color",
      "intensity",
      "attenuation",
      "innerConeDegrees",
      "outerConeDegrees",
    ], ["artistic"])
    && isFiniteNumber(value.innerConeDegrees)
    && isFiniteNumber(value.outerConeDegrees)
  ) {
    const position = copyTuple3(value.position);
    const direction = copyTuple3(value.direction);
    const attenuation = copyAttenuation(value.attenuation);
    return position && direction && attenuation
      ? Object.freeze({
          id: value.id,
          kind: "spot" as const,
          position,
          direction,
          color,
          intensity: value.intensity,
          attenuation,
          innerConeDegrees: value.innerConeDegrees,
          outerConeDegrees: value.outerConeDegrees,
          ...extra,
        })
      : null;
  }
  return null;
}

