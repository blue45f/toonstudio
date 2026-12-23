/**
 * 파일 크기 래칫 동결 패널 상태 문구 사전 4 — 진입 그래프 코어.
 *
 * 앱 셸·Studio 첫 청크 그래프에 정적으로 들어오는 소비 파일(`StudioKonvaImageNode.tsx`)이 쓰는
 * `studio.frozenStatus4.konva.*` 키와 해석 헬퍼(`frozenStatus4Text`)만 등록한다.
 * 나머지 지연 표면 키는 원본 모듈(`studio-media-poser-status-i18n`)이 등록하며, 원본이 이 코어를
 * 재내보내기하므로 지연 소비 파일의 import 는 바뀌지 않는다.
 */
import {
  FALLBACK_CHAIN,
  getLang,
  registerI18nLocaleEntries,
  resolveTranslationForDisplay,
} from "@/shared/lib/i18n";
import { resolveJosa } from "@/shared/lib/resolve-josa";

// ── StudioKonvaImageNode
registerI18nLocaleEntries("ko", {
  "studio.frozenStatus4.konva.gifFirstApply": "현재 GIF 프레임에 필터 캐시를 처음 적용하는 중이에요.",
  "studio.frozenStatus4.konva.workerPathNeeded": "대형 고급 필터와 바깥 테두리를 함께 처리할 Worker 경로가 필요해 이전 화면을 유지해요.",
  "studio.frozenStatus4.konva.engineUnavailable": "선택한 이미지 필터 엔진을 사용할 수 없어요. {message}",
  "studio.frozenStatus4.konva.gpuModuleLoadFailed": "WebGPU 필터 모듈을 불러오지 못해 이전 화면을 유지해요.",
  "studio.frozenStatus4.konva.providerDisabled": "선택한 provider가 비활성화되어 이전 화면을 유지해요.",
  "studio.frozenStatus4.konva.presentationContractFailed": "WebGPU presentation 계약을 충족하지 못해 이전 화면을 유지해요.",
  "studio.frozenStatus4.konva.workerModuleLoadFailed": "필터 Worker 모듈을 불러오지 못해 이전 화면을 유지해요.",
  "studio.frozenStatus4.konva.sourcePixelsFailed": "원본 픽셀을 준비하지 못해 이전 화면을 유지해요.",
  "studio.frozenStatus4.konva.gpuPhaseFailed": "WebGPU {phase} 단계가 실패해 이전 화면을 유지해요.",
  "studio.frozenStatus4.konva.gpuPreviewFailed": "WebGPU 미리보기가 실패해 이전 화면을 유지해요.",
  "studio.frozenStatus4.konva.commitFailed": "필터 결과를 표시 표면에 확정하지 못했어요.",
  "studio.frozenStatus4.konva.workerUnavailableKept": "고급 필터 Worker를 사용할 수 없어 마지막으로 계산된 화면을 유지해요.",
  "studio.frozenStatus4.konva.workerRunFailed": "필터 Worker 실행이 실패해 이전 화면을 유지해요.",
  "studio.frozenStatus4.konva.gpuFrameFailed": "WebGPU 프레임을 만들지 못해 이전 화면을 유지해요.",
  "studio.frozenStatus4.konva.gpuReadbackFailed": "WebGPU 최종 readback이 실패해 이전 화면을 유지해요.",
  "studio.frozenStatus4.konva.gpuRunFailed": "WebGPU 필터 실행이 실패해 이전 화면을 유지해요.",
});
registerI18nLocaleEntries("en", {
  "studio.frozenStatus4.konva.gifFirstApply": "Applying the filter cache to the current GIF frame for the first time.",
  "studio.frozenStatus4.konva.workerPathNeeded": "A Worker path is needed to handle the large advanced filter together with the outer border, so the previous view is kept.",
  "studio.frozenStatus4.konva.engineUnavailable": "The selected image filter engine is unavailable. {message}",
  "studio.frozenStatus4.konva.gpuModuleLoadFailed": "Could not load the WebGPU filter module, so the previous view is kept.",
  "studio.frozenStatus4.konva.providerDisabled": "The selected provider is disabled, so the previous view is kept.",
  "studio.frozenStatus4.konva.presentationContractFailed": "The WebGPU presentation contract was not met, so the previous view is kept.",
  "studio.frozenStatus4.konva.workerModuleLoadFailed": "Could not load the filter Worker module, so the previous view is kept.",
  "studio.frozenStatus4.konva.sourcePixelsFailed": "Could not prepare the source pixels, so the previous view is kept.",
  "studio.frozenStatus4.konva.gpuPhaseFailed": "The WebGPU {phase} step failed, so the previous view is kept.",
  "studio.frozenStatus4.konva.gpuPreviewFailed": "The WebGPU preview failed, so the previous view is kept.",
  "studio.frozenStatus4.konva.commitFailed": "Could not commit the filter result to the display surface.",
  "studio.frozenStatus4.konva.workerUnavailableKept": "The advanced filter Worker is unavailable, so the last computed view is kept.",
  "studio.frozenStatus4.konva.workerRunFailed": "The filter Worker run failed, so the previous view is kept.",
  "studio.frozenStatus4.konva.gpuFrameFailed": "Could not create the WebGPU frame, so the previous view is kept.",
  "studio.frozenStatus4.konva.gpuReadbackFailed": "The WebGPU final readback failed, so the previous view is kept.",
  "studio.frozenStatus4.konva.gpuRunFailed": "The WebGPU filter run failed, so the previous view is kept.",
});

export function frozenStatus4Text(key: string, koFallback: string): string;
export function frozenStatus4Text(
  key: string,
  params: Readonly<Record<string, string | number>>,
  koFallback: string,
): string;
export function frozenStatus4Text(
  key: string,
  paramsOrFallback: Readonly<Record<string, string | number>> | string,
  koFallback?: string,
): string {
  const params = typeof paramsOrFallback === "string" ? undefined : paramsOrFallback;
  const fallback = typeof paramsOrFallback === "string" ? paramsOrFallback : koFallback ?? "";
  const text = resolveTranslationForDisplay(getLang(), key, FALLBACK_CHAIN, fallback);
  if (!params) return text;
  return resolveJosa(text.replace(/\{([A-Za-z0-9_]+)\}/gu, (placeholder, token: string) =>
    Object.hasOwn(params, token) ? String(params[token]) : placeholder,
  ));
}
