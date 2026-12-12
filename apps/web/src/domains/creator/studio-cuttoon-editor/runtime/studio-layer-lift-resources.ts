import type { RefObject } from "react";

import { StudioLayerLiftComposeWorkerClient } from "../../layer/studio-layer-lift-compose-worker-client";
import {
  createStudioLayerLiftLocalForegroundProvider,
  type StudioLayerLiftLocalForegroundProvider,
} from "../../layer/studio-layer-lift-local-provider";
import { loadStudioLayerLiftMediaPipeInference } from "../../layer/studio-layer-lift-mediapipe-inference";
import { createStudioLayerLiftOnnxInferenceLoader } from "../../layer/studio-layer-lift-onnx-inference";
import { StudioLayerLiftOperationRegistry } from "../../layer/studio-layer-lift-operation-context";

interface LayerLiftResources {
  readonly registry: RefObject<StudioLayerLiftOperationRegistry | null>;
  readonly person: RefObject<StudioLayerLiftLocalForegroundProvider | null>;
  readonly subject: RefObject<StudioLayerLiftLocalForegroundProvider | null>;
  readonly compositor: RefObject<StudioLayerLiftComposeWorkerClient | null>;
}

/** 첫 요청이 겹쳐도 문서별 자원을 한 번만 만들고, 모델은 실제 분석을 시작할 때 불러온다. */
export function ensureLayerLiftResources({ registry, person, subject, compositor }: LayerLiftResources) {
  registry.current ??= new StudioLayerLiftOperationRegistry();
  person.current ??= createStudioLayerLiftLocalForegroundProvider({
    loadInference: loadStudioLayerLiftMediaPipeInference,
  });
  subject.current ??= createStudioLayerLiftLocalForegroundProvider({
    subjectKind: "general-subject",
    loadInference: createStudioLayerLiftOnnxInferenceLoader(),
  });
  compositor.current ??= new StudioLayerLiftComposeWorkerClient();
}
