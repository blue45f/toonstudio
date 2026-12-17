/**
 * 수채 획의 "정착 표면" 해석 — StudioDrawNode 수채 분기에서 떼어 낸 단일 권위.
 *
 * 우선순위는 `applyStudioBrushAliasWatercolorMaterial`과 같다(커스텀 프로그램 세트 오버라이드가 레인 핀보다
 * 앞서고, 웻 텍스처 권위는 브러시당 하나): wet-edge-bloom 핀 → 리빙잉크 정착 베이크 → 젖은 종이 정착 베이크.
 * - 리빙잉크 베이크 레인(커밋 렌더): 바이트 동일한 베이스 워시를 바로 그리고 시분할 캐시에서 증강 dab을 받는다
 *   (2026-08-14 정지 수정 그대로).
 * - 젖은 종이 레인(커밋 렌더): dab 계획은 다른 레인과 같은 재질 스케일 베이스 워시이고, 정착 시뮬레이션 래스터가
 *   준비되면 그 래스터가 획을 대신 그린다(`wetPaperBake`). 갈필은 초안·정착 대기 중에 같은 침착 표면을 쓴다.
 * SVG 내보내기는 같은 프로그램 해석(`resolveStudioWetPaperBakeProgramIdForBrush`)을 쓰고 동기로 굽는다.
 * 젖은 종이 정착 베이크는 획에 기록된 환경(`wetPaperEnvironment`)으로 굽고, 포인터를 누를 때 그 키를 쓸지는
 * `resolveStudioWetPaperStrokeEnvironment`가 렌더러와 같은 판단으로 정한다.
 */

import { normalizeStudioWetPaperEnvironment, type StudioWetPaperEnvironment } from "@toonstudio/contracts/studio-wet-paper-environment";

import {
  requestStudioLivingInkSettledBakeDabs,
  resolveStudioLivingInkSettledBakeProgram,
} from "../../studio-living-ink-settled-bake";
import {
  applyStudioBrushAliasWatercolorMaterial,
  resolveStudioBrushAliasWatercolorMaterialStage,
  type StudioBrushAliasWatercolorDab,
} from "../studio-brush-alias-profile";
import { resolveStudioBrushRuntimeProgramSet } from "../studio-brush-composition-runtime";
import { resolveStudioBrushEngineLaneWatercolorMaterial } from "../studio-brush-engine-lane-catalog";

import { releaseStudioDryBrushLiveBakeRequester, requestStudioDryBrushLiveBake, requestStudioWetPaperBake } from "./studio-wet-paper-host";

import type { StudioBrushEngineProgramSet } from "../studio-brush-engine-program-set";
import type { StudioWetPaperCanvasBake } from "./studio-wet-paper-host";
import type { StudioWetPaperBakeProgramId } from "./studio-wet-paper-program-ids";

export { drawStudioWetPaperBake, releaseStudioWetPaperBakeRequesters } from "./studio-wet-paper-host";

/**
 * 브러시가 젖은 종이 정착 베이크를 쓰는가. 다른 웻 텍스처 프로그램(블룸·리빙잉크)이 해석되면 null —
 * 레인 핀만으로는 권위를 얻지 못한다(fail-closed).
 */
export function resolveStudioWetPaperBakeProgramIdForBrush(
  brushId: unknown,
  enginePrograms?: StudioBrushEngineProgramSet | null,
): StudioWetPaperBakeProgramId | null {
  if (typeof brushId !== "string") return null;
  const stage = resolveStudioBrushAliasWatercolorMaterialStage(brushId, enginePrograms);
  if (stage.wetEdgeBloomProgramId || stage.livingInkBakeProgramId) return null;
  return resolveStudioBrushEngineLaneWatercolorMaterial(brushId)?.wetPaperBakeProgramId ?? null;
}

/**
 * 포인터를 누를 때 획에 기록할 젖은 종이 환경. 렌더러가 이 획을 젖은 종이 정착 베이크로 그릴 수 있을 때만
 * 정규화한 환경을 돌려주고, 아니면 `undefined`다(키를 쓰지 않는다). 판단은 렌더러와 같다: 자유 곡선 펜 획이어야
 * 하고, 해석한 프로그램 세트에 재질 프로그램이 있으면 `StudioDrawNode`의 재질 분기가 먼저 그리므로 제외하며,
 * 블룸·리빙잉크 오버라이드가 베이크를 막는 브러시도 제외한다. 중립 환경은 언제나 `undefined`다.
 */
