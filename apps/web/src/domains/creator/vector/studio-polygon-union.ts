/** 다각형들을 하나로 합친다. 도형끼리의 연산은 `studio-path-boolean.ts`에 있다. */

// ---------------------------------------------------------------------------
// 타입·상수
// ---------------------------------------------------------------------------

/** 닫힌 링 — [x,y] 좌표쌍 목록. 마지막 정점은 첫 정점을 반복하지 않는다(엔진 정규형). */
export type StudioPathRing = [number, number][];
/** 폴리곤 — [외곽 링, ...구멍 링]. polygon-clipping 의 Polygon 과 구조 동일. */
export type StudioPathPolygon = StudioPathRing[];

/** 이 넓이(px²) 미만 링은 수치 잔부스러기로 보고 버린다. */
export const MIN_RING_AREA = 0.01;

// ---------------------------------------------------------------------------
// 수치 유틸
// ---------------------------------------------------------------------------

/** 소수 둘째 자리 반올림 — 지오메트리 출력을 결정적·직렬화 친화적으로 유지. */
export function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export function ringSignedArea(ring: StudioPathRing): number {
  let doubled = 0;
  for (let i = 0; i < ring.length; i++) {
    const [ax, ay] = ring[i]!;
    const [bx, by] = ring[(i + 1) % ring.length]!;
    doubled += ax * by - bx * ay;
  }
  return doubled / 2;
}

/** 연속 중복 정점 제거 + 첫 정점과 같은 꼬리 정점 제거(엔진 정규형). */
export function dedupeRing(ring: StudioPathRing): StudioPathRing {
  const out: StudioPathRing = [];
  for (const point of ring) {
    const prev = out[out.length - 1];
    if (prev && prev[0] === point[0] && prev[1] === point[1]) continue;
    out.push(point);
  }
  while (out.length > 1) {
    const first = out[0]!;
    const last = out[out.length - 1]!;
    if (first[0] === last[0] && first[1] === last[1]) out.pop();
    else break;
  }
  return out;
}

export function roundRing(ring: StudioPathRing): StudioPathRing {
  return ring.map(([x, y]) => [round2(x), round2(y)] as [number, number]);
}

// ---------------------------------------------------------------------------
// 2) 불리언 연산 — polygon-clipping lazy 로드
// ---------------------------------------------------------------------------

type PolygonClippingGeom = StudioPathPolygon | StudioPathPolygon[];
interface PolygonClippingLib {
  union(geom: PolygonClippingGeom, ...geoms: PolygonClippingGeom[]): StudioPathPolygon[];
  intersection(geom: PolygonClippingGeom, ...geoms: PolygonClippingGeom[]): StudioPathPolygon[];
  xor(geom: PolygonClippingGeom, ...geoms: PolygonClippingGeom[]): StudioPathPolygon[];
  difference(subject: PolygonClippingGeom, ...clips: PolygonClippingGeom[]): StudioPathPolygon[];
}

let polygonClippingPromise: Promise<PolygonClippingLib> | null = null;

/**
 * polygon-clipping 은 ESM 빌드가 default 단일 객체만 내보낸다(타입 선언은 named export —
 * 알려진 패키징 불일치). default 우선 + 네임스페이스 폴백으로 Vite/Vitest 양쪽을 흡수한다.
 */
export async function loadPolygonClipping(): Promise<PolygonClippingLib> {
  polygonClippingPromise ??= import("polygon-clipping").then((mod) => {
    const candidate = (mod as { default?: unknown }).default ?? mod;
    return candidate as PolygonClippingLib;
  });
  return polygonClippingPromise;
}

/** MultiPolygon 결과를 엔진 정규형으로: 반올림·중복 제거·잔부스러기 링 필터. */
export function normalizeMultiPolygon(raw: StudioPathPolygon[]): StudioPathPolygon[] {
  const polygons: StudioPathPolygon[] = [];
  for (const rawPolygon of raw) {
    const rings: StudioPathRing[] = [];
    for (const rawRing of rawPolygon) {
      const ring = dedupeRing(roundRing(rawRing));
      if (ring.length < 3 || Math.abs(ringSignedArea(ring)) < MIN_RING_AREA) continue;
      rings.push(ring);
    }
    // 외곽 링이 잔부스러기로 사라졌으면 폴리곤 전체를 버린다(구멍만 남을 수 없음).
    if (rings.length === 0 || rawPolygon.length === 0) continue;
    const outer = dedupeRing(roundRing(rawPolygon[0]!));
    if (outer.length < 3 || Math.abs(ringSignedArea(outer)) < MIN_RING_AREA) continue;
    polygons.push(rings);
  }
  return polygons;
}

/**
 * 폴리곤 여러 개를 한 번에 union 한 MultiPolygon(정규형) — 말풍선 병합(studio-bubble-merge)용.
 * polygon-clipping 은 variadic geom 을 지원하므로 한 호출로 전체 합집합을 구한다
 * (연쇄 pairwise 는 "떨어진 두 조각을 세 번째가 잇는" 케이스 처리가 번거롭다).
 */
export async function unionStudioPolygons(
  polygons: readonly StudioPathPolygon[]
): Promise<StudioPathPolygon[]> {
  if (polygons.length === 0) return [];
  const lib = await loadPolygonClipping();
  const [first, ...rest] = polygons;
  return normalizeMultiPolygon(lib.union(first!, ...rest));
}
