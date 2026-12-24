/**
 * Studio Advanced Ruler Guide Snap
 *
 * DOM/React/Konva independent geometry for the three Clip Studio Paint style special rulers:
 * parallel-line (평행선), concentric-circle (동심원) and radial-line (방사선). Each ruler mirrors the
 * curve/fisheye contract: a tolerant canonicalizer that never invokes accessors, an immutable snap
 * session captured at pointer-down so editing the ruler mid-stroke cannot bend an in-flight
 * stroke, and pure per-sample projection that rewrites positions only — callers keep pressure,
 * tilt and timestamp attributes untouched.
 */

export interface StudioGuidePoint {
  readonly x: number;
  readonly y: number;
}

export interface StudioParallelRuler {
  readonly id: string;
  /** Line direction in degrees, canonical range [0, 180). */
  readonly angleDeg: number;
  /** Display anchor for overlay guides and handles; snapping ignores it. */
  readonly originX: number;
  readonly originY: number;
  /** Display-only spacing between neighboring guide lines. */
  readonly guideSpacing: number;
}

/** 동심원자가 타원일 때의 모양. 타원의 크기는 획이 시작한 자리로 정해지므로 적지 않는다. */
export interface StudioConcentricEllipse {
  /** 긴 반지름에 대한 짧은 반지름의 비율. `STUDIO_CONCENTRIC_MIN_RATIO` 이상 1 미만이다. */
  readonly ratio: number;
  /** 긴 축의 각도(도). 오른쪽이 0이고 시계 방향으로 커지며, 0 이상 180 미만이다. */
  readonly angleDeg: number;
}

export interface StudioConcentricRuler {
  readonly id: string;
  readonly centerX: number;
  readonly centerY: number;
  /** Display-only spacing between neighboring guide circles. */
  readonly guideSpacing: number;
  /** 없으면 원이다. */
  readonly ellipse?: StudioConcentricEllipse;
}

export interface StudioRadialRuler {
  readonly id: string;
  readonly centerX: number;
  readonly centerY: number;
}

/** Immutable, persistent stroke state captured at pointer-down. */
export interface StudioParallelSnapSession {
  readonly version: 1;
  readonly ruler: StudioParallelRuler;
  /** Stroke start; every snapped point lies on the line through it with the ruler direction. */
  readonly origin: StudioGuidePoint;
  readonly direction: StudioGuidePoint;
}

export interface StudioConcentricSnapSession {
  readonly version: 1;
  readonly ruler: StudioConcentricRuler;
  readonly center: StudioGuidePoint;
  /** Constant |strokeStart − center| captured at pointer-down. 타원이면 획이 시작한 타원의 긴 반지름이다. */
  readonly radius: number;
  /** Tie-breaker so a sample exactly on the center stays deterministic. 타원이면 원으로 편 뒤의 각도다. */
  readonly lastAngle: number;
}

export interface StudioRadialSnapSession {
  readonly version: 1;
  readonly ruler: StudioRadialRuler;
  readonly center: StudioGuidePoint;
  /** Unit direction from center through the stroke start. */
  readonly direction: StudioGuidePoint;
}

export interface StudioParallelSnapTransition {
  readonly session: StudioParallelSnapSession;
  readonly point: StudioGuidePoint;
}

export interface StudioConcentricSnapTransition {
  readonly session: StudioConcentricSnapSession;
  readonly point: StudioGuidePoint;
}

export interface StudioRadialSnapTransition {
  readonly session: StudioRadialSnapSession;
  readonly point: StudioGuidePoint;
}

export const STUDIO_GUIDE_RULER_MAX_COORDINATE = 10_000_000;
export const STUDIO_GUIDE_RULER_MIN_SPACING = 16;
export const STUDIO_GUIDE_RULER_MAX_SPACING = 512;
export const STUDIO_GUIDE_RULER_DEFAULT_SPACING = 96;
/** 이보다 납작한 타원은 선과 구별되지 않는다. */
export const STUDIO_CONCENTRIC_MIN_RATIO = 0.01;

