/**
 * 캐릭터 3D 조형(Sculpt) 5모드(`grab`/`inflate`/`flatten`/`pinch`/`smooth`) + 대칭축(`X`/`Y`/`Z`)
 * 정점 제자리 변형 WASM64 가속 브리지 및 결정적 TypeScript 폴백.
 *
 * - `getReadyScene3dWasmKernel()`이 활성 상태면 Rust `sculpt_deform_symmetric_f32` 커널로 변형한다.
 * - 미예열 시 `void preloadScene3dWasmKernel()`만 비동기 요청하고 Rust 커널과 수학적으로 동등한
 *   결정적 TS 구현을 실행한다.
 */

import {
  SCENE3D_SCULPT_MODE,
  SCENE3D_SYMMETRY_AXIS,
  getReadyScene3dWasmKernel,
  preloadScene3dWasmKernel,
  type Scene3dSculptModeCode,
  type Scene3dVec3,
} from "../../wasm64/scene3d-accelerator/scene3d-wasm64-loader";

export const CHARACTER_SCULPT_BRUSH_MODES = [
  "grab",
  "inflate",
  "flatten",
  "pinch",
  "smooth",
] as const;

export type CharacterSculptBrushMode = (typeof CHARACTER_SCULPT_BRUSH_MODES)[number];
export type CharacterSculptDeformBackend = "wasm64" | "wasm32" | "ts-fallback";

export interface CharacterSculptSymmetryAxes {
  readonly x?: boolean;
  readonly y?: boolean;
  readonly z?: boolean;
}

export interface CharacterSculptDeformStroke {
  readonly mode: CharacterSculptBrushMode;
  readonly center: Scene3dVec3;
  readonly delta?: Scene3dVec3;
  readonly brushNormal?: Scene3dVec3;
  readonly radius: number;
  readonly strength: number;
  readonly symmetry?: CharacterSculptSymmetryAxes | number;
}

export interface CharacterSculptDeformBufferInput extends CharacterSculptDeformStroke {
  /** 제자리 변형할 정점 위치 배열(`vertexCount * 3`). */
  readonly positions: Float32Array;
  /** 선택적 정점 법선 배열(`vertexCount * 3`, `inflate` 모드에서 사용). */
  readonly normals?: Float32Array;
  /** 선택적 CSR 인접 오프셋(`vertexCount + 1`, `smooth` 모드에서 사용). */
  readonly csrOffsets?: Uint32Array;
  /** 선택적 CSR 인접 정점 인덱스(`smooth` 모드에서 사용). */
  readonly csrNeighbors?: Uint32Array;
}

export interface CharacterSculptDeformResult {
  readonly modifiedHits: number;
  readonly backend: CharacterSculptDeformBackend;
  readonly symmetryMask: number;
  readonly mode: CharacterSculptBrushMode;
}

export interface CharacterSculptCsrAdjacency {
  readonly csrOffsets: Uint32Array;
  readonly csrNeighbors: Uint32Array;
}

interface MirrorPass {
  readonly cx: number;
  readonly cy: number;
  readonly cz: number;
  readonly dx: number;
  readonly dy: number;
  readonly dz: number;
  readonly nx: number;
  readonly ny: number;
  readonly nz: number;
}

const MODE_TO_CODE: Readonly<Record<CharacterSculptBrushMode, Scene3dSculptModeCode>> = Object.freeze({
  grab: SCENE3D_SCULPT_MODE.Grab,
  inflate: SCENE3D_SCULPT_MODE.Inflate,
  flatten: SCENE3D_SCULPT_MODE.Flatten,
  pinch: SCENE3D_SCULPT_MODE.Pinch,
  smooth: SCENE3D_SCULPT_MODE.Smooth,
});

export function resolveCharacterSculptModeCode(mode: CharacterSculptBrushMode): Scene3dSculptModeCode {
  return MODE_TO_CODE[mode];
}

