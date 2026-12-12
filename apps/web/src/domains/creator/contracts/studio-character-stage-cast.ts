/** 작업실에서 새 3D 배경을 열 때만 건넨다. 저장 후 배치의 정본은 배경의 인물과 모델이다. */
export interface StudioCharacterStageCast {
  readonly lead: {
    readonly position: readonly [number, number, number];
    readonly rotationY: number;
  };
  readonly guests: readonly {
    readonly modelId: string;
    readonly position: readonly [number, number, number];
    readonly rotationY: number;
    readonly poseId: string;
  }[];
}
