import type {
  ComfyWorkflowTemplateId,
  ScenarioNodeGraphDocument,
} from "@toonstudio/contracts/scenario-node-pipeline";
import {
  useMemo,
  useState,
  type Dispatch,
  type MutableRefObject,
  type SetStateAction,
} from "react";

import type { BalloonSafeZoneMaskLayout } from "../ai/studio-comfy-balloon-safezone-mask";
import {
  buildComfyProvenanceRecipeSnapshot,
  decodeContiRoundtripDataUrl,
  roundtripStageLabelKo,
  stageContiForLayeredStage,
  type ComfyProvenanceRecipeInput,
  type ContiRoundtripTargetStage,
} from "../ai/studio-conti-layered-roundtrip-bridge";

import {
  planScenarioComfyBatchTargets,
  runScenarioComfyBatchQueue,
  type AppliedScenarioCutImageMap,
} from "./scenario-comfy-batch-queue";
import {
  executeLiveComfyContiRender,
  type ScenarioRuntimeConfig,
} from "./scenario-runtime-endpoint-client";
import { recordScenarioRuntimeYieldEvent } from "./scenario-runtime-yield-telemetry";
import type { ScenarioRenderedImage } from "./ScenarioRuntimeWorkbench";

export interface UseScenarioComfyBatchQueueParams {
  readonly actorId: string | null;
  readonly graph: ScenarioNodeGraphDocument;
  readonly selectedSceneNumber: number;
  readonly config: ScenarioRuntimeConfig;
  readonly comfyToken: string;
  readonly activeSafeZoneLayout: BalloonSafeZoneMaskLayout;
  readonly images: Readonly<Record<string, string>>;
  readonly setImages: Dispatch<SetStateAction<Record<string, string>>>;
  readonly appliedImages: MutableRefObject<
    Record<string, ScenarioRenderedImage>
  >;
  readonly currentGraphRef: {
    readonly current: {
      readonly graph: ScenarioNodeGraphDocument;
      readonly onImages: (
        projectId: string,
        images: Readonly<Record<string, ScenarioRenderedImage>>,
      ) => void;
      readonly onApplied?: (tab: "writer" | "conti" | "director") => void;
    };
  };
  readonly buildWorkflowForCut: (
    cutId: string,
    templateOverride?: ComfyWorkflowTemplateId,
  ) => string;
  readonly run: (
    label: string,
    work: (controller: AbortController) => Promise<void>,
  ) => Promise<void>;
  readonly valid: (controller: AbortController) => boolean;
  readonly setMessage: (msg: string) => void;
  readonly setError: (err: string) => void;
}

export interface ScenarioComfyBatchQueueController {
  readonly unrenderedSceneCount: number;
  readonly batchProgressLabelKo: string | null;
  readonly runBatchComfyScenes: () => void;
  readonly sendShelfImageToLayeredStage: (
    cutId: string,
    dataUrl: string,
    targetStage: ContiRoundtripTargetStage,
  ) => void;
}

function buildPureAppliedView(
  images: Readonly<Record<string, string>>,
  fingerprints: Readonly<Record<string, string>>,
): AppliedScenarioCutImageMap {
  const out: Record<
    string,
    { readonly dataUrl: string; readonly sceneFingerprint: string }
  > = {};
  for (const [cutId, dataUrl] of Object.entries(images)) {
    const fp = fingerprints[cutId];
    if (dataUrl && fp) {
      out[cutId] = {
        dataUrl,
        sceneFingerprint: fp,
      };
    }
  }
  return out;
}

function buildImperativeAppliedView(
  images: Readonly<Record<string, string>>,
  applied: Readonly<Record<string, ScenarioRenderedImage>>,
): AppliedScenarioCutImageMap {
  const out: Record<
    string,
    { readonly dataUrl: string; readonly sceneFingerprint: string }
  > = {};
  for (const [cutId, dataUrl] of Object.entries(images)) {
    const entry = applied[cutId];
    if (entry && dataUrl) {
      out[cutId] = {
        dataUrl,
        sceneFingerprint: entry.sceneFingerprint,
      };
    }
  }
  return out;
}

