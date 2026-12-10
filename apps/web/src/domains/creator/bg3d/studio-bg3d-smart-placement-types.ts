import type { StudioBg3dPlacementPose, StudioBg3dPlacementVec3 } from "./studio-bg3d-placement-session";

export type StudioBg3dPlacementMatrix = readonly [
  number, number, number, number, number, number, number, number,
  number, number, number, number, number, number, number, number,
];

export interface StudioBg3dSmartPlacementBounds {
  readonly min: StudioBg3dPlacementVec3;
  readonly max: StudioBg3dPlacementVec3;
}

export interface StudioBg3dSmartPlacementTransform {
  /** 원본 루트의 월드 행렬 왼쪽에 곱한다. 내부 계층·미러·재질을 바꾸지 않는다. */
  readonly worldDelta: StudioBg3dPlacementMatrix;
  /** baseTransform에 worldDelta를 적용한 결과다. */
  readonly worldMatrix: StudioBg3dPlacementMatrix;
  readonly placement: StudioBg3dPlacementPose;
}

/** 이미 입장 검증을 끝낸 임시 표시만 받는다. 이 API는 정본 배열·실행 취소를 직접 쓰지 않는다. */
export interface StudioBg3dSmartPlacementRequest {
  readonly placementId: string;
  readonly label: string;
  readonly sourceKind?: "scene" | "clipboard";
  /** baseTransform을 적용하기 전 좌표계의 경계. 월드 경계라면 baseTransform은 생략한다. */
  readonly bounds: StudioBg3dSmartPlacementBounds;
  readonly baseTransform?: StudioBg3dPlacementMatrix;
  readonly excludedNodeIds?: readonly string[];
  readonly repeatable?: boolean;
  /** 시작한 정본/모델 세대가 여전히 유효한지 입력과 확정 직전에 확인한다. 반복 확정은 소유자가 세대를 갱신한다. */
  isCurrent(): boolean;
  /** false면 입장 예산·변환 표현 한도를 넘은 새 포즈만 거부하고 이전 표시를 유지한다. */
  preview(transform: StudioBg3dSmartPlacementTransform): void | boolean;
  /** 성공한 각 호출만 소유자가 하나의 실행 취소로 확정한다. 실패는 false로 반환한다. */
  commit(transform: StudioBg3dSmartPlacementTransform, options: { readonly repeat: boolean; readonly signal: AbortSignal }): boolean | Promise<boolean>;
  /** 정본에 넣지 않은 임시 표시를 해제한다. */
  cancel(): void;
}

export interface StudioBg3dSmartPlacementPort {
  readonly active: boolean;
  begin(request: StudioBg3dSmartPlacementRequest): boolean;
  cancel(): void;
}