export const DEFAULT_STUDIO_PARALLEL_RULER: StudioParallelRuler = Object.freeze({
  id: "parallel-ruler",
  angleDeg: 0,
  originX: 0,
  originY: 0,
  guideSpacing: STUDIO_GUIDE_RULER_DEFAULT_SPACING,
});

export const DEFAULT_STUDIO_CONCENTRIC_RULER: StudioConcentricRuler = Object.freeze({
  id: "concentric-ruler",
  centerX: 0,
  centerY: 0,
  guideSpacing: STUDIO_GUIDE_RULER_DEFAULT_SPACING,
});

export const DEFAULT_STUDIO_RADIAL_RULER: StudioRadialRuler = Object.freeze({
  id: "radial-ruler",
  centerX: 0,
  centerY: 0,
});

const MAX_IDENTIFIER_LENGTH = 160;
/** Below this |strokeStart − center| a circle/ray direction is undefined and snapping fails closed. */
const CENTER_EPSILON = 1e-6;

export function finiteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function ownDataValue(record: object, key: string): unknown {
  try {
    const descriptor = Object.getOwnPropertyDescriptor(record, key);
    return descriptor && "value" in descriptor ? descriptor.value : undefined;
  } catch {
    return undefined;
  }
}

function validIdentifier(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_IDENTIFIER_LENGTH) {
    return false;
  }
  return ![...value].some((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint <= 31 || (codePoint >= 127 && codePoint <= 159);
  });
}

export function clamp(value: number, minimum: number, maximum: number): number {
  return Math.min(maximum, Math.max(minimum, value));
}

function canonicalNumber(
  value: unknown,
  fallback: number,
  minimum: number,
  maximum: number
): number {
  return finiteNumber(value) ? clamp(value, minimum, maximum) : fallback;
}

function canonicalCoordinate(value: unknown, fallback: number): number {
  return canonicalNumber(
    value,
    fallback,
    -STUDIO_GUIDE_RULER_MAX_COORDINATE,
    STUDIO_GUIDE_RULER_MAX_COORDINATE
  );
}

function canonicalSpacing(value: unknown, fallback: number): number {
  return canonicalNumber(
    value,
    fallback,
    STUDIO_GUIDE_RULER_MIN_SPACING,
    STUDIO_GUIDE_RULER_MAX_SPACING
  );
}

/** Wraps a finite angle into the canonical parallel-line range [0, 180). */
export function normalizeStudioParallelAngleDeg(value: number): number {
  const wrapped = value % 180;
  const normalized = wrapped < 0 ? wrapped + 180 : wrapped;
  // -1e-14 % 180 wraps to exactly 180 after the negative correction; keep the range half-open.
  return normalized === 180 ? 0 : normalized;
}

function pointIsFinite(point: StudioGuidePoint): boolean {
  return finiteNumber(point.x) && finiteNumber(point.y)
    && Math.abs(point.x) <= STUDIO_GUIDE_RULER_MAX_COORDINATE
    && Math.abs(point.y) <= STUDIO_GUIDE_RULER_MAX_COORDINATE;
}

function freezePoint(point: StudioGuidePoint): StudioGuidePoint {
  return Object.freeze({ x: point.x, y: point.y });
}

function sourceRecord(value: unknown): object {
  return value && typeof value === "object" && !Array.isArray(value) ? value : {};
}

function canonicalIdentifier(value: unknown, fallback: string): string {
  return validIdentifier(value) ? value : fallback;
}

/**
 * Canonicalizes untrusted parallel-ruler settings without invoking accessors. Malformed fields use
 * defaults, finite out-of-range values clamp, and the angle wraps into [0, 180).
 */
