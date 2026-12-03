/**
 * 백플레이트 투시 맞춤 — 소실점으로 카메라 초점거리·피치·롤을 구하는 순수 기하.
 *
 * 공개 기하(Caprile & Torre, "Using vanishing points for camera calibration", IJCV 1990)만 쓴다.
 * - 화면 좌표는 캔버스 표면의 CSS 픽셀(왼쪽 위 원점, y 아래)로 받고, 계산은 주점 c(캔버스 중심)를
 *   원점으로 y 를 위로 둔 좌표에서 한다. 셰이퍼 카메라는 렌즈 이동이 없어 주점이 캔버스 중심이다.
 * - 서로 직교하는 두 수평 방향의 소실점 v1·v2 가 있으면 f = √(−(v1−c)·(v2−c)) 이고, 수평선은 v1·v2 를
 *   지난다. 수평선 기울기가 롤, 주점에서 수평선까지 거리 d 가 피치(tan θ = −d / f)다.
 * - 1점 투시는 수평선과 사용자 렌즈값(35mm 환산 mm)만으로 피치·롤을 맞추고 화각은 렌즈값을 따른다.
 *
 * 카메라 모델: 월드 y 가 위, 카메라는 −Z 를 본다. 카메라 좌표의 방향 (x, y, −f) 를 롤 φ(시선축),
 * 피치 θ(오른쪽 축), 요(월드 y)로 돌리면 수평 방향(월드 y = 0)의 상은 x·sinφ + y·cosφ = −f·tanθ 다.
 */

export interface BackplatePoint {
  readonly x: number;
  readonly y: number;
}

export interface BackplateSegment {
  readonly a: BackplatePoint;
  readonly b: BackplatePoint;
}

export interface BackplateSurfaceSize {
  readonly width: number;
  readonly height: number;
}

export type BackplatePerspectiveErrorCode =
  | "surface"
  | "short-line"
  | "parallel"
  | "same-vanishing-point"
  | "same-side"
  | "imaginary-focal"
  | "focal-range"
  | "lens";

export type BackplatePerspectiveSolve =
  | {
    readonly ok: true;
    readonly mode: "two-point" | "one-point";
    /** 캔버스 CSS 픽셀 단위 초점거리. */
    readonly focalPx: number;
    /** 세로 화각(도). three PerspectiveCamera.fov 와 같은 정의. */
    readonly fovDeg: number;
    /** 카메라 피치(도). 양수면 위를 본다. */
    readonly pitchDeg: number;
    /** 카메라 롤(도). 양수면 화면의 수평선이 시계 방향으로 기운다. */
    readonly rollDeg: number;
    /** 화면 좌표(왼쪽 위 원점)의 소실점. 1점 투시는 비어 있다. */
    readonly vanishingPoints: readonly BackplatePoint[];
    /** 화면 좌표의 수평선(표시용으로 두 점). */
    readonly horizon: BackplateSegment;
  }
  | { readonly ok: false; readonly code: BackplatePerspectiveErrorCode; readonly message: string };

const MIN_SEGMENT_PX = 8;
const PARALLEL_SINE = Math.sin((0.4 * Math.PI) / 180);
const MIN_FOV_DEG = 4;
const MAX_FOV_DEG = 150;

const ERROR_TEXT: Readonly<Record<BackplatePerspectiveErrorCode, string>> = {
  surface: "화면 크기를 읽지 못했어요. 뷰포트가 보일 때 다시 시도해 주세요.",
  "short-line": "선이 너무 짧아요. 끝점을 서로 더 멀리 끌어 주세요.",
  parallel: "한 쌍의 두 선이 거의 평행해서 소실점을 찾을 수 없어요. 그림에서 한 방향으로 모이는 두 모서리를 따라 그어 주세요.",
  "same-vanishing-point": "두 쌍이 같은 소실점으로 모여요. 서로 직각인 두 방향(예: 바닥의 가로·세로 모서리)을 골라 주세요.",
  "same-side": "두 소실점이 화면 중심의 같은 쪽에 있어요. 직각인 두 방향의 소실점은 화면 중심을 사이에 두고 양쪽에 있어야 해요.",
  "imaginary-focal": "이 소실점 조합으로는 초점거리가 나오지 않아요(허수). 두 방향이 서로 직각인지, 원고가 잘리지 않았는지 확인해 주세요.",
  "focal-range": "계산한 화각이 너무 넓거나 좁아요. 선을 원고의 모서리에 더 정확히 맞춰 주세요.",
  lens: "렌즈값은 8~400 mm 사이로 입력해 주세요.",
};

