/**
 * 시나리오 다중 씬 순차 ComfyUI 배치 렌더 큐.
 *
 * - 미렌더 컷 또는 입력 지문(`scenarioCutInputFingerprint`)이 갱신된(stale) 컷만 선별해 순차 실행한다.
 * - 각 컷의 카메라 샷 코드·연출 규칙(`directingRuleKo`) 또는 라우팅 맵에서 최적 `ComfyWorkflowTemplateId`와
 *   `BalloonSafeZoneMaskLayout`을 자동 결합한다.
 * - 실행 도중 사용자가 해당 씬 프롬프트나 대사를 편집해 지문이 달라지면 덮어쓰기를 자동 건너뛰며,
 *   `AbortSignal` 중간 취소 시 이미 완료된 컷 이미지와 레시피는 100% 보존한다.
 */

import type {
  CameraFramingRule,
  ComfyWorkflowTemplateId,
  ScenarioContiCutNode,
  ScenarioNodeGraphDocument,
  ScenarioSceneNode,
} from "@toonstudio/contracts/scenario-node-pipeline";

import type { BalloonSafeZoneMaskLayout } from "../ai/studio-comfy-balloon-safezone-mask";
import type { ComfyProvenanceRecipeSnapshot } from "../ai/studio-conti-layered-roundtrip-bridge";
import {
  parseRecommendedCutRoutingFromDirectingRule,
  type RecommendedCutComfyRouting,
} from "../editorial-remix/storyboard/scenario-node-bridge";
import { scenarioCutInputFingerprint } from "./scenario-runtime-identity";
import {
  recordScenarioRuntimeYieldEvent,
  type RecordScenarioRuntimeYieldInput,
  type ScenarioRuntimeYieldEvent,
} from "./scenario-runtime-yield-telemetry";
import { captureScenarioDeviceGuard, type ScenarioDeviceGuard } from "./scenario-device-store";

export interface AppliedScenarioCutImageEntry {
  readonly dataUrl: string;
  readonly sceneFingerprint: string;
  readonly recipe?: ComfyProvenanceRecipeSnapshot;
}

export type AppliedScenarioCutImageMap = Readonly<
  Record<string, AppliedScenarioCutImageEntry>
>;

export interface PlannedScenarioComfyBatchTarget {
  readonly sceneId: string;
  readonly sceneNumber: number;
  readonly cutId: string;
  readonly cutOrder: number;
  readonly reason: "missing" | "stale-fingerprint" | "forced";
  readonly fingerprintAtStart: string;
  readonly templateId: ComfyWorkflowTemplateId;
  readonly balloonSafeZoneLayout: BalloonSafeZoneMaskLayout;
}

export interface ScenarioComfyBatchProgressUpdate {
  readonly currentIndex: number;
  readonly totalTargets: number;
  readonly target: PlannedScenarioComfyBatchTarget;
  readonly phase: "starting" | "completed" | "skipped-mutated" | "failed";
  readonly completedCount: number;
  readonly skippedMutatedCount: number;
  readonly failedCount: number;
}

export interface RunScenarioComfyBatchResult {
  readonly plannedCount: number;
  readonly completedCutIds: readonly string[];
  readonly skippedMutatedCutIds: readonly string[];
  readonly failedCuts: ReadonlyArray<{
    readonly cutId: string;
    readonly sceneNumber: number;
    readonly errorMessageKo: string;
  }>;
  readonly cancelled: boolean;
  readonly nextAppliedImages: AppliedScenarioCutImageMap;
  readonly recordedYieldEvents: readonly ScenarioRuntimeYieldEvent[];
  readonly telemetryWarnings: readonly string[];
}

function inferFallbackRoutingForCameraRule(params: {
  readonly cameraRule: CameraFramingRule;
  readonly hasDialogue: boolean;
  readonly sceneNumber: number;
}): {
  readonly templateId: ComfyWorkflowTemplateId;
  readonly balloonSafeZoneLayout: BalloonSafeZoneMaskLayout;
} {
  const safeZone: BalloonSafeZoneMaskLayout = !params.hasDialogue
    ? "none"
    : params.sceneNumber % 2 === 1
      ? "top-right-lead"
      : "top-left-lead";

  if (params.cameraRule === "wide-landscape-establishing") {
    return {
      templateId: "controlnet-lineart",
      balloonSafeZoneLayout: safeZone,
    };
  }
  if (params.cameraRule === "extreme-closeup" && !params.hasDialogue) {
    return {
      templateId: "ipadapter-faceid",
      balloonSafeZoneLayout: "none",
    };
  }
  return {
    templateId: "controlnet-ipadapter-hybrid",
    balloonSafeZoneLayout: safeZone,
  };
}

/**
 * 시나리오 그래프 전체를 스캔해 아직 렌더되지 않았거나 입력 지문이 변경된 컷 목록과
 * 각 컷에 배정할 최적 ComfyUI 템플릿·말풍선 안전영역을 순서대로 계획한다.
 */
