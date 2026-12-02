/**
 * 3D 배경 DCC 호환성 및 VRM 스프링본·표정·의상 통합 진단 지연 헬퍼.
 * - 단일 동적 청크로 하이브리드 DCC·VRM 진단 모듈 6종을 묶어 로드한다.
 */
import * as registryMod from "../hybrid-dcc/studio-dcc-catalog-registry";
import * as formatMod from "../hybrid-dcc/studio-dcc-format-matrix";
import * as gestureMod from "../hybrid-dcc/studio-hybrid-cad-direct-gestures";
import * as skinMod from "../vrm/studio-vrm-procedural-skin-stack";
import * as springMod from "../vrm/studio-vrm-springbone-core";
import * as wardrobeMod from "../vrm/studio-vrm-wardrobe-catalogue";

export function runStudioBg3dDccVrmDiagnosticsSummary(): string {
  const kernelCheck = registryMod.assertWebtoonObjectCreatorV1KernelCoverage();
  const formatViolations = formatMod.assertNoProprietaryInBrowserCore();
  const maxBevel = gestureMod.computeSafeMaxBevelRadius({ vertices: [], edges: [] }, []);
  return [
    `DCC 커널 ${registryMod.STUDIO_DCC_KERNEL_COVERAGE_REGISTRY.length}종(누락 ${kernelCheck.missing.length}건)`,
    `포맷 매트릭스 ${formatMod.STUDIO_DCC_FORMAT_MATRIX.length}종(비표준 위반 ${formatViolations.length}건)`,
    `CAD 직접 제스처 준비(${Number.isFinite(maxBevel) ? maxBevel.toFixed(3) : "auto"})`,
    `VRM 스프링본 ${springMod.SPRING_SETTLE_STEPS}스텝 · ARKit ${skinMod.ARKIT_52_BLENDSHAPE_NAMES.length}채널 · 의상 ${wardrobeMod.WARDROBE_OUTFITS.length}종`,
  ].join(" · ");
}