export function resolveCharacterSculptSymmetryMask(
  symmetry?: CharacterSculptSymmetryAxes | number,
): number {
  if (symmetry === undefined) return SCENE3D_SYMMETRY_AXIS.None;
  if (typeof symmetry === "number") {
    if (!Number.isInteger(symmetry) || symmetry < 0 || symmetry > 7) {
      throw new RangeError(`대칭축 비트마스크(${symmetry})는 0~7 범위의 정수여야 합니다.`);
    }
    return symmetry;
  }
  return (
    (symmetry.x ? SCENE3D_SYMMETRY_AXIS.X : 0)
    | (symmetry.y ? SCENE3D_SYMMETRY_AXIS.Y : 0)
    | (symmetry.z ? SCENE3D_SYMMETRY_AXIS.Z : 0)
  );
}

/** 삼각형 인덱스 배열에서 `smooth` 모드용 정렬·중복 제거된 CSR 정점 인접 테이블을 생성한다. */
export function buildCharacterSculptCsrAdjacency(
  vertexCount: number,
  indices: Uint32Array,
): CharacterSculptCsrAdjacency {
  if (!Number.isInteger(vertexCount) || vertexCount < 0) {
    throw new RangeError(`정점 수(${vertexCount})가 유효하지 않습니다.`);
  }
  if (indices.length % 3 !== 0) {
    throw new RangeError(`삼각형 인덱스 길이(${indices.length})는 3의 배수여야 합니다.`);
  }
  const sets: Array<Set<number>> = Array.from({ length: vertexCount }, () => new Set<number>());
  const link = (a: number, b: number) => {
    if (a === b || a >= vertexCount || b >= vertexCount) return;
    sets[a]!.add(b);
    sets[b]!.add(a);
  };
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]!;
    const b = indices[i + 1]!;
    const c = indices[i + 2]!;
    if (a >= vertexCount || b >= vertexCount || c >= vertexCount) {
      throw new RangeError(`인접 테이블 생성 중 정점 인덱스 범위를 초과했습니다(${a}, ${b}, ${c}).`);
    }
    link(a, b);
    link(b, c);
    link(c, a);
  }
  const csrOffsets = new Uint32Array(vertexCount + 1);
  let total = 0;
  for (let v = 0; v < vertexCount; v += 1) {
    csrOffsets[v] = total;
    total += sets[v]!.size;
  }
  csrOffsets[vertexCount] = total;
  const csrNeighbors = new Uint32Array(total);
  let cursor = 0;
  for (let v = 0; v < vertexCount; v += 1) {
    const sorted = Array.from(sets[v]!).sort((left, right) => left - right);
    for (let j = 0; j < sorted.length; j += 1) {
      csrNeighbors[cursor++] = sorted[j]!;
    }
  }
  return { csrOffsets, csrNeighbors };
}

function validateSculptBufferInput(
  input: CharacterSculptDeformBufferInput,
): { readonly vertexCount: number; readonly symmetryMask: number } {
  if (input.positions.length % 3 !== 0) {
    throw new RangeError(`정점 위치 배열 길이(${input.positions.length})는 3의 배수여야 합니다.`);
  }
  if (!Number.isFinite(input.radius) || input.radius <= 0) {
    throw new RangeError(`브러시 반경(${input.radius})은 0보다 큰 유한수여야 합니다.`);
  }
  if (!Number.isFinite(input.strength)) {
    throw new RangeError(`브러시 강도(${input.strength})는 유한수여야 합니다.`);
  }
  const symmetryMask = resolveCharacterSculptSymmetryMask(input.symmetry);
  const vertexCount = input.positions.length / 3;
  if (input.normals && input.normals.length !== input.positions.length) {
    throw new RangeError("정점 법선 배열 길이가 위치 배열과 일치하지 않습니다.");
  }
  if (input.csrOffsets && input.csrNeighbors) {
    if (input.csrOffsets.length > 0 && input.csrOffsets.length !== vertexCount + 1) {
      throw new RangeError("CSR 오프셋 길이는 vertexCount + 1 이어야 합니다.");
    }
    const lastOffset = input.csrOffsets.length > 0 ? input.csrOffsets[input.csrOffsets.length - 1]! : 0;
    if (lastOffset > input.csrNeighbors.length) {
      throw new RangeError("CSR 오프셋 끝값이 인접 인덱스 배열 길이를 초과했습니다.");
    }
  }
  return { vertexCount, symmetryMask };
}

