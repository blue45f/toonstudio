/**
 * 연재 컷 역분석 · 스타일 DNA 추출 · 3D 입체화 및 6앵글 CPU 재촬영 공용 타입 계약.
 *
 * 런타임 의존성이 전혀 없는 순수 타입 선언 파일이라 호출 측이 정적 진입 그래프를
 * 키우지 않고 타입만 안전하게 공유할 수 있다.
 */

import type {
  StudioLift3dLibraryRights,
  StudioLift3dRightsDeclaration,
} from "../lift3d/studio-lift3d-library-handoff";
import type { BackgroundPerspectiveEstimate } from "../reverse-kit/reverse-perspective-estimator";
import type { ReverseWorldviewReport } from "../storyworld/reverse-analysis/reverse-analysis-types";

export interface SerialCutRgbaInput {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray;
}

export interface SerialVanishingPoint {
  /** 이미지 좌측(0) ~ 우측(1) 기준 정규화 X 좌표(화면 밖으로 나갈 수 있다). */
  readonly xRatio: number;
  /** 이미지 상단(0) ~ 하단(1) 기준 정규화 Y 좌표(화면 밖으로 나갈 수 있다). */
  readonly yRatio: number;
  readonly role: "center" | "left" | "right" | "vertical";
}

export interface SerialCutStyleDnaMetrics {
  /** 어두운 잉크 스트로크의 수직·수평 교차 폭으로 추정한 선 굵기(px). */
  readonly estimatedLineWeightPx: number;
  /** 휘도 표준편차 기반 정규화 명암 대비(0..1). */
  readonly rmsContrast: number;
  /** P95·P5 상대 휘도 기준 명암 대비비(1..21). */
  readonly contrastRatio: number;
  /** 휘도 히스토그램 집중도 및 평탄 영역 비율로 산출한 셀 음영 점수(0..100). */
  readonly celShadingScore: number;
  /** 대표 팔레트 최상위 주조색 hex. */
  readonly primaryColorHex: string;
  /** 주조색과 구별되는 보조 대표색 hex. 단색 원화면 null. */
  readonly secondaryColorHex: string | null;
  /** 어두운 선화 픽셀 평균에서 추정한 잉크 선색 hex. */
  readonly lineColorHex: string;
  /** 측정에 사용한 불투명 샘플 픽셀 수. */
  readonly opaqueSampleCount: number;
  /** 불투명 영역 대비 어두운 잉크 픽셀 비율(0..1). */
  readonly inkCoverageRatio: number;
}

export interface SerialAssetRightsDefault {
  readonly status: StudioLift3dLibraryRights;
  readonly commercialUse: boolean;
  readonly provenanceKo: string;
}

/** 다음 회차 5단계 컷 작화 파라미터로 바로 전달하는 정규화 연출 묶음. */
export interface SerialCutDirectingPayload {
  readonly paletteHexes: readonly string[];
  readonly primaryColorHex: string;
  readonly secondaryColorHex: string | null;
  readonly lineColorHex: string;
  readonly recommendedBrushWidthPx: number;
  readonly contrastRatio: number;
  readonly celShadingScore: number;
  readonly perspective: BackgroundPerspectiveEstimate;
  readonly vanishingPoints: readonly SerialVanishingPoint[];
  readonly directingPromptHint: string;
}

export interface SerialExtractedAssetPack {
  readonly labelKo: string;
  readonly styleDna: SerialCutStyleDnaMetrics;
  readonly paletteHexes: readonly string[];
  readonly backgroundPaletteHexes: readonly string[];
  readonly perspective: BackgroundPerspectiveEstimate;
  readonly vanishingPoints: readonly SerialVanishingPoint[];
  readonly summaryKo: string;
  readonly directingPromptHint: string;
  readonly cutDirectingPayload: SerialCutDirectingPayload;
  readonly rightsDefault: SerialAssetRightsDefault;
}

export type SerialWorldviewHintSource = Pick<
  ReverseWorldviewReport,
  "projectTitle" | "directingDna" | "voiceFingerprints" | "locations" | "props"
>;

export interface SerialExtractCutOptions {
  readonly labelKo?: string;
  readonly maxPaletteColors?: number;
  readonly alphaThreshold?: number;
  readonly rightsStatus?: StudioLift3dLibraryRights;
  readonly commercialUse?: boolean;
  readonly provenanceKo?: string;
  readonly worldviewReport?: SerialWorldviewHintSource;
}

export type Serial3dReshootAngleId =
  | "front"
  | "three-quarter-left"
  | "three-quarter-right"
  | "high-angle"
  | "low-angle"
  | "back-three-quarter";

export interface Serial3dReshootPreset {
  readonly id: Serial3dReshootAngleId;
  readonly labelKo: string;
  readonly yawDeg: number;
  readonly pitchDeg: number;
  readonly fovDeg: number;
  readonly distanceMultiplier: number;
  /** 카메라 공간 키 라이트 방향(+Z 는 카메라 방향). */
  readonly lightDir: readonly [number, number, number];
}

export interface Serial3dReshootFrame {
  readonly id: Serial3dReshootAngleId;
  readonly labelKo: string;
  readonly width: number;
  readonly height: number;
  readonly yawDeg: number;
  readonly pitchDeg: number;
  readonly shadedRgba: Uint8ClampedArray;
  readonly lineartRgba: Uint8ClampedArray;
  /** 전체 픽셀 중 메시가 채운 비율(0..1). */
  readonly coverageRatio: number;
  /** 검출된 선화(불투명 알파) 픽셀 수. */
  readonly inkPixelCount: number;
}

export interface Serial3dMeshMetrics {
  readonly vertexCount: number;
  readonly faceCount: number;
  readonly triangleCount: number;
  readonly boundaryEdgeCount: number;
  readonly topologyErrorCount: number;
  readonly closed: boolean;
  readonly byteLength: number;
  readonly meshHash: string;
  readonly groundY: number;
}

export interface Serial3dCameraHandoffResult {
  readonly id: string;
  readonly href: string;
  readonly expiresAt: number;
}

export interface Serial3dAssetBundle {
  readonly name: string;
  readonly subject: "character" | "prop" | "background";
  readonly glbBytes: Uint8Array;
  readonly glbFileName: string;
  readonly glbMimeType: string;
  readonly metrics: Serial3dMeshMetrics;
  readonly frames: readonly Serial3dReshootFrame[];
  readonly cameraHandoff: Serial3dCameraHandoffResult | null;
  readonly warnings: readonly string[];
}

export type Serial3dRightsInput = StudioLift3dRightsDeclaration;