export function planScenarioComfyBatchTargets(params: {
  readonly graph: ScenarioNodeGraphDocument;
  readonly appliedImages?: AppliedScenarioCutImageMap;
  readonly cutWorkflowRouting?: Readonly<Record<string, RecommendedCutComfyRouting>>;
  readonly defaultTemplateId?: ComfyWorkflowTemplateId;
  readonly forceAll?: boolean;
}): readonly PlannedScenarioComfyBatchTarget[] {
  const applied = params.appliedImages ?? {};
  const orderedScenes = [...params.graph.scenes].sort(
    (a, b) => a.sceneNumber - b.sceneNumber,
  );
  const targets: PlannedScenarioComfyBatchTarget[] = [];

  for (const scene of orderedScenes) {
    const orderedCuts = [...scene.cuts].sort((a, b) => a.order - b.order);
    for (const cut of orderedCuts) {
      const currentFp = scenarioCutInputFingerprint(params.graph, scene, cut);
      const existing = applied[cut.id];
      let reason: PlannedScenarioComfyBatchTarget["reason"] | null = null;
      if (params.forceAll) {
        reason = "forced";
      } else if (!existing?.dataUrl) {
        reason = "missing";
      } else if (existing.sceneFingerprint !== currentFp) {
        reason = "stale-fingerprint";
      }
      if (!reason) continue;

      const explicitRouting = params.cutWorkflowRouting?.[cut.id];
      const parsedFromRule = parseRecommendedCutRoutingFromDirectingRule(
        cut.directingRuleKo,
      );
      const fallback = inferFallbackRoutingForCameraRule({
        cameraRule: cut.cameraRule,
        hasDialogue: scene.dialogues.length > 0,
        sceneNumber: scene.sceneNumber,
      });

      targets.push(
        Object.freeze({
          sceneId: scene.id,
          sceneNumber: scene.sceneNumber,
          cutId: cut.id,
          cutOrder: cut.order,
          reason,
          fingerprintAtStart: currentFp,
          templateId:
            explicitRouting?.templateId ??
            parsedFromRule.templateId ??
            params.defaultTemplateId ??
            fallback.templateId,
          balloonSafeZoneLayout:
            explicitRouting?.balloonSafeZoneLayout ??
            parsedFromRule.balloonSafeZoneLayout ??
            fallback.balloonSafeZoneLayout,
        }),
      );
    }
  }

  return Object.freeze(targets);
}

/**
 * 계획된 미렌더·지문 변경 컷을 순차 실행하며 진행 상태, 중간 편집 지문 보호, `AbortSignal` 취소 보존,
 * 런타임 수율 텔레메트리 기록을 원자적으로 처리한다.
 */
