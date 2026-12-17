/**
 * 젖은 종이 정착 베이크 — 프로그램 id와 요청 키 정규화(Studio 진입 그래프에 실리는 가벼운 부분).
 *
 * 레인 카탈로그와 Canvas 호스트는 어떤 프로그램을 어떤 시드와 젖은 종이 환경으로 구울지(캐시 키)만 알면
 * 된다. 물·안료·종이 계수 표(`studio-wet-paper-programs.ts`)와 솔버는 호스트가 동적 import 하는
 * `studio-wet-paper-runtime.ts` 뒤에 있고, SVG 내보내기(이미 지연 청크)만 정적으로 가져온다. 프로그램 표의 키
 * 타입이 이 id 목록이라 id 를 더하면 표에도 프로그램을 더해야 컴파일된다. 획별 환경 계약은 아무것도 import 하지
 * 않는 작은 공유 모듈이라 이 파일을 무겁게 하지 않는다.
 */

import { normalizeStudioWetPaperEnvironment, type StudioWetPaperEnvironment } from "@toonstudio/contracts/studio-wet-paper-environment";

export type StudioWetPaperBakeProgramId =
  | "moxi-sumi-dispersion"
  | "curtis-watercolor-backrun"
  | "curtis-granulating-wash"
  | "chu-tai-dry-brush";

export type StudioWetPaperBakePhase = "live" | "settled";

export const STUDIO_WET_PAPER_BAKE_PROGRAM_IDS: readonly StudioWetPaperBakeProgramId[] = Object.freeze([
  "moxi-sumi-dispersion",
  "curtis-watercolor-backrun",
  "curtis-granulating-wash",
  "chu-tai-dry-brush",
]);

const PROGRAM_ID_SET: ReadonlySet<string> = new Set(STUDIO_WET_PAPER_BAKE_PROGRAM_IDS);

export function isStudioWetPaperBakeProgramId(value: unknown): value is StudioWetPaperBakeProgramId {
  return typeof value === "string" && PROGRAM_ID_SET.has(value);
}

export interface StudioWetPaperBakeSettingsInput {
  readonly seed?: number;
  readonly phase?: string;
  readonly programId?: string | null;
  /** 획에 기록된 젖은 종이 환경. 어떤 값이 와도 정규화해서 쓴다. */
  readonly wetPaperEnvironment?: unknown;
}

/** 한 베이크를 가리키는 키(프로그램 표를 붙이기 전의 설정). */
export interface StudioWetPaperBakeRequestKey {
  /** 획 고정 시드(`watercolorBrushSeedFromKey(element.id)`). 벽시계 값이 아니다. */
  readonly seed: number;
  /** 정착 게이트: `"settled"`가 아니면 베이크하지 않는다(fail-closed). */
  readonly phase: StudioWetPaperBakePhase;
  readonly programId: StudioWetPaperBakeProgramId;
  /** 획에 기록된 젖은 종이 환경. 없으면 중립(기울기 0, 자동 건조)이고, 있으면 늘 정규화된 값이다. */
  readonly wetPaperEnvironment?: StudioWetPaperEnvironment;
}

/**
 * 요청 키 정규화. 알 수 없는 phase는 live(베이크 안 함)로, 알 수 없는 프로그램은 null로 fail-closed 한다.
 * 시드가 유한한 수가 아니면 1을 쓴다. 젖은 종이 환경이 중립이면 키에 `wetPaperEnvironment` 속성 자체를
 * 두지 않는다.
 */
export function normalizeStudioWetPaperBakeRequestKey(
  input: StudioWetPaperBakeSettingsInput | null | undefined,
): StudioWetPaperBakeRequestKey | null {
  const source = input ?? {};
  if (!isStudioWetPaperBakeProgramId(source.programId)) return null;
  const seed = typeof source.seed === "number" && Number.isFinite(source.seed) ? source.seed : 1;
  const wetPaperEnvironment = normalizeStudioWetPaperEnvironment(source.wetPaperEnvironment);
  return {
    seed: Math.floor(seed) | 0,
    phase: source.phase === "settled" ? "settled" : "live",
    programId: source.programId,
    ...(wetPaperEnvironment ? { wetPaperEnvironment } : {}),
  };
}

/**
 * 캐시 키 뒤에 붙는 환경 꼬리. 중립이면 빈 문자열이라 환경이 없는 획의 캐시 키는 이전과 글자까지 같다.
 * 손으로 만든 키가 명시적인 중립 객체를 넘겨도 같은 항목을 가리키도록 한 번 더 정규화한다.
 * 예: `|env:30,-15,0.5,dry`.
 */
export function studioWetPaperBakeEnvironmentCacheSuffix(
  key: Pick<StudioWetPaperBakeRequestKey, "wetPaperEnvironment">,
): string {
  const environment = normalizeStudioWetPaperEnvironment(key.wetPaperEnvironment);
  if (!environment) return "";
  return `|env:${environment.tiltXDeg},${environment.tiltYDeg},${environment.gravityStrength},${environment.dryingMode}`;
}