function normalize3Or(
  x: number,
  y: number,
  z: number,
  fx: number,
  fy: number,
  fz: number,
): readonly [number, number, number] {
  const lenSq = x * x + y * y + z * z;
  if (lenSq > 1e-12 && Number.isFinite(lenSq)) {
    const inv = 1 / Math.sqrt(lenSq);
    return [x * inv, y * inv, z * inv];
  }
  return [fx, fy, fz];
}

function buildSymmetryPasses(
  center: Scene3dVec3,
  delta: Scene3dVec3,
  brushNormal: Scene3dVec3,
  symmetryMask: number,
): readonly MirrorPass[] {
  const sxList = (symmetryMask & SCENE3D_SYMMETRY_AXIS.X) !== 0 ? [1, -1] : [1];
  const syList = (symmetryMask & SCENE3D_SYMMETRY_AXIS.Y) !== 0 ? [1, -1] : [1];
  const szList = (symmetryMask & SCENE3D_SYMMETRY_AXIS.Z) !== 0 ? [1, -1] : [1];
  const [bnx, bny, bnz] = normalize3Or(brushNormal[0], brushNormal[1], brushNormal[2], 0, 1, 0);
  const passes: MirrorPass[] = [];

  for (const sx of sxList) {
    for (const sy of syList) {
      for (const sz of szList) {
        const candidate: MirrorPass = {
          cx: center[0] * sx,
          cy: center[1] * sy,
          cz: center[2] * sz,
          dx: delta[0] * sx,
          dy: delta[1] * sy,
          dz: delta[2] * sz,
          nx: bnx * sx,
          ny: bny * sy,
          nz: bnz * sz,
        };
        const duplicate = passes.some((existing) => (
          Math.abs(existing.cx - candidate.cx) <= 1e-6
          && Math.abs(existing.cy - candidate.cy) <= 1e-6
          && Math.abs(existing.cz - candidate.cz) <= 1e-6
          && Math.abs(existing.dx - candidate.dx) <= 1e-6
          && Math.abs(existing.dy - candidate.dy) <= 1e-6
          && Math.abs(existing.dz - candidate.dz) <= 1e-6
          && Math.abs(existing.nx - candidate.nx) <= 1e-6
          && Math.abs(existing.ny - candidate.ny) <= 1e-6
          && Math.abs(existing.nz - candidate.nz) <= 1e-6
        ));
        if (!duplicate && passes.length < 8) {
          passes.push(candidate);
        }
      }
    }
  }
  return passes;
}

function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/**
 * 결정적 TypeScript 5모드 대칭 조형 정점 변형(Rust `sculpt_deform_symmetric_f32` 동등 구현).
 * `input.positions`를 제자리(in-place) 갱신한다.
 */
