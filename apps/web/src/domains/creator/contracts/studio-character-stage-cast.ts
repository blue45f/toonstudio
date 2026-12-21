/** 작업실에서 새 3D 배경을 열 때만 건넨다. 저장 후 배치의 정본은 배경의 인물과 모델이다. */
export interface StudioCharacterStageCast {
  readonly lead: {
    readonly position: readonly [number, number, number];
    readonly rotationY: number;
  };
  /** 새 장면의 두 객원에게만 적용하고, 계산된 목과 머리 자세만 원고에 남긴다. */
  readonly guestFocus?: "lead";
  readonly guests: readonly {
    readonly modelId: string;
    readonly position: readonly [number, number, number];
    readonly rotationY: number;
    readonly poseId: string;
  }[];
}