export function canonicalizeStudioParallelRuler(value: unknown): StudioParallelRuler {
  const source = sourceRecord(value);
  const angleValue = ownDataValue(source, "angleDeg");
  return Object.freeze({
    id: canonicalIdentifier(ownDataValue(source, "id"), DEFAULT_STUDIO_PARALLEL_RULER.id),
    angleDeg: normalizeStudioParallelAngleDeg(
      finiteNumber(angleValue) ? angleValue : DEFAULT_STUDIO_PARALLEL_RULER.angleDeg
    ),
    originX: canonicalCoordinate(
      ownDataValue(source, "originX"),
      DEFAULT_STUDIO_PARALLEL_RULER.originX
    ),
    originY: canonicalCoordinate(
      ownDataValue(source, "originY"),
      DEFAULT_STUDIO_PARALLEL_RULER.originY
    ),
    guideSpacing: canonicalSpacing(
      ownDataValue(source, "guideSpacing"),
      DEFAULT_STUDIO_PARALLEL_RULER.guideSpacing
    ),
  });
}

/** 비율이 수가 아니거나 1 이상이면 원이다. */
function canonicalConcentricEllipse(value: unknown): StudioConcentricEllipse | undefined {
  const source = sourceRecord(value);
  const ratio = ownDataValue(source, "ratio");
  const angleDeg = ownDataValue(source, "angleDeg");
  return finiteNumber(ratio) && ratio < 1
    ? Object.freeze({
        ratio: Math.max(STUDIO_CONCENTRIC_MIN_RATIO, ratio),
        angleDeg: normalizeStudioParallelAngleDeg(finiteNumber(angleDeg) ? angleDeg : 0),
      })
    : undefined;
}

/** Canonicalizes untrusted concentric-ruler settings; same tolerance model as the parallel ruler. */
export function canonicalizeStudioConcentricRuler(value: unknown): StudioConcentricRuler {
  const source = sourceRecord(value);
  const ellipse = canonicalConcentricEllipse(ownDataValue(source, "ellipse"));
  return Object.freeze({
    id: canonicalIdentifier(ownDataValue(source, "id"), DEFAULT_STUDIO_CONCENTRIC_RULER.id),
    centerX: canonicalCoordinate(
      ownDataValue(source, "centerX"),
      DEFAULT_STUDIO_CONCENTRIC_RULER.centerX
    ),
    centerY: canonicalCoordinate(
      ownDataValue(source, "centerY"),
      DEFAULT_STUDIO_CONCENTRIC_RULER.centerY
    ),
    guideSpacing: canonicalSpacing(
      ownDataValue(source, "guideSpacing"),
      DEFAULT_STUDIO_CONCENTRIC_RULER.guideSpacing
    ),
    ...(ellipse ? { ellipse } : {}),
  });
}

/** Canonicalizes untrusted radial-ruler settings; same tolerance model as the parallel ruler. */
export function canonicalizeStudioRadialRuler(value: unknown): StudioRadialRuler {
  const source = sourceRecord(value);
  return Object.freeze({
    id: canonicalIdentifier(ownDataValue(source, "id"), DEFAULT_STUDIO_RADIAL_RULER.id),
    centerX: canonicalCoordinate(
      ownDataValue(source, "centerX"),
      DEFAULT_STUDIO_RADIAL_RULER.centerX
    ),
    centerY: canonicalCoordinate(
      ownDataValue(source, "centerY"),
      DEFAULT_STUDIO_RADIAL_RULER.centerY
    ),
  });
}

export function directionFromAngleDeg(angleDeg: number): StudioGuidePoint {
  const radians = (angleDeg * Math.PI) / 180;
  return { x: Math.cos(radians), y: Math.sin(radians) };
}

/** Captures a deep-frozen parallel session; every snapped point stays on the start-point line. */
export function beginStudioParallelSnapSession(
  rulerValue: unknown,
  strokeStart: StudioGuidePoint
): StudioParallelSnapSession | null {
  const ruler = canonicalizeStudioParallelRuler(rulerValue);
  if (!pointIsFinite(strokeStart)) return null;
  return Object.freeze({
    version: 1 as const,
    ruler,
    origin: freezePoint(strokeStart),
    direction: freezePoint(directionFromAngleDeg(ruler.angleDeg)),
  });
}

