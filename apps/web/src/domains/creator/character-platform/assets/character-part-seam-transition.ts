/**
 * 모듈형 캐릭터 파츠 이음매 정점 해싱(FNV-1a), 크리즈 법선 재계산, 파츠 교체 보간 유틸리티.
 *
 * 클린룸: 외부 상용 바이너리·역공학 원장은 보지 않고 공개 32비트 FNV-1a 해시 규격과
 * 면 법선 사잇각(crease angle) 클러스터링 기하만으로 작성했다.
 */

export interface QuantizedVertexSeamKey {
  readonly quantized: readonly [number, number, number];
  readonly key: string;
  readonly hash: number;
}

const FNV1A_32_OFFSET = 0x811c9dc5;
const FNV1A_32_PRIME = 0x01000193;

function hashStringFnv1a32(input: string): number {
  let hash = FNV1A_32_OFFSET;
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i);
    hash = Math.imul(hash, FNV1A_32_PRIME) >>> 0;
  }
  return hash >>> 0;
}

/** 1e-5 m 격자로 정점 좌표를 양자화하고 결정적 FNV-1a 32비트 이음매 해시를 반환한다. */
export function computeVertexSeamHashFnva(
  vertex: readonly [number, number, number],
  quantum = 1e-5,
): QuantizedVertexSeamKey {
  const safeQuantum = quantum > 0 && Number.isFinite(quantum) ? quantum : 1e-5;
  const qx = Math.round(vertex[0] / safeQuantum);
  const qy = Math.round(vertex[1] / safeQuantum);
  const qz = Math.round(vertex[2] / safeQuantum);
  const key = `${qx}:${qy}:${qz}`;
  return Object.freeze({
    quantized: Object.freeze([qx, qy, qz]) as readonly [number, number, number],
    key,
    hash: hashStringFnv1a32(key),
  });
}

function normalizeVec3(x: number, y: number, z: number): readonly [number, number, number] {
  const len = Math.hypot(x, y, z);
  if (len <= 1e-9) return [0, 1, 0];
  return [x / len, y / len, z / len];
}

/**
 * 공유 정점을 FNV-1a 위치 키로 묶은 뒤 임계 사잇각(creaseAngleDeg) 이내의 인접 삼각형 법선만
 * 가중 평균하여 매끄러운 곡면과 날카로운 능선을 동시에 보존한다.
 */
export function recalculateCreaseNormalsFnva(
  vertices: readonly (readonly [number, number, number])[],
  triangles: readonly (readonly [number, number, number])[],
  creaseAngleDeg = 60,
): readonly (readonly [number, number, number])[] {
  const cosThreshold = Math.cos((Math.max(0, Math.min(180, creaseAngleDeg)) * Math.PI) / 180);
  const faceNormals: (readonly [number, number, number])[] = [];
  const vertexBucket = new Map<number, { triIndex: number; cornerVertexIndex: number }[]>();

  for (let t = 0; t < triangles.length; t += 1) {
    const tri = triangles[t]!;
    const a = vertices[tri[0]] ?? [0, 0, 0];
    const b = vertices[tri[1]] ?? [0, 0, 0];
    const c = vertices[tri[2]] ?? [0, 0, 0];
    const abx = b[0] - a[0];
    const aby = b[1] - a[1];
    const abz = b[2] - a[2];
    const acx = c[0] - a[0];
    const acy = c[1] - a[1];
    const acz = c[2] - a[2];
    const nx = aby * acz - abz * acy;
    const ny = abz * acx - abx * acz;
    const nz = abx * acy - aby * acx;
    faceNormals.push(normalizeVec3(nx, ny, nz));

    for (const vIdx of tri) {
      const pos = vertices[vIdx];
      if (!pos) continue;
      const { hash } = computeVertexSeamHashFnva(pos);
      const list = vertexBucket.get(hash) ?? [];
      list.push({ triIndex: t, cornerVertexIndex: vIdx });
      vertexBucket.set(hash, list);
    }
  }

  const out: (readonly [number, number, number])[] = vertices.map(() => [0, 1, 0]);
  for (let t = 0; t < triangles.length; t += 1) {
    const tri = triangles[t]!;
    const ownNormal = faceNormals[t]!;
    for (const vIdx of tri) {
      const pos = vertices[vIdx];
      if (!pos) continue;
      const { hash } = computeVertexSeamHashFnva(pos);
      const candidates = vertexBucket.get(hash) ?? [];
      let sx = 0;
      let sy = 0;
      let sz = 0;
      for (const item of candidates) {
        const otherNormal = faceNormals[item.triIndex]!;
        const dot =
          ownNormal[0] * otherNormal[0]
          + ownNormal[1] * otherNormal[1]
          + ownNormal[2] * otherNormal[2];
        if (item.triIndex === t || dot >= cosThreshold) {
          sx += otherNormal[0];
          sy += otherNormal[1];
          sz += otherNormal[2];
        }
      }
      out[vIdx] = normalizeVec3(sx, sy, sz);
    }
  }
  return out;
}

/** 파츠 교체 시 위치와 모프 강도를 시간 비율(기본 0.2초)로 선형 보간한다. */
export function interpolatePartMorphTransition(input: {
  readonly elapsedSec: number;
  readonly durationSec?: number;
  readonly startPosition: readonly [number, number, number];
  readonly endPosition: readonly [number, number, number];
  readonly startPower?: number;
  readonly endPower?: number;
}): {
  readonly progress01: number;
  readonly completed: boolean;
  readonly position: readonly [number, number, number];
  readonly power: number;
} {
  const duration = input.durationSec && input.durationSec > 0 ? input.durationSec : 0.2;
  const progress01 = Math.min(1, Math.max(0, input.elapsedSec / duration));
  const startPower = input.startPower ?? 0;
  const endPower = input.endPower ?? 1;
  const lerp = (a: number, b: number) => Number((a + (b - a) * progress01).toFixed(6));
  return Object.freeze({
    progress01: Number(progress01.toFixed(4)),
    completed: progress01 >= 1,
    position: Object.freeze([
      lerp(input.startPosition[0], input.endPosition[0]),
      lerp(input.startPosition[1], input.endPosition[1]),
      lerp(input.startPosition[2], input.endPosition[2]),
    ]) as readonly [number, number, number],
    power: Number(lerp(startPower, endPower).toFixed(4)),
  });
}

export type PartPresetClickMode = "full" | "shape-only" | "color-only";

/** 파츠 프리셋 카드 클릭 시 보조키(Ctrl: 형태만, Shift: 색상만)에 따른 적용 모드를 반환한다. */
export function resolvePresetClickModifierMode(modifiers: {
  readonly ctrlKey?: boolean;
  readonly metaKey?: boolean;
  readonly shiftKey?: boolean;
}): {
  readonly mode: PartPresetClickMode;
  readonly koLabel: string;
} {
  if (modifiers.shiftKey) {
    return Object.freeze({ mode: "color-only", koLabel: "Shift+클릭: 색상만 적용" });
  }
  if (modifiers.ctrlKey || modifiers.metaKey) {
    return Object.freeze({ mode: "shape-only", koLabel: "Ctrl+클릭: 현재 색상 유지" });
  }
  return Object.freeze({ mode: "full", koLabel: "클릭: 형태·색상 전체 적용" });
}
