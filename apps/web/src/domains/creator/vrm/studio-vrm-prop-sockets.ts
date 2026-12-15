import type { Vec3 } from "./studio-vrm-props";

export type Quat4 = readonly [number, number, number, number];

/** hand bone 로컬 공간의 손바닥 중심과 정렬 basis. */
export interface VrmPropHandSocket {
  position: Vec3;
  rotationQuaternion: Quat4;
  rotationDeg: Vec3;
  source: PropMetricSource;
  /** 손목에서 중지 첫 관절까지의 길이에 대한 손바닥 안쪽 피부 깊이. */
  palmDepth?: number;
}

/** head bone 로컬 공간의 얼굴/눈 착용 소켓(선글라스·마스크 등). */
export interface VrmPropFaceSocket extends VrmPropHandSocket {
  surfaceMeasured?: boolean;
  /** Crown height in head-bone local metres, unaffected by body root scale. */
  surfaceCrownHeight?: number;
  /** 원래 헤어에 닿는 모자 밴드의 추가 높이(머리 본 로컬 m). */
  beretRimLift?: number;
  beanieRimLift?: number;
  /** 비니 아랫단에서 실측한 앞머리·뒤통수 깊이의 중앙, 얼굴 방향이 양수다. */
  beanieRimDepth?: number;
  /** 눈높이 바로 위 뒤통수 표면(헤어 포함)의 실측 깊이. 얼굴 방향이 양수라 음수다. */
  rearSurfaceDepth?: number;
  /** 인물 왼쪽 관자놀이까지의 실측 반경(머리 본 로컬 m, 얼굴 정면에서 +X로 45°). */
  templeSurfaceRadius?: number;
  /** 비대칭 앞머리의 두께를 반영해 인물 오른쪽(-X)은 별도로 잰다. */
  rightTempleSurfaceRadius?: number;
  hairClearanceRequired?: boolean;
}

export type PropMetricSource = "measured" | "derived" | "fallback";
