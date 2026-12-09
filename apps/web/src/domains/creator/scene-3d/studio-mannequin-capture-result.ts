import type { CompositionCameraSnapshot } from "../ai/studio-composition-generation-brief";
import type { StudioPublishAiProvenance } from "../studio-publish-preflight";
import type { StudioMannequinLightingSnapshot } from "./studio-mannequin-scene-lighting";

/** 원본 3D 캡처는 출처 없이 유지하고 AI 생성 결과만 기존 이미지 출처를 전달한다. */
export interface StudioMannequinCaptureResult {
  readonly pngDataUrl: string;
  readonly width: number;
  readonly height: number;
  readonly displayWidth?: number;
  readonly displayHeight?: number;
  readonly lighting?: StudioMannequinLightingSnapshot;
  readonly camera?: CompositionCameraSnapshot;
  readonly aiProvenance?: StudioPublishAiProvenance;
}
