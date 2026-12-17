/**
 * 젖은 종이 환경(종이 기울기·중력 세기·건조 방식)의 공유 계약이다.
 *
 * 획을 그을 때 한 번 고정해 획 요소의 `wetPaperEnvironment`에 싣는다. 웹 CRDT 쓰기·읽기, 서버 공유 투영,
 * 캔버스 굽기와 SVG 내보내기가 모두 이 정규화 규칙 하나로 값을 읽는다. 규칙이 갈리면 두 클라이언트가 같은
 * 획을 서로 다르게 굽는다. 중립(기울기 0, 자동 건조)은 키가 없는 것 하나로만 나타낸다. 이 모듈은 아무것도
 * import 하지 않는다.
 */

export type StudioWetPaperDryingMode = "auto" | "dry" | "rewet";

/** 획을 그을 때 고정한 젖은 종이 환경이다. 축은 페이지 축이다. */
export interface StudioWetPaperEnvironment {
  /** 정수 −60..60. 양수면 물감이 페이지 오른쪽(+x)으로 흐른다. */
  readonly tiltXDeg: number;
  /** 정수 −60..60. 양수면 물감이 페이지 아래쪽(+y)으로 흐른다. */
  readonly tiltYDeg: number;
  /** 0..1, 소수 둘째 자리까지. 기본 0.5. */
  readonly gravityStrength: number;
  readonly dryingMode: StudioWetPaperDryingMode;
}

const TILT_LIMIT_DEG = 60;
const DEFAULT_GRAVITY_STRENGTH = 0.5;

/** null 이 아니고 배열도 아닌 객체인가. */
function isEnvironmentRecord(value: unknown): value is Readonly<Record<string, unknown>> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** 자기 속성만 읽는다(상속한 값은 없는 것으로 본다). */
function ownValue(source: Readonly<Record<string, unknown>>, key: keyof StudioWetPaperEnvironment): unknown {
  return Object.hasOwn(source, key) ? source[key] : undefined;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** 정수 −60..60. 끝의 `|| 0`은 −0을 +0으로 바꾼다. */
function normalizeTiltDeg(value: unknown): number {
  return isFiniteNumber(value) ? Math.round(Math.min(TILT_LIMIT_DEG, Math.max(-TILT_LIMIT_DEG, value))) || 0 : 0;
}

/** 0..1을 소수 둘째 자리로 맞춘다. `toFixed`는 ECMAScript가 정확히 정한 반올림이라 결정적이다. */
function normalizeGravityStrength(value: unknown): number {
  return isFiniteNumber(value) ? Number(Math.min(1, Math.max(0, value)).toFixed(2)) : DEFAULT_GRAVITY_STRENGTH;
}

function normalizeDryingMode(value: unknown): StudioWetPaperDryingMode {
  return value === "dry" || value === "rewet" ? value : "auto";
}

/**
 * 젖은 종이 환경을 정규형으로 바꾼다. 중립이면 `undefined`이고, 아니면 키 순서가 정해진 새 객체를 돌려준다.
 * 기울기가 없거나 중력 세기가 0이면 중력이 없는 것이므로 기울기 0·세기 0.5 하나로 접는다. 같은 값을 다시
 * 넣어도 결과가 같고(멱등), 결과에는 −0이 없다.
 */
export function normalizeStudioWetPaperEnvironment(value: unknown): StudioWetPaperEnvironment | undefined {
  if (!isEnvironmentRecord(value)) return undefined;
  let tiltXDeg = normalizeTiltDeg(ownValue(value, "tiltXDeg"));
  let tiltYDeg = normalizeTiltDeg(ownValue(value, "tiltYDeg"));
  let gravityStrength = normalizeGravityStrength(ownValue(value, "gravityStrength"));
  const dryingMode = normalizeDryingMode(ownValue(value, "dryingMode"));
  if ((tiltXDeg === 0 && tiltYDeg === 0) || gravityStrength === 0) {
    tiltXDeg = 0;
    tiltYDeg = 0;
    gravityStrength = DEFAULT_GRAVITY_STRENGTH;
  }
  if (tiltXDeg === 0 && tiltYDeg === 0 && dryingMode === "auto") return undefined;
  return { tiltXDeg, tiltYDeg, gravityStrength, dryingMode };
}