export function deformCharacterSculptMeshTs(
  input: CharacterSculptDeformBufferInput,
): CharacterSculptDeformResult {
  const { vertexCount, symmetryMask } = validateSculptBufferInput(input);
  if (vertexCount === 0) {
    return { modifiedHits: 0, backend: "ts-fallback", symmetryMask, mode: input.mode };
  }

  const { positions, normals, csrOffsets, csrNeighbors, mode } = input;
  const radius = Math.fround(input.radius);
  const radiusSq = radius * radius;
  const invRadius = 1 / radius;
  const strength = Math.fround(input.strength);
  const delta: Scene3dVec3 = input.delta ?? [0, 0, 0];
  const brushNormal: Scene3dVec3 = input.brushNormal ?? [0, 1, 0];
  const passes = buildSymmetryPasses(input.center, delta, brushNormal, symmetryMask);
  const hasCsr = Boolean(csrOffsets && csrNeighbors && csrOffsets.length === vertexCount + 1);
  let modifiedHits = 0;

  for (const pass of passes) {
    for (let v = 0; v < vertexCount; v += 1) {
      const base = v * 3;
      const px = positions[base]!;
      const py = positions[base + 1]!;
      const pz = positions[base + 2]!;
      const dx = px - pass.cx;
      const dy = py - pass.cy;
      const dz = pz - pass.cz;
      const distSq = dx * dx + dy * dy + dz * dz;
      if (distSq >= radiusSq) continue;

      const t = 1 - Math.sqrt(distSq) * invRadius;
      const falloff = t * t * (3 - 2 * t);
      const weight = falloff * strength;
      if (Math.abs(weight) <= 1e-8) continue;

      switch (mode) {
        case "grab":
          positions[base] = px + pass.dx * weight;
          positions[base + 1] = py + pass.dy * weight;
          positions[base + 2] = pz + pass.dz * weight;
          break;
        case "inflate": {
          const [dirX, dirY, dirZ] = normals
            ? normalize3Or(normals[base]!, normals[base + 1]!, normals[base + 2]!, pass.nx, pass.ny, pass.nz)
            : normalize3Or(dx, dy, dz, pass.nx, pass.ny, pass.nz);
          positions[base] = px + dirX * weight;
          positions[base + 1] = py + dirY * weight;
          positions[base + 2] = pz + dirZ * weight;
          break;
        }
        case "flatten": {
          const factor = clamp(weight, 0, 1);
          const signedDist = dx * pass.nx + dy * pass.ny + dz * pass.nz;
          positions[base] = px - pass.nx * signedDist * factor;
          positions[base + 1] = py - pass.ny * signedDist * factor;
          positions[base + 2] = pz - pass.nz * signedDist * factor;
          break;
        }
        case "pinch": {
          const factor = clamp(weight, -1, 1);
          positions[base] = px - dx * factor;
          positions[base + 1] = py - dy * factor;
          positions[base + 2] = pz - dz * factor;
          break;
        }
        case "smooth": {
          const factor = clamp(weight, 0, 1);
          if (hasCsr && csrOffsets && csrNeighbors) {
            const start = csrOffsets[v]!;
            const end = Math.min(csrOffsets[v + 1]!, csrNeighbors.length);
            if (start < end) {
              let sx = 0;
              let sy = 0;
              let sz = 0;
              let valid = 0;
              for (let edge = start; edge < end; edge += 1) {
                const ni = csrNeighbors[edge]!;
                if (ni < vertexCount) {
                  const nb = ni * 3;
                  sx += positions[nb]!;
                  sy += positions[nb + 1]!;
                  sz += positions[nb + 2]!;
                  valid += 1;
                }
              }
              if (valid > 0) {
                const inv = 1 / valid;
                positions[base] = px + (sx * inv - px) * factor;
                positions[base + 1] = py + (sy * inv - py) * factor;
                positions[base + 2] = pz + (sz * inv - pz) * factor;
              }
            }
          } else {
            const signedDist = dx * pass.nx + dy * pass.ny + dz * pass.nz;
            const halfFactor = factor * 0.5;
            positions[base] = px - pass.nx * signedDist * halfFactor;
            positions[base + 1] = py - pass.ny * signedDist * halfFactor;
            positions[base + 2] = pz - pass.nz * signedDist * halfFactor;
          }
          break;
        }
      }
      modifiedHits += 1;
    }
  }

  return { modifiedHits, backend: "ts-fallback", symmetryMask, mode };
}

/**
 * 5종 스컬프트 모드 + 대칭축 변형을 실행한다.
 * WASM64/WASM32 커널이 준비되어 있으면 즉시 가속하고, 미예열 시 비동기 예열 후 TS 폴백을 수행한다.
 */
export function deformCharacterSculptMeshFast(
  input: CharacterSculptDeformBufferInput,
): CharacterSculptDeformResult {
  const { vertexCount, symmetryMask } = validateSculptBufferInput(input);
  const kernel = getReadyScene3dWasmKernel();
  if (vertexCount === 0) {
    return {
      modifiedHits: 0,
      backend: kernel ? kernel.backend : "ts-fallback",
      symmetryMask,
      mode: input.mode,
    };
  }
  if (kernel) {
    try {
      const modifiedHits = kernel.sculptDeformSymmetric({
        positions: input.positions,
        normals: input.normals,
        csrOffsets: input.csrOffsets,
        csrNeighbors: input.csrNeighbors,
        mode: resolveCharacterSculptModeCode(input.mode),
        symmetryMask,
        center: input.center,
        delta: input.delta,
        brushNormal: input.brushNormal,
        radius: input.radius,
        strength: input.strength,
      });
      return { modifiedHits, backend: kernel.backend, symmetryMask, mode: input.mode };
    } catch {
      // WASM 인스턴스가 해제되었거나 선형 메모리 할당에 실패한 경우 결정적 TS로 폴백한다.
    }
  } else {
    void preloadScene3dWasmKernel();
  }
  return deformCharacterSculptMeshTs(input);
}
