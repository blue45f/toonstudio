export interface ScenePicture {
  readonly src: string;
  /** 폰이나 타일에서 먼저 받을 작은 파일. */
  readonly small?: string;
  readonly width: number;
  readonly height: number;
  /** 잘려도 남아야 할 자리(object-position). */
  readonly focus?: string;
}

/** 소리 없는 5초 MP4. 첫 장면과 끝 장면이 이어진다. */
export interface SceneClip {
  /** 타일과 폰처럼 좁은 자리. */
  readonly small: string;
  /** 넓은 화면의 큰 그림. 없으면 small을 쓴다. */
  readonly wide?: string;
  /** 폰에서 위아래로 긴 자리. */
  readonly tall?: string;
}

export interface SceneMedia {
  readonly ko: string;
  readonly en: string;
  readonly wide: ScenePicture;
  readonly tall?: ScenePicture;
  readonly clip?: SceneClip;
}
