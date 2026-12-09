import type { ScenarioNodeGraphDocument } from "@toonstudio/contracts/scenario-node-pipeline";
import { useMemo, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";

import type { BalloonSafeZoneMaskLayout } from "../ai/studio-comfy-balloon-safezone-mask";
import {
  roundtripStageLabelKo,
  stageContiForLayeredStage,
  type ComfyProvenanceRecipeInput,
  type ContiRoundtripTargetStage,
} from "../ai/studio-conti-layered-roundtrip-bridge";

import {
  executeLiveComfyContiRender,
  type ScenarioRuntimeConfig,
} from "./scenario-runtime-endpoint-client";
import { scenarioCutInputFingerprint } from "./scenario-runtime-identity";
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
  readonly buildWorkflowForCut: (cutId: string) => string;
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

export function useScenarioComfyBatchQueue(
  params: UseScenarioComfyBatchQueueParams,
): ScenarioComfyBatchQueueController {
  const [batchProgress, setBatchProgress] = useState<{
    readonly current: number;
    readonly total: number;
    readonly sceneNumber: number;
  } | null>(null);

  const unrenderedSceneCount = useMemo(() => {
    let count = 0;
    for (const scene of params.graph.scenes) {
      const cut = scene.cuts[0];
      if (!cut) continue;
      const expectedFp = scenarioCutInputFingerprint(params.graph, scene, cut);
      const rendered = params.appliedImages.current[cut.id];
      if (!params.images[cut.id] || rendered?.sceneFingerprint !== expectedFp) {
        count += 1;
      }
    }
    return count;
  }, [params.graph, params.images, params.appliedImages]);

  const runBatchComfyScenes = (): void => {
    void params.run("ComfyUI 다중 씬 배치 렌더링", async (controller) => {
      const scenesWithCuts = params.graph.scenes.filter((sc) =>
        Boolean(sc.cuts[0]),
      );
      if (scenesWithCuts.length === 0) {
        throw new Error("배치 렌더링할 콘티 컷이 없어요.");
      }

      const pendingOnly = scenesWithCuts.filter((scene) => {
        const cut = scene.cuts[0]!;
        const fp = scenarioCutInputFingerprint(params.graph, scene, cut);
        return (
          !params.images[cut.id] ||
          params.appliedImages.current[cut.id]?.sceneFingerprint !== fp
        );
      });
      const targetScenes =
        pendingOnly.length > 0 ? pendingOnly : scenesWithCuts;

      let completedCount = 0;
      let skippedStaleCount = 0;

      try {
        for (let index = 0; index < targetScenes.length; index += 1) {
          if (!params.valid(controller)) break;
          const scene = targetScenes[index]!;
          const cut = scene.cuts[0]!;
          setBatchProgress({
            current: index + 1,
            total: targetScenes.length,
            sceneNumber: scene.sceneNumber,
          });

          const startedAtMs = Date.now();
          const initialFingerprint = scenarioCutInputFingerprint(
            params.graph,
            scene,
            cut,
          );
          const workflowJson = params.buildWorkflowForCut(cut.id);
          const recipe: ComfyProvenanceRecipeInput = {
            templateId: params.config.comfyTemplateId,
            workflowJson,
            checkpointName: params.config.comfyCheckpoint,
            controlNetName: params.config.comfyControlNetModel,
            guideImageName: params.config.comfyGuideImageName,
            faceReferenceImageName: params.config.comfyFaceRefImageName,
            wanUnetName: params.config.comfyWanUnetModel,
            promptFingerprint: initialFingerprint,
          };

          const result = await executeLiveComfyContiRender({
            comfyUiUrl: params.config.comfyUiUrl,
            bearerToken: params.comfyToken,
            workflowJson,
            checkpointOverride: params.config.comfyCheckpoint,
            wanUnetOverride: params.config.comfyWanUnetModel,
            signal: controller.signal,
          });

          if (!params.valid(controller)) break;
          if (!result.ok) {
            recordScenarioRuntimeYieldEvent({
              actorId: params.actorId,
              projectId: params.graph.projectId,
              kind: "comfy-conti",
              sceneNumber: scene.sceneNumber,
              targetId: cut.id,
              durationMs: Date.now() - startedAtMs,
              adopted: false,
              failed: true,
              templateId: params.config.comfyTemplateId,
              balloonSafeZoneLayout: params.activeSafeZoneLayout,
            });
            throw new Error(`씬 #${scene.sceneNumber}: ${result.reasonKo}`);
          }

          if (result.status !== "complete") {
            continue;
          }

          const latestGraph = params.currentGraphRef.current.graph;
          const freshScene = latestGraph.scenes.find((s) => s.id === scene.id);
          const freshCut = freshScene?.cuts.find((c) => c.id === cut.id);
          const isStale =
            latestGraph.projectId !== params.graph.projectId ||
            !freshScene ||
            !freshCut ||
            scenarioCutInputFingerprint(latestGraph, freshScene, freshCut) !==
              initialFingerprint;

          if (isStale) {
            skippedStaleCount += 1;
            recordScenarioRuntimeYieldEvent({
              actorId: params.actorId,
              projectId: params.graph.projectId,
              kind: "comfy-conti",
              sceneNumber: scene.sceneNumber,
              targetId: cut.id,
              durationMs: Date.now() - startedAtMs,
              adopted: false,
              templateId: params.config.comfyTemplateId,
              balloonSafeZoneLayout: params.activeSafeZoneLayout,
            });
          } else {
            const nextApplied = {
              ...params.appliedImages.current,
              [cut.id]: {
                dataUrl: result.imageDataUrl,
                sceneFingerprint: initialFingerprint,
                recipe,
              },
            };
            params.appliedImages.current = nextApplied;
            params.currentGraphRef.current.onImages(
              latestGraph.projectId,
              nextApplied,
            );
            params.setImages((prev) => ({
              ...prev,
              [cut.id]: result.imageDataUrl,
            }));
            completedCount += 1;
            recordScenarioRuntimeYieldEvent({
              actorId: params.actorId,
              projectId: latestGraph.projectId,
              kind: "comfy-conti",
              sceneNumber: scene.sceneNumber,
              targetId: cut.id,
              durationMs: Date.now() - startedAtMs,
              adopted: true,
              templateId: params.config.comfyTemplateId,
              balloonSafeZoneLayout: params.activeSafeZoneLayout,
            });
          }
        }

        if (params.valid(controller)) {
          if (completedCount > 0) {
            params.currentGraphRef.current.onApplied?.("conti");
          }
          params.setMessage(
            `다중 씬 배치 렌더링 완료: ${completedCount}/${targetScenes.length}컷 적용${
              skippedStaleCount > 0
                ? ` (원고 변경 ${skippedStaleCount}컷 덮어쓰기 보호)`
                : ""
            }.`,
          );
        }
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
      recordScenarioRuntimeYieldEvent({
        actorId: params.actorId,
        projectId: params.graph.projectId,
        kind: "layered-roundtrip",
        sceneNumber: matchedScene?.sceneNumber ?? params.selectedSceneNumber,
        targetId: cutId,
        adopted: true,
        templateId:
          staged.recipeSnapshot?.templateId ?? params.config.comfyTemplateId,
        roundtripTargetStage: targetStage,
      });
      params.setMessage(
        `"${staged.labelKo}" 이미지를 2D 레이어 작화대(${roundtripStageLabelKo(targetStage)})로 역전송했어요.`,
      );
    } catch (cause) {
      params.setError(
        cause instanceof Error
          ? cause.message
          : "2D 레이어 작화대로 역전송하지 못했어요.",
      );
    }
  };

  return {
    unrenderedSceneCount,
    batchProgressLabelKo: batchProgress
      ? `배치 진행 중: ${batchProgress.current}/${batchProgress.total}씬 (씬 #${batchProgress.sceneNumber})`
      : null,
    runBatchComfyScenes,
    sendShelfImageToLayeredStage,
  };
}