/** Orthogonal projection onto the session line; the input session is never mutated. */
export function snapStudioParallelPoint(
  session: StudioParallelSnapSession,
  point: StudioGuidePoint
): StudioParallelSnapTransition | null {
  if (session.version !== 1 || !pointIsFinite(point)) return null;
  const along = (point.x - session.origin.x) * session.direction.x
    + (point.y - session.origin.y) * session.direction.y;
  if (!finiteNumber(along)) return null;
  return Object.freeze({
    session,
    point: freezePoint({
      x: session.origin.x + session.direction.x * along,
      y: session.origin.y + session.direction.y * along,
    }),
  });
}

/** 중심에서 잰 타원 위의 자리를, 긴 축이 가로이고 반지름이 긴 반지름인 원 위의 자리로 편다. */
export function stretchEllipseToCircle(
  { ratio, angleDeg }: StudioConcentricEllipse,
  { x, y }: StudioGuidePoint
): StudioGuidePoint {
  const axis = directionFromAngleDeg(angleDeg);
  return { x: x * axis.x + y * axis.y, y: (y * axis.x - x * axis.y) / ratio };
}

/** `stretchEllipseToCircle`의 반대. */
export function squashCircleToEllipse(
  { ratio, angleDeg }: StudioConcentricEllipse,
  { x, y }: StudioGuidePoint
): StudioGuidePoint {
  const axis = directionFromAngleDeg(angleDeg);
  const across = y * ratio;
  return { x: x * axis.x - across * axis.y, y: x * axis.y + across * axis.x };
}

/** 중심에서 잰 자리. 타원이면 원으로 편 자리다. */
function concentricOffset({ centerX, centerY, ellipse }: StudioConcentricRuler, point: StudioGuidePoint): StudioGuidePoint {
  const offset = { x: point.x - centerX, y: point.y - centerY };
  return ellipse ? stretchEllipseToCircle(ellipse, offset) : offset;
}

/**
 * Captures a concentric session. A stroke starting on the center has no defined circle and fails
 * closed with `null`, matching the curve ruler's degenerate-input contract.
 */
export function beginStudioConcentricSnapSession(
  rulerValue: unknown,
  strokeStart: StudioGuidePoint
): StudioConcentricSnapSession | null {
  const ruler = canonicalizeStudioConcentricRuler(rulerValue);
  if (!pointIsFinite(strokeStart)) return null;
  const offset = concentricOffset(ruler, strokeStart);
  const radius = Math.hypot(offset.x, offset.y);
  if (!finiteNumber(radius) || radius < CENTER_EPSILON) return null;
  return Object.freeze({
    version: 1 as const,
    ruler,
    center: freezePoint({ x: ruler.centerX, y: ruler.centerY }),
    radius,
    lastAngle: Math.atan2(offset.y, offset.x),
  });
}

/**
 * Radially projects one sample onto the constant-radius circle and returns a new immutable
 * session. A sample exactly on the center reuses the previous angle deterministically.
 *
 * 타원은 원으로 펴서 붙이고 되누른다. 그러면 중심에서 점을 지나 뻗은 선이 타원과 만나는 곳에 붙고, 중심 말고는 어디를 지나가도 붙는 자리가
 * 이어진다. 가장 가까운 점에 붙이면 긴 축을 건너는 순간 반대편으로 건너뛴다(긴 반지름 484px, 비율 0.4에서 1px을 움직일 때 310px).
 */
export function snapStudioConcentricPoint(
  session: StudioConcentricSnapSession,
  point: StudioGuidePoint
): StudioConcentricSnapTransition | null {
  if (session.version !== 1 || !pointIsFinite(point) || !finiteNumber(session.radius)
    || session.radius < CENTER_EPSILON) return null;
  const { ellipse } = session.ruler;
  const offset = concentricOffset(session.ruler, point);
  const length = Math.hypot(offset.x, offset.y);
  const angle = length < CENTER_EPSILON ? session.lastAngle : Math.atan2(offset.y, offset.x);
  if (!finiteNumber(angle)) return null;
  const onCircle = { x: Math.cos(angle) * session.radius, y: Math.sin(angle) * session.radius };
  const snapped = ellipse ? squashCircleToEllipse(ellipse, onCircle) : onCircle;
  return Object.freeze({
    session: Object.freeze({ ...session, lastAngle: angle }),
    point: freezePoint({
      x: session.center.x + snapped.x,
      y: session.center.y + snapped.y,
    }),
  });
}