function fail(code: BackplatePerspectiveErrorCode): BackplatePerspectiveSolve {
  return { ok: false, code, message: ERROR_TEXT[code] };
}

const DEG = 180 / Math.PI;

/** 화면 좌표 → 주점 원점·y 위 좌표. */
function centered(point: BackplatePoint, size: BackplateSurfaceSize): BackplatePoint {
  return { x: point.x - size.width / 2, y: size.height / 2 - point.y };
}

function toScreen(point: BackplatePoint, size: BackplateSurfaceSize): BackplatePoint {
  return { x: point.x + size.width / 2, y: size.height / 2 - point.y };
}

function validSurface(size: BackplateSurfaceSize): boolean {
  return Number.isFinite(size.width) && Number.isFinite(size.height) && size.width > 0 && size.height > 0;
}

function segmentLength(segment: BackplateSegment): number {
  return Math.hypot(segment.b.x - segment.a.x, segment.b.y - segment.a.y);
}

/** 두 직선(무한 연장)의 교점. 거의 평행하면 null. */
export function intersectBackplateLines(first: BackplateSegment, second: BackplateSegment): BackplatePoint | null {
  const d1x = first.b.x - first.a.x;
  const d1y = first.b.y - first.a.y;
  const d2x = second.b.x - second.a.x;
  const d2y = second.b.y - second.a.y;
  const cross = d1x * d2y - d1y * d2x;
  const lengths = Math.hypot(d1x, d1y) * Math.hypot(d2x, d2y);
  if (!(lengths > 0) || Math.abs(cross) <= lengths * PARALLEL_SINE) return null;
  const t = ((second.a.x - first.a.x) * d2y - (second.a.y - first.a.y) * d2x) / cross;
  return { x: first.a.x + t * d1x, y: first.a.y + t * d1y };
}

/** 주점 좌표의 수평선(점 p, 방향 각 α)에서 롤·피치를 구한다. */
function horizonAngles(direction: BackplatePoint, through: BackplatePoint, focalPx: number) {
  let angle = Math.atan2(direction.y, direction.x);
  // 방향은 부호가 없다: (−90°, 90°] 로 접는다.
  if (angle > Math.PI / 2) angle -= Math.PI;
  if (angle <= -Math.PI / 2) angle += Math.PI;
  const roll = -angle;
  const normal = { x: Math.sin(roll), y: Math.cos(roll) };
  const distance = normal.x * through.x + normal.y * through.y;
  const pitch = Math.atan(-distance / focalPx);
  return { roll, pitch, normal, distance };
}

function horizonSegment(roll: number, distance: number, size: BackplateSurfaceSize): BackplateSegment {
  const normal = { x: Math.sin(roll), y: Math.cos(roll) };
  const along = { x: Math.cos(roll), y: -Math.sin(roll) };
  const foot = { x: normal.x * distance, y: normal.y * distance };
  const half = Math.max(size.width, size.height);
  return {
    a: toScreen({ x: foot.x - along.x * half, y: foot.y - along.y * half }, size),
    b: toScreen({ x: foot.x + along.x * half, y: foot.y + along.y * half }, size),
  };
}

function fovFromFocal(focalPx: number, size: BackplateSurfaceSize): number {
  return 2 * Math.atan(size.height / 2 / focalPx) * DEG;
}

