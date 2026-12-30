import { studioVrmSkinOnly } from "./studio-vrm-humanoid-body-frame";
import { meshClamp, meshLerp, type MeshUvRect, type MeshVec2, type SurfaceBuilder } from "./studio-vrm-humanoid-mesh-geometry";

import type { AvatarForgeState } from "./studio-vrm-avatar-forge";
import type { StudioVrmRig, StudioVrmRigHeadFit } from "./studio-vrm-humanoid-rig";

export const STUDIO_VRM_GENERATED_MESH_VERSION = 2 as const;
export type StudioVrmGeneratedMeshVersion = 1 | typeof STUDIO_VRM_GENERATED_MESH_VERSION;

/**
 * 두개골 표면의 **모양 파라미터**. 두상 격자({@link buildHead})와 이목구비 투영
 * (눈·입 패치)이 반드시 같은 값을 공유해야 한다.
 */
export type StudioVrmHeadSurface = {
  readonly fit: StudioVrmRigHeadFit;
  readonly version: StudioVrmGeneratedMeshVersion;
  readonly webtoon?: boolean;
  /** 아래 절반 세로 신장(턱 길이). */
  readonly chin: number;
  /** 광대 볼륨 0~1. */
  readonly cheek: number;
};

export function headSurface(
  rig: StudioVrmRig,
  state: AvatarForgeState,
  version: StudioVrmGeneratedMeshVersion = STUDIO_VRM_GENERATED_MESH_VERSION,
  webtoon = false,
): StudioVrmHeadSurface {
  return {
    fit: rig.head,
    version,
    webtoon,
    chin: meshClamp(state.face.chinLength, 0.8, 1.25),
    cheek: meshClamp(state.face.cheekVolume, 0, 1),
  };
}

/**
 * 위도(구면 `cosθ`)에 대한 두개골 변형 계수.
 *
 *  - `narrow` — 아래 절반 좌우·앞뒤 공통 수축(턱).
 *  - `cheekGain` — 눈높이 살짝 아래에서 **좌우로만** 붙는 광대 볼륨.
 *  - `stretch` — 아래 절반 세로 신장.
 */
function headLatitudeShape(
  surface: StudioVrmHeadSurface,
  cosTheta: number,
): { narrow: number; cheekGain: number; stretch: number } {
  const lower = meshClamp(-cosTheta, 0, 1);
  const cheekFalloff = Math.exp(-(((cosTheta + 0.18) / 0.34) ** 2));
  if (surface.webtoon) {
    // Keep cheek volume through the mid-face, then turn into the jaw below the nose.
    return {
      narrow: 1 - (0.385 - 0.12 * surface.cheek) * lower ** 2.35,
      cheekGain: 1 + (0.015 + surface.cheek * 0.059) * cheekFalloff,
      stretch: cosTheta < 0 ? surface.chin : 1,
    };
  }
  return {
    narrow: 1 - 0.42 * lower ** 1.45,
    cheekGain: 1 + surface.cheek * 0.13 * cheekFalloff,
    stretch: cosTheta < 0 ? surface.chin : 1,
  };
}

/** 정면은 살짝 눌러 애니메 특유의 평평한 얼굴 면을 만든다. `zUnit` 은 단위 구면의 +Z 성분. */
function headFrontFlatten(zUnit: number): number {
  return zUnit > 0 ? 1 - 0.13 * zUnit : 1;
}

/** 얼굴의 국소 볼륨. 너비·높이는 머리 반경에 대한 비율이다. */
function ovalFalloff(x: number, y: number): number {
  return Math.exp(-(x * x + y * y));
}

