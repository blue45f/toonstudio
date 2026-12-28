import type { StudioAdvancedRuler } from "../workspace/advanced-ruler-document";

/**
 * 포인터 다운 시점에 활성 고급 자(ruler)를 스냅샷으로 분리해, 획 도중 자가 수정돼도
 * 진행 중인 획이 휘지 않도록 한다. `structuredClone` 대신 타입별 얕은 복사로 할당을 줄인다.
 */
export function cloneStudioAdvancedRuler(ruler: StudioAdvancedRuler): StudioAdvancedRuler {
  const scope = { ...ruler.scope };
  switch (ruler.type) {
    case "curve":
      return {
        ...ruler,
        scope,
        p0: { ...ruler.p0 },
        p1: { ...ruler.p1 },
        p2: { ...ruler.p2 },
        p3: { ...ruler.p3 },
      };
    case "concentric":
      return ruler.ellipse
        ? { ...ruler, scope, ellipse: { ...ruler.ellipse } }
        : { ...ruler, scope };
    case "fisheye":
    case "parallel":
    case "radial":
      return { ...ruler, scope };
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function clonePlainValue(value: unknown): unknown {
  if (Array.isArray(value)) return value.map((item) => clonePlainValue(item));
  if (!isPlainRecord(value)) return value;
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    copy[key] = clonePlainValue(value[key]);
  }
  return copy;
}

function cloneStylusPressureProfile(value: unknown): unknown {
  if (!isPlainRecord(value)) return clonePlainValue(value);
  const points = value["points"];
  return {
    ...value,
    ...(Array.isArray(points)
      ? { points: points.map((point) => (isPlainRecord(point) ? { ...point } : clonePlainValue(point))) }
      : {}),
  };
}

/**
 * `drawingInputSettingsRef.current` 스냅샷을 `structuredClone` 없이 중첩 가변 참조로부터 격리 복사한다.
 * 알려진 필드는 전용 복사를 쓰고, 테스트 픽스처 등의 추가 평문 객체·배열은 재귀 복사한다.
 */
export function cloneDrawingInputSettingsSnapshot<T>(settings: T): T {
  if (!isPlainRecord(settings)) return settings;
  const copy: Record<string, unknown> = {};
  for (const key of Object.keys(settings)) {
    const value = settings[key];
    if (
      key === "advancedRuler" &&
      isPlainRecord(value) &&
      typeof value["type"] === "string" &&
      isPlainRecord(value["scope"])
    ) {
      copy[key] = cloneStudioAdvancedRuler(value as unknown as StudioAdvancedRuler);
    } else if (key === "vanishingPoints" && Array.isArray(value)) {
      copy[key] = value.map((point) => (isPlainRecord(point) ? { ...point } : clonePlainValue(point)));
    } else if (key === "stylusPressureProfile") {
      copy[key] = cloneStylusPressureProfile(value);
    } else {
      copy[key] = clonePlainValue(value);
    }
  }
  return copy as T;
}