/**
 * 2점 투시: 서로 직교하는 두 수평 방향의 소실선 쌍(각 2개)으로 f·피치·롤을 구한다.
 * 수평선은 두 소실점을 지나는 직선이다.
 */
export function solveTwoPointBackplatePerspective(input: {
  readonly size: BackplateSurfaceSize;
  readonly first: readonly [BackplateSegment, BackplateSegment];
  readonly second: readonly [BackplateSegment, BackplateSegment];
}): BackplatePerspectiveSolve {
  const { size } = input;
  if (!validSurface(size)) return fail("surface");
  const lines = [...input.first, ...input.second];
  if (lines.some((line) => !(segmentLength(line) >= MIN_SEGMENT_PX))) return fail("short-line");
  const v1Screen = intersectBackplateLines(input.first[0], input.first[1]);
  const v2Screen = intersectBackplateLines(input.second[0], input.second[1]);
  if (!v1Screen || !v2Screen) return fail("parallel");
  const v1 = centered(v1Screen, size);
  const v2 = centered(v2Screen, size);
  const between = Math.hypot(v2.x - v1.x, v2.y - v1.y);
  if (between < Math.max(size.width, size.height) * 0.02) return fail("same-vanishing-point");
  const direction = { x: (v2.x - v1.x) / between, y: (v2.y - v1.y) / between };
  // 수평선 위로 사영한 두 소실점의 위치. 같은 부호면 주점을 사이에 두지 않는다.
  const t1 = direction.x * v1.x + direction.y * v1.y;
  const t2 = direction.x * v2.x + direction.y * v2.y;
  if (t1 * t2 >= 0) return fail("same-side");
  const focalSquared = -(v1.x * v2.x + v1.y * v2.y);
  if (!(focalSquared > 0)) return fail("imaginary-focal");
  const focalPx = Math.sqrt(focalSquared);
  const fovDeg = fovFromFocal(focalPx, size);
  if (!(fovDeg >= MIN_FOV_DEG && fovDeg <= MAX_FOV_DEG)) return fail("focal-range");
  const { roll, pitch, distance } = horizonAngles(direction, v1, focalPx);
  return {
    ok: true,
    mode: "two-point",
    focalPx,
    fovDeg,
    pitchDeg: pitch * DEG,
    rollDeg: roll * DEG,
    vanishingPoints: [v1Screen, v2Screen],
    horizon: horizonSegment(roll, distance, size),
  };
}

/** 35mm 환산 렌즈(세로 24 mm 필름)의 세로 화각. */
export function backplateLensToFovDeg(lensMm: number): number {
  return 2 * Math.atan(12 / lensMm) * DEG;
}

export function backplateFovToLensMm(fovDeg: number): number {
  return 12 / Math.tan((fovDeg / DEG) / 2);
}

/** 1점 투시: 사용자가 그은 수평선과 렌즈값으로 피치·롤만 맞춘다. */
export function solveOnePointBackplatePerspective(input: {
  readonly size: BackplateSurfaceSize;
  readonly horizon: BackplateSegment;
  readonly lensMm: number;
}): BackplatePerspectiveSolve {
  const { size } = input;
  if (!validSurface(size)) return fail("surface");
  if (!(Number.isFinite(input.lensMm) && input.lensMm >= 8 && input.lensMm <= 400)) return fail("lens");
  if (!(segmentLength(input.horizon) >= MIN_SEGMENT_PX)) return fail("short-line");
  const fovDeg = backplateLensToFovDeg(input.lensMm);
  const focalPx = size.height / 2 / Math.tan((fovDeg / DEG) / 2);
  const a = centered(input.horizon.a, size);
  const b = centered(input.horizon.b, size);
  const { roll, pitch, distance } = horizonAngles({ x: b.x - a.x, y: b.y - a.y }, a, focalPx);
  return {
    ok: true,
    mode: "one-point",
    focalPx,
    fovDeg,
    pitchDeg: pitch * DEG,
    rollDeg: roll * DEG,
    vanishingPoints: [],
    horizon: horizonSegment(roll, distance, size),
  };
}