export function resolveStudioWetPaperStrokeEnvironment(
  element: {
    readonly kind?: string;
    readonly mode?: string;
    readonly brush?: string;
    readonly brushEnginePrograms?: StudioBrushEngineProgramSet | null;
  },
  environment: unknown,
): StudioWetPaperEnvironment | undefined {
  if ((element.kind ?? "freehand") !== "freehand" || element.mode === "eraser" || typeof element.brush !== "string") {
    return undefined;
  }
  const programs = resolveStudioBrushRuntimeProgramSet(element.brush, element.brushEnginePrograms);
  if (programs?.material) return undefined;
  if (resolveStudioWetPaperBakeProgramIdForBrush(element.brush, programs) === null) return undefined;
  return normalizeStudioWetPaperEnvironment(environment);
}

export interface StudioWatercolorSettledSurfaceInput {
  readonly brush: string;
  /** 플래너 dab(재질 스케일 전). */
  readonly plannedDabs: readonly StudioBrushAliasWatercolorDab[];
  /** 활성 갈필의 증분 파이프라인이 이미 스케일한 재질. 다른 권위에서는 무시한다. */
  readonly liveMaterialDabs?: readonly StudioBrushAliasWatercolorDab[];
  /** 획 고정 시드(`watercolorBrushSeedFromKey(element.id)`). */
  readonly seed: number;
  /** 획에 기록된 젖은 종이 환경(`DrawEl.wetPaperEnvironment`). 정착 베이크만 읽고, 없으면 중립이다. */
  readonly wetPaperEnvironment?: StudioWetPaperEnvironment;
  readonly activeDraft: boolean;
  /** 커밋 문서 렌더 여부. 갈필 초안은 별도로 같은 베이크를 요청한다. */
  readonly durableDocumentRender: boolean;
  readonly enginePrograms: StudioBrushEngineProgramSet | null;
  /** 획 색(젖은 종이 래스터 합성). */
  readonly color: string;
  /** 베이크가 캐시에 들어오면 한 번 불린다(렌더 세대 증가). */
  readonly onBakeReady: () => void;
  readonly bakeGeneration: number;
  /** 요청자(렌더 인스턴스·대칭 변형): 같은 요청자의 이전 젖은 종이 요청 중 아무도 기다리지 않는 작업을 버린다. */
  readonly requester?: string;
}

export interface StudioWatercolorSettledSurface {
  readonly dabs: readonly StudioBrushAliasWatercolorDab[];
  /** 준비된 젖은 종이 정착 래스터(없으면 dab 베이스 워시를 그린다). */
  readonly wetPaperBake: StudioWetPaperCanvasBake | null;
}

export function resolveStudioWatercolorSettledSurface(
  input: StudioWatercolorSettledSurfaceInput,
): StudioWatercolorSettledSurface {
  const { brush, plannedDabs, seed, enginePrograms } = input;
  const wetPaperProgramId = resolveStudioWetPaperBakeProgramIdForBrush(brush, enginePrograms);
  if (wetPaperProgramId !== "chu-tai-dry-brush") releaseStudioDryBrushLiveBakeRequester(input.requester);
  const stage = resolveStudioBrushAliasWatercolorMaterialStage(brush, enginePrograms);
  const livingInkBakeProgram = input.durableDocumentRender && stage.livingInkBakeProgramId
    ? resolveStudioLivingInkSettledBakeProgram(stage.livingInkBakeProgramId)
    : null;
  if (livingInkBakeProgram) {
    const baseDabs = applyStudioBrushAliasWatercolorMaterial(brush, plannedDabs, seed, "live", enginePrograms);
    const baked = requestStudioLivingInkSettledBakeDabs(
      baseDabs,
      { ...livingInkBakeProgram, seed, phase: "settled" },
      input.onBakeReady,
      input.bakeGeneration,
    );
    return { dabs: baked ?? baseDabs, wetPaperBake: null };
  }
  const dabs = input.activeDraft && wetPaperProgramId === "chu-tai-dry-brush" && input.liveMaterialDabs
    ? input.liveMaterialDabs
    : applyStudioBrushAliasWatercolorMaterial(
    brush,
    plannedDabs,
    seed,
    input.activeDraft ? "live" : "settled",
    enginePrograms,
  );
  const wetPaperBake = wetPaperProgramId && input.durableDocumentRender && !input.activeDraft
    ? requestStudioWetPaperBake(
        dabs,
        { seed, programId: wetPaperProgramId, wetPaperEnvironment: input.wetPaperEnvironment },
        input.color,
        input.onBakeReady,
        input.bakeGeneration,
        input.requester,
      )
    : null;
  if (wetPaperBake) releaseStudioDryBrushLiveBakeRequester(input.requester);
  const dryPreview = !wetPaperBake && wetPaperProgramId === "chu-tai-dry-brush"
    && (input.activeDraft || input.durableDocumentRender)
    ? requestStudioDryBrushLiveBake(dabs, { seed, programId: wetPaperProgramId }, input.color, input.onBakeReady, input.requester, input.activeDraft)
    : null;
  return { dabs, wetPaperBake: wetPaperBake ?? dryPreview };
}
