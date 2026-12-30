/**
 * Shared Stage fields carried by a BG3D insert without transferring VRM ownership to the raster.
 * This leaf stays type-only so the document controller never imports renderer/runtime code.
 */

/** 같은 컷에서 실제로 보인 배우와 해당 배우가 차지한 화소 수. */
export interface StudioBg3dSixPassActorPixels {
  readonly elementId: string;
  readonly sourceHash: `sha256:${string}`;
  readonly placementHash: `sha256:${string}`;
  readonly pixels: number;
}

/** 캡처를 시작한 로컬 원고와 장면. 이 참조는 편집기 밖에 저장하지 않는다. */
export interface StudioStageCopySource {
  readonly page: import("../project/page-state").PageState;
  readonly bundleId: string;
}

export interface StudioBg3dCutCopy {
  readonly source: StudioStageCopySource;
  /** null은 원고 아래에 새 컷을 한 개 만드는 명시적 선택이다. */
  readonly frameId: string | null;
  /** 선택한 컷의 화면과 복제 촬영에만 쓴다. 생략하면 원본 비율, null이면 뷰포트 비율이다. */
  readonly previewAspectRatio?: number | null;
}

export interface StudioBg3dSharedStageInsertProjection {
  readonly cutCopy?: StudioBg3dCutCopy;
  /** Full-fidelity VRM sources baked in this capture; Studio may hide, but never delete, them. */
  readonly linkedCharacterCapture?: {
    readonly kind: "full-fidelity-linked-vrm-capture";
    readonly elementIds: readonly string[];
    /** Exact root placement captured for this background; the VRM source is not rewritten. */
    readonly stagePlacements: readonly {
      readonly elementId: string;
      readonly expectedRuntimeKey: string;
      /** null이면 손에서 놓는다. 생략한 배치 갱신은 같은 원본의 장면 소품을 유지한다. */
      readonly heldArtwork?: import("../contracts/studio-shared-3d-stage-collection-normalize").StudioShared3dHeldArtwork | null;
      readonly transform: {
        readonly position: readonly [number, number, number];
        readonly rotationY: number;
      };
    }[];
  };
  /** Explicit user intent for the page-owned background/character association. */
  readonly sharedStageMutation?: {
    readonly kind: "background-only" | "connect" | "refresh" | "relink" | "unlink";
  };
  /** Output representation is independent from the shared Stage relationship mutation. */
  readonly materialization?: {
    readonly kind: "editable-lt-bundle" | "detached-editable-composite";
  };
}