/** 두상 격자와 눈·입 패치가 공유하는 깊이. v1 레시피는 원래 곡면을 복원한다. */
function skullDepth(surface: StudioVrmHeadSurface, x: number, latitude: number, z: number, narrow: number): number {
  const radius = surface.fit.radiusZ;
  const base = radius * z * narrow * headFrontFlatten(z);
  if (surface.version === 1) return base;
  // 아래턱 끝을 목 앞에 놓는다. 양쪽 반구에 같은 이동을 주면 턱 밑과 목덜미가 한 면으로 이어진다.
  const chin = Math.max(0, (-latitude - 0.34) / 0.66);
  const mandible = 0.42 * chin ** 1.6;
  if (z <= 0) return base + radius * mandible;

  const y = latitude < 0 ? latitude * surface.chin : latitude;
  const bridge = 0.13 * ovalFalloff(x / 0.18, (y + 0.15) / 0.245);
  const tip = 0.255 * ovalFalloff(x / 0.19, (y + 0.365) / 0.104);
  const wings = 0.05 * ovalFalloff((Math.abs(x) - 0.16) / 0.09, (y + 0.397) / 0.075);
  const lips = 0.125 * ovalFalloff(x / 0.30, (y + 0.578) / 0.12);
  const chinPad = 0.12 * ovalFalloff(x / 0.48, (latitude + 0.78) / 0.16);
  // 정면의 패인 면을 볼 옆·아래턱에서 매끄럽게 닫아 UV 이음에 단차가 생기지 않는다.
  return base + radius * (mandible + z * (bridge + tip + wings + lips + chinPad));
}

/**
 * 두개골 **정면 표면의 깊이**(+Z, 두개골 중심 기준) — 얼굴 평면 좌표 `(fx, fy)` 에서.
 * {@link buildHead} 가 격자를 찍는 식과 정확히 같다.
 *
 * 위도와 경도를 정하는 x·y는 깊이와 독립이다. 세로 위치에서 위도를 얻고
 * (아래 절반은 턱 신장을 되돌린다), 가로 위치에서 `narrow · cheekGain` 을 나눠 경도를 얻은 뒤,
 * 정면 반구(+Z)를 골라 같은 식으로 깊이를 계산한다.
 */
export function headSurfaceDepth(surface: StudioVrmHeadSurface, fx: number, fy: number): number {
  const head = surface.fit;
  // 두상은 `y = radiusY · cosθ · stretch` 이고 아래 절반에만 stretch(=chin)가 걸리므로,
  // 부호로 어느 절반인지 가른 뒤 그 배율만 되돌린다.
  const cosTheta = meshClamp(
    fy < 0 ? fy / (head.radiusY * surface.chin) : fy / head.radiusY,
    -1,
    1,
  );
  const sinTheta = Math.sqrt(Math.max(0, 1 - cosTheta * cosTheta));
  const { narrow, cheekGain } = headLatitudeShape(surface, cosTheta);
  // `x = radiusX · xUnit · narrow · cheekGain` 를 뒤집고, 단위 구면에서
  // `xUnit² + zUnit² = sin²θ` 로 정면 반구의 깊이를 얻는다.
  const xUnit = fx / (head.radiusX * narrow * cheekGain);
  // 0.05 하한은 피처가 두개골 옆면으로 넘어가 깊이가 0 에 붙는 것을 막는다.
  const zUnit = Math.sqrt(Math.max(0.0025, sinTheta * sinTheta - xUnit * xUnit));
  return skullDepth(surface, xUnit, cosTheta, zUnit, narrow);
}

/**
 * 조형 상태 하나에 대한 두개골 정면 표면의 깊이. 이목구비가 실제 살갗에 붙어 있는지
 * 검증할 때 쓴다(회귀 테스트의 기준면).
 */
export function studioVrmHeadSurfaceDepth(
  rig: StudioVrmRig,
  state: AvatarForgeState,
  planarX: number,
  planarY: number,
): number {
  return headSurfaceDepth(headSurface(rig, state), planarX, planarY);
}

function subdivideTurns(count: number, splitAt: (middle: number) => number): number[] {
  const turns: number[] = [];
  for (let step = 0; step < count; step += 1) {
    const pieces = splitAt((step + 0.5) / count);
    for (let part = 0; part < pieces; part += 1) turns.push((step + part / pieces) / count);
  }
  return [...turns, 1];
}