/**
 * Captures a radial session. A stroke starting on the center has no defined ray direction and
 * fails closed with `null`.
 */
export function beginStudioRadialSnapSession(
  rulerValue: unknown,
  strokeStart: StudioGuidePoint
): StudioRadialSnapSession | null {
  const ruler = canonicalizeStudioRadialRuler(rulerValue);
  if (!pointIsFinite(strokeStart)) return null;
  const deltaX = strokeStart.x - ruler.centerX;
  const deltaY = strokeStart.y - ruler.centerY;
  const length = Math.hypot(deltaX, deltaY);
  if (!finiteNumber(length) || length < CENTER_EPSILON) return null;
  return Object.freeze({
    version: 1 as const,
    ruler,
    center: freezePoint({ x: ruler.centerX, y: ruler.centerY }),
    direction: freezePoint({ x: deltaX / length, y: deltaY / length }),
  });
}

/**
 * Orthogonal projection onto the ray from center through the stroke start. The signed distance is
 * clamped at zero so a sample can never cross to the opposite side of the center.
 */
export function snapStudioRadialPoint(
  session: StudioRadialSnapSession,
  point: StudioGuidePoint
): StudioRadialSnapTransition | null {
  if (session.version !== 1 || !pointIsFinite(point)) return null;
  const along = (point.x - session.center.x) * session.direction.x
    + (point.y - session.center.y) * session.direction.y;
  if (!finiteNumber(along)) return null;
  const clamped = Math.max(0, along);
  return Object.freeze({
    session,
    point: freezePoint({
      x: session.center.x + session.direction.x * clamped,
      y: session.center.y + session.direction.y * clamped,
    }),
  });
}

/** Mirrors the authored line family around `canvasWidth / 2`; spacing is unchanged. */
export function mirrorStudioParallelRulerHorizontally(
  rulerValue: unknown,
  canvasWidth: number
): StudioParallelRuler | null {
  if (!finiteNumber(canvasWidth) || Math.abs(canvasWidth) > STUDIO_GUIDE_RULER_MAX_COORDINATE) {
    return null;
  }
  const ruler = canonicalizeStudioParallelRuler(rulerValue);
  return canonicalizeStudioParallelRuler({
    ...ruler,
    originX: canvasWidth - ruler.originX,
    angleDeg: normalizeStudioParallelAngleDeg(180 - ruler.angleDeg),
  });
}

/** Mirrors the authored center around `canvasWidth / 2`; spacing is unchanged. 타원은 긴 축의 각도도 뒤집는다. */
export function mirrorStudioConcentricRulerHorizontally(
  rulerValue: unknown,
  canvasWidth: number
): StudioConcentricRuler | null {
  if (!finiteNumber(canvasWidth) || Math.abs(canvasWidth) > STUDIO_GUIDE_RULER_MAX_COORDINATE) {
    return null;
  }
  const { ellipse, ...ruler } = canonicalizeStudioConcentricRuler(rulerValue);
  return canonicalizeStudioConcentricRuler({
    ...ruler,
    centerX: canvasWidth - ruler.centerX,
    ...(ellipse ? { ellipse: { ...ellipse, angleDeg: 180 - ellipse.angleDeg } } : {}),
  });
}

/** Mirrors the authored center around `canvasWidth / 2`. */
export function mirrorStudioRadialRulerHorizontally(
  rulerValue: unknown,
  canvasWidth: number
): StudioRadialRuler | null {
  if (!finiteNumber(canvasWidth) || Math.abs(canvasWidth) > STUDIO_GUIDE_RULER_MAX_COORDINATE) {
    return null;
  }
  const ruler = canonicalizeStudioRadialRuler(rulerValue);
  return canonicalizeStudioRadialRuler({
    ...ruler,
    centerX: canvasWidth - ruler.centerX,
  });
}
