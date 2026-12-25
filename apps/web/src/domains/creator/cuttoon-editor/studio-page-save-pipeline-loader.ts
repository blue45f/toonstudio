import { createStudioIntentLazyLoader } from "../workspace/intent-lazy-loader";

/** 저장 파이프라인 본체는 사용자 저장 의도에서만 불러, 거대 lazy 레지스트리 파일을 키우지 않는다. */
const studioPageSavePipelineRuntimeLoader = createStudioIntentLazyLoader(() => import("../studio-page-save-pipeline"));

export function loadStudioPageSavePipelineRuntime() {
  return studioPageSavePipelineRuntimeLoader.load();
}

export function preloadStudioPageSavePipelineRuntime(): void {
  studioPageSavePipelineRuntimeLoader.preload();
}