// Reserve the extra samples for the eyes, nose and lip line, away from the covered rear of the skull.
const COMIC_LATITUDES = subdivideTurns(18, (turn) => turn > 0.46 && turn < 0.75 ? 2 : 1);
const COMIC_LONGITUDES = subdivideTurns(24, (turn) => {
  const front = Math.abs(turn - 0.25);
  return front < 0.043 ? 3 : front < 0.118 ? 2 : 1;
});
const LEGACY_LATITUDES = subdivideTurns(22, () => 1);
const LEGACY_LONGITUDES = subdivideTurns(30, () => 1);
// 코와 입이 있는 범위의 단면만 세분해 정면 중앙의 굴곡과 표정 패치를 함께 지지한다.
const PORTRAIT_LATITUDES = subdivideTurns(22, (turn) => {
  const y = Math.cos(turn * Math.PI);
  return y > -0.78 && y < 0.10 ? 3 : 1;
});
const PORTRAIT_LONGITUDES = subdivideTurns(30, (turn) => {
  const front = Math.abs(turn - 0.25);
  if (front < 0.05) return 4;
  return front < 0.11 ? 2 : 1;
});

/**
 * 두개골 — 타원체를 아래쪽에서 턱으로 좁히고 광대에 볼륨을 얹은 형태.
 * 얼굴 비율(headWidth/Height/Depth)은 여기서 굽지 않는다. 머리 **노드 스케일**로 들어가므로
 * 이중 적용이 된다(리그 파일의 바인드 규약 참고).
 */
export function buildHead(builder: SurfaceBuilder, rig: StudioVrmRig, surface: StudioVrmHeadSurface, uv: MeshUvRect, compact = false): void {
  const latitudes = compact ? COMIC_LATITUDES : surface.version === 1 ? LEGACY_LATITUDES : PORTRAIT_LATITUDES;
  const longitudes = compact ? COMIC_LONGITUDES : surface.version === 1 ? LEGACY_LONGITUDES : PORTRAIT_LONGITUDES;
  const earDepth = compact ? 0.025 : 0.11;
  const head = rig.head;
  const skin = studioVrmSkinOnly(rig, "head");
  const [u0, v0, u1, v1] = uv;

  const grid: number[][] = [];
  for (const latitude of latitudes) {
    const theta = latitude * Math.PI;
    const cosTheta = Math.cos(theta);
    const sinTheta = Math.sin(theta);
    const { narrow, cheekGain, stretch } = headLatitudeShape(surface, cosTheta);
    const line: number[] = [];
    for (const longitude of longitudes) {
      if (compact && (latitude === 0 || latitude === 1) && line.length > 0) {
        line.push(line[0]);
        continue;
      }
      const phi = compact && longitude === 1 ? 0 : longitude * Math.PI * 2;
      const x = -Math.cos(phi) * sinTheta;
      const z = Math.sin(phi) * sinTheta;

      const earRelief = Math.abs(x) > 0.88 && Math.abs(z) < 0.24 && cosTheta > -0.24 && cosTheta < 0.14
        ? 1 + earDepth * (1 - Math.abs(z) / 0.24) * (1 - Math.abs(cosTheta + 0.05) / 0.19) : 1;
      line.push(
        builder.vertex([
          head.center[0] + head.radiusX * x * narrow * cheekGain * earRelief,
          head.center[1] + head.radiusY * cosTheta * stretch,
          head.center[2] + skullDepth(surface, x, cosTheta, z, narrow),
        ],
          [
            meshLerp(u0, u1, longitude),
            meshLerp(v0, v1, 1 - latitude),
          ] satisfies MeshVec2,
          skin,
        ),
      );
    }
    grid.push(line);
  }

  for (let row = 0; row < latitudes.length - 1; row += 1) {
    for (let column = 0; column < longitudes.length - 1; column += 1) {
      // (row, col) → (row+1, col) → (row+1, col+1) → (row, col+1) 순서가 바깥을 본다.
      const a = grid[row][column];
      const b = grid[row + 1][column];
      const c = grid[row + 1][column + 1];
      const d = grid[row][column + 1];
      // 좌우의 사각형 대각선을 대칭으로 선택해 볼과 콧방울의 삼각 보간까지 일치시킨다.
      const middle = (longitudes[column] + longitudes[column + 1]) * 0.5;
      if (surface.version === 2 && (middle < 0.25 || middle > 0.75)) builder.quad(b, c, d, a);
      else builder.quad(a, b, c, d);
    }
  }
}