export function useScenarioComfyBatchQueue(
  params: UseScenarioComfyBatchQueueParams,
): ScenarioComfyBatchQueueController {
  const [batchProgress, setBatchProgress] = useState<{
    readonly current: number;
    readonly total: number;
    readonly sceneNumber: number;
    readonly templateId: ComfyWorkflowTemplateId;
  } | null>(null);
  const [renderedFingerprints, setRenderedFingerprints] = useState<
    Readonly<Record<string, string>>
  >({});

  const plannedPendingTargets = useMemo(
    () =>
      planScenarioComfyBatchTargets({
        graph: params.graph,
        appliedImages: buildPureAppliedView(
          params.images,
          renderedFingerprints,
        ),
        defaultTemplateId: params.config.comfyTemplateId,
      }),
    [
      params.graph,
      params.images,
      renderedFingerprints,
      params.config.comfyTemplateId,
    ],
  );

  const unrenderedSceneCount = useMemo(
    () => new Set(plannedPendingTargets.map((item) => item.sceneNumber)).size,
    [plannedPendingTargets],
  );

  const runBatchComfyScenes = (): void => {
    void params.run("ComfyUI 다중 씬 배치 렌더링", async (controller) => {
      const scenesWithCuts = params.graph.scenes.filter((sc) =>
        Boolean(sc.cuts[0]),
      );
      if (scenesWithCuts.length === 0) {
        throw new Error("배치 렌더링할 콘티 컷이 없어요.");
      }

      const appliedSnapshot = buildImperativeAppliedView(
        params.images,
        params.appliedImages.current,
      );
      const pendingTargets = planScenarioComfyBatchTargets({
        graph: params.graph,
        appliedImages: appliedSnapshot,
        defaultTemplateId: params.config.comfyTemplateId,
      });
      const forceAll = pendingTargets.length === 0;

      try {
        const batchResult = await runScenarioComfyBatchQueue({
          graph: params.graph,
          getLatestGraph: () => params.currentGraphRef.current.graph,
          appliedImages: appliedSnapshot,
          defaultTemplateId: params.config.comfyTemplateId,
          forceAll,
          actorId: params.actorId,
          signal: controller.signal,
          current: () => params.valid(controller),
          onProgress: (update) => {
            if (update.phase === "starting" && params.valid(controller)) {
              setBatchProgress({
                current: update.currentIndex + 1,
                total: update.totalTargets,
                sceneNumber: update.target.sceneNumber,
                templateId: update.target.templateId,
              });
            }
          },
          onCutAdopted: (cutId, entry) => {
            if (!params.valid(controller)) return;
            const latestGraph = params.currentGraphRef.current.graph;
            const nextApplied = {
              ...params.appliedImages.current,
              [cutId]: {
                dataUrl: entry.dataUrl,
                sceneFingerprint: entry.sceneFingerprint,
                ...(entry.recipe ? { recipe: entry.recipe } : {}),
              },
            };
            params.appliedImages.current = nextApplied;
            params.currentGraphRef.current.onImages(
              latestGraph.projectId,
              nextApplied,
            );
            params.setImages((prev) => ({
              ...prev,
              [cutId]: entry.dataUrl,
            }));
            setRenderedFingerprints((prev) => ({
              ...prev,
              [cutId]: entry.sceneFingerprint,
            }));
          },
          renderCut: async ({ target, signal }) => {
            const workflowJson = params.buildWorkflowForCut(
              target.cutId,
              target.templateId,
            );
            const recipeInput: ComfyProvenanceRecipeInput = {
              templateId: target.templateId,
              workflowJson,
              checkpointName: params.config.comfyCheckpoint,
              controlNetName: params.config.comfyControlNetModel,
              guideImageName: params.config.comfyGuideImageName,
              faceReferenceImageName: params.config.comfyFaceRefImageName,
              wanUnetName: params.config.comfyWanUnetModel,
              promptFingerprint: target.fingerprintAtStart,
            };
            const result = await executeLiveComfyContiRender({
              comfyUiUrl: params.config.comfyUiUrl,
              bearerToken: params.comfyToken,
              workflowJson,
              checkpointOverride: params.config.comfyCheckpoint,
              wanUnetOverride: params.config.comfyWanUnetModel,
              signal,
            });
            if (!result.ok) {
              throw new Error(result.reasonKo);
            }
            if (result.status !== "complete") {
              throw new Error(
                "배치 큐에서는 즉시 완료되는 정지 콘티 템플릿을 사용해 주세요.",
              );
            }
            const pngBytes = decodeContiRoundtripDataUrl(result.imageDataUrl);
            return {
              imageDataUrl: result.imageDataUrl,
              recipe: buildComfyProvenanceRecipeSnapshot(recipeInput, pngBytes),
            };
          },
        });

        if (!params.valid(controller)) return;
        const firstFailure = batchResult.failedCuts[0];
        if (firstFailure && batchResult.completedCutIds.length === 0) {
          throw new Error(
            `씬 #${firstFailure.sceneNumber}: ${firstFailure.errorMessageKo}`,
          );
        }
        if (batchResult.completedCutIds.length > 0) {
          params.currentGraphRef.current.onApplied?.("conti");
        }
        const skippedCount = batchResult.skippedMutatedCutIds.length;
        if (batchResult.telemetryWarnings.length) params.setError(batchResult.telemetryWarnings[0] ?? "제작 기록을 저장하지 못했어요.");
        params.setMessage(
          `다중 씬 배치 렌더링 완료: ${batchResult.completedCutIds.length}/${batchResult.plannedCount}컷 적용${
            skippedCount > 0
              ? ` (원고 변경 ${skippedCount}컷 덮어쓰기 보호)`
              : ""
          }.`,
        );
      } finally {
        setBatchProgress(null);
      }
    });
  };

  const sendShelfImageToLayeredStage = (
    cutId: string,
    dataUrl: string,
    targetStage: ContiRoundtripTargetStage,
  ): void => {
    void params.run("2D 작화대 전달 기록", async (controller) => {
    params.setError("");
    try {
      const matchedScene = params.graph.scenes.find((s) =>
        s.cuts.some((c) => c.id === cutId),
      );
      const fallbackRecipe: ComfyProvenanceRecipeInput = {
        templateId: params.config.comfyTemplateId,
        workflowJson: params.buildWorkflowForCut(cutId),
        checkpointName: params.config.comfyCheckpoint,
        controlNetName: params.config.comfyControlNetModel,
        guideImageName: params.config.comfyGuideImageName,
        faceReferenceImageName: params.config.comfyFaceRefImageName,
        wanUnetName: params.config.comfyWanUnetModel,
      };
      const staged = stageContiForLayeredStage({
        actorId: params.actorId,
        targetStage,
        projectTitle: params.graph.title,
        sceneNumber: matchedScene?.sceneNumber ?? params.selectedSceneNumber,
        cutId,
        dataUrl,
        recipe: params.appliedImages.current[cutId]?.recipe ?? fallbackRecipe,
      });
      await recordScenarioRuntimeYieldEvent({
        actorId: params.actorId,
        projectId: params.graph.projectId,
        kind: "layered-roundtrip",
        sceneNumber: matchedScene?.sceneNumber ?? params.selectedSceneNumber,
        targetId: cutId,
        adopted: true,
        templateId:
          staged.recipeSnapshot?.templateId ?? params.config.comfyTemplateId,
        roundtripTargetStage: targetStage,
      }, () => params.valid(controller));
      if (!params.valid(controller)) return;
      params.setMessage(
        `"${staged.labelKo}" 이미지를 2D 레이어 작화대(${roundtripStageLabelKo(targetStage)})로 역전송했어요.`,
      );
    } catch (cause) {
      if (!params.valid(controller)) return;
      params.setError(
        cause instanceof Error
          ? cause.message
          : "2D 레이어 작화대로 역전송하지 못했어요.",
      );
    }
    });
  };

  return {
    unrenderedSceneCount,
    batchProgressLabelKo: batchProgress
      ? `배치 진행 중: ${batchProgress.current}/${batchProgress.total}씬 (씬 #${batchProgress.sceneNumber} · ${batchProgress.templateId})`
      : null,
    runBatchComfyScenes,
    sendShelfImageToLayeredStage,
  };
}