export async function runScenarioComfyBatchQueue(params: {
  readonly graph: ScenarioNodeGraphDocument;
  readonly getLatestGraph?: () => ScenarioNodeGraphDocument;
  readonly appliedImages?: AppliedScenarioCutImageMap;
  readonly cutWorkflowRouting?: Readonly<Record<string, RecommendedCutComfyRouting>>;
  readonly defaultTemplateId?: ComfyWorkflowTemplateId;
  readonly forceAll?: boolean;
  readonly actorId?: string | null;
  readonly signal?: AbortSignal;
  readonly current?: ScenarioDeviceGuard;
  readonly nowMs?: () => number;
  readonly onProgress?: (update: ScenarioComfyBatchProgressUpdate) => void;
  readonly onCutAdopted?: (
    cutId: string,
    entry: AppliedScenarioCutImageEntry,
    nextAppliedImages: AppliedScenarioCutImageMap,
  ) => void;
  readonly renderCut: (context: {
    readonly target: PlannedScenarioComfyBatchTarget;
    readonly scene: ScenarioSceneNode;
    readonly cut: ScenarioContiCutNode;
    readonly signal?: AbortSignal;
  }) => Promise<{
    readonly imageDataUrl: string;
    readonly recipe?: ComfyProvenanceRecipeSnapshot;
  }>;
}): Promise<RunScenarioComfyBatchResult> {
  const current = captureScenarioDeviceGuard(() => !params.signal?.aborted && (params.current?.() ?? true));
  const nowMs = params.nowMs ?? (() => Date.now());
  const targets = planScenarioComfyBatchTargets({
    graph: params.graph,
    appliedImages: params.appliedImages,
    cutWorkflowRouting: params.cutWorkflowRouting,
    defaultTemplateId: params.defaultTemplateId,
    forceAll: params.forceAll,
  });

  const nextApplied: Record<string, AppliedScenarioCutImageEntry> = {
    ...(params.appliedImages ?? {}),
  };
  const completedCutIds: string[] = [];
  const skippedMutatedCutIds: string[] = [];
  const failedCuts: Array<{
    readonly cutId: string;
    readonly sceneNumber: number;
    readonly errorMessageKo: string;
  }> = [];
  const recordedYieldEvents: ScenarioRuntimeYieldEvent[] = [];
  const telemetryWarnings: string[] = [];
  const recordYield = async (input: RecordScenarioRuntimeYieldInput): Promise<void> => {
    if (!current()) return;
    try { recordedYieldEvents.push(await recordScenarioRuntimeYieldEvent(input, current)); }
    catch { if (current()) telemetryWarnings.push("제작 기록을 기기에 저장하지 못했어요. 완성된 컷은 보존했어요."); }
  };
  let cancelled = false;

  for (let index = 0; index < targets.length; index += 1) {
    if (!current()) {
      cancelled = true;
      break;
    }

    const target = targets[index]!;
    const initialScene = params.graph.scenes.find((s) => s.id === target.sceneId);
    const initialCut = initialScene?.cuts.find((c) => c.id === target.cutId);
    if (!initialScene || !initialCut) continue;

    params.onProgress?.({
      currentIndex: index,
      totalTargets: targets.length,
      target,
      phase: "starting",
      completedCount: completedCutIds.length,
      skippedMutatedCount: skippedMutatedCutIds.length,
      failedCount: failedCuts.length,
    });

    const startedAt = nowMs();
    try {
      const rendered = await params.renderCut({
        target,
        scene: initialScene,
        cut: initialCut,
        signal: params.signal,
      });

      if (!current()) {
        cancelled = true;
        break;
      }

      const latestGraph = params.getLatestGraph?.() ?? params.graph;
      const freshScene = latestGraph.scenes.find((s) => s.id === target.sceneId);
      const freshCut = freshScene?.cuts.find((c) => c.id === target.cutId);
      const latestFp =
        freshScene && freshCut
          ? scenarioCutInputFingerprint(latestGraph, freshScene, freshCut)
          : null;

      if (latestFp !== target.fingerprintAtStart) {
        skippedMutatedCutIds.push(target.cutId);
        params.onProgress?.({
          currentIndex: index,
          totalTargets: targets.length,
          target,
          phase: "skipped-mutated",
          completedCount: completedCutIds.length,
          skippedMutatedCount: skippedMutatedCutIds.length,
          failedCount: failedCuts.length,
        });
        continue;
      }

      const adoptedEntry = Object.freeze({
        dataUrl: rendered.imageDataUrl,
        sceneFingerprint: target.fingerprintAtStart,
        ...(rendered.recipe ? { recipe: rendered.recipe } : {}),
      });
      nextApplied[target.cutId] = adoptedEntry;
      completedCutIds.push(target.cutId);
      params.onCutAdopted?.(
        target.cutId,
        adoptedEntry,
        Object.freeze({ ...nextApplied }),
      );

      await recordYield({
        actorId: params.actorId ?? null,
        projectId: latestGraph.projectId,
        kind: "comfy-conti",
        sceneNumber: target.sceneNumber,
        targetId: target.cutId,
        durationMs: Math.max(0, Math.round(nowMs() - startedAt)),
        adopted: true,
        failed: false,
        templateId: target.templateId,
        balloonSafeZoneLayout: target.balloonSafeZoneLayout,
      });

      params.onProgress?.({
        currentIndex: index,
        totalTargets: targets.length,
        target,
        phase: "completed",
        completedCount: completedCutIds.length,
        skippedMutatedCount: skippedMutatedCutIds.length,
        failedCount: failedCuts.length,
      });
    } catch (error) {
      if (!current()) {
        cancelled = true;
        break;
      }
      const message =
        error instanceof Error && error.message.trim()
          ? error.message.trim()
          : "ComfyUI 배치 렌더 중 오류가 발생했어요.";
      failedCuts.push({
        cutId: target.cutId,
        sceneNumber: target.sceneNumber,
        errorMessageKo: message,
      });

      await recordYield({
        actorId: params.actorId ?? null,
        projectId: params.graph.projectId,
        kind: "comfy-conti",
        sceneNumber: target.sceneNumber,
        targetId: target.cutId,
        durationMs: Math.max(0, Math.round(nowMs() - startedAt)),
        adopted: false,
        failed: true,
        templateId: target.templateId,
        balloonSafeZoneLayout: target.balloonSafeZoneLayout,
      });

      params.onProgress?.({
        currentIndex: index,
        totalTargets: targets.length,
        target,
        phase: "failed",
        completedCount: completedCutIds.length,
        skippedMutatedCount: skippedMutatedCutIds.length,
        failedCount: failedCuts.length,
      });
    }
  }

  return Object.freeze({
    plannedCount: targets.length,
    completedCutIds: Object.freeze(completedCutIds),
    skippedMutatedCutIds: Object.freeze(skippedMutatedCutIds),
    failedCuts: Object.freeze(failedCuts),
    cancelled,
    nextAppliedImages: Object.freeze(nextApplied),
    recordedYieldEvents: Object.freeze(recordedYieldEvents),
    telemetryWarnings: Object.freeze(telemetryWarnings),
  });
}
