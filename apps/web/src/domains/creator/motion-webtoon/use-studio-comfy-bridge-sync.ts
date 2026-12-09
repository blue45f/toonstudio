import { useEffect, useState } from "react";

import type { BalloonSafeZoneMaskLayout } from "../ai/studio-comfy-balloon-safezone-mask";
import { subscribeComfyRecipeRestoreRequest } from "../ai/studio-conti-layered-roundtrip-bridge";
import {
  clearStagedStudioComfyFaceSheet,
  clearStagedStudioComfyLineartGuide,
  readStagedStudioComfyFaceSheet,
  readStagedStudioComfyLineartGuide,
  subscribeStudioComfyFaceSheet,
  subscribeStudioComfyLineartGuide,
  type StudioComfyFaceSheetPacket,
  type StudioComfyLineartGuidePacket,
} from "../ai/studio-comfy-lineart-guide-bridge";
import {
  uploadLiveComfyInputImage,
  type ScenarioComfyUploadSource,
  type ScenarioEndpointProbeState,
  type ScenarioRuntimeConfig,
  type ScenarioRuntimeRole,
} from "./scenario-runtime-endpoint-client";

interface UseStudioComfyBridgeSyncParams {
  readonly actorId: string | null;
  readonly comfyUiUrl: string;
  readonly comfyToken: string;
  readonly run: (
    label: string,
    work: (controller: AbortController) => Promise<void>
  ) => Promise<void>;
  readonly valid: (controller: AbortController) => boolean;
  readonly updateConfig: (update: (previous: ScenarioRuntimeConfig) => ScenarioRuntimeConfig, current?: () => boolean) => Promise<boolean>;
  readonly setProbes: React.Dispatch<
    React.SetStateAction<{
      comfyui: ScenarioEndpointProbeState;
      llm: ScenarioEndpointProbeState;
      t2v: ScenarioEndpointProbeState;
    }>
  >;
  readonly setMessage: (msg: string) => void;
}

export interface StudioComfyBridgeSyncController {
  readonly stagedGuide: StudioComfyLineartGuidePacket | null;
  readonly stagedFace: StudioComfyFaceSheetPacket | null;
  readonly activeGuideSafeZoneLayout: BalloonSafeZoneMaskLayout;
  readonly uploadComfyInput: (
    slot: "guide" | "face",
    source: ScenarioComfyUploadSource,
    opts?: {
      readonly activateTemplate?: "controlnet" | "faceid";
      readonly clearBridge?: boolean;
      readonly balloonSafeZoneLayout?: BalloonSafeZoneMaskLayout;
    }
  ) => void;
  readonly applyStagedGuide: () => void;
  readonly dismissStagedGuide: () => void;
  readonly applyStagedFace: () => void;
  readonly dismissStagedFace: () => void;
  readonly applyHybridBundle: () => void;
}

export function useStudioComfyBridgeSync(
  params: UseStudioComfyBridgeSyncParams
): StudioComfyBridgeSyncController {
  const {
    actorId,
    comfyUiUrl,
    comfyToken,
    run,
    valid,
    updateConfig,
    setProbes,
    setMessage,
  } = params;

  const [stagedGuide, setStagedGuide] = useState(() =>
    readStagedStudioComfyLineartGuide(actorId)
  );
  const [stagedFace, setStagedFace] = useState(() =>
    readStagedStudioComfyFaceSheet(actorId)
  );
  const [appliedSafeZoneLayout, setAppliedSafeZoneLayout] =
    useState<BalloonSafeZoneMaskLayout>("none");

  useEffect(
    () => subscribeStudioComfyLineartGuide(actorId, setStagedGuide),
    [actorId]
  );
  useEffect(
    () => subscribeStudioComfyFaceSheet(actorId, setStagedFace),
    [actorId]
  );
  useEffect(
    () =>
      subscribeComfyRecipeRestoreRequest(actorId, (recipe) => {
        void run("이전 ComfyUI 설정 복원", async (controller) => {
        const saved = await updateConfig((prev) => {
          const next: ScenarioRuntimeConfig = {
            ...prev,
            comfyTemplateId: recipe.templateId,
            comfyCheckpoint: recipe.checkpointName,
            comfyControlNetModel: recipe.controlNetName,
            comfyGuideImageName: recipe.guideImageName,
            comfyFaceRefImageName: recipe.faceReferenceImageName,
            comfyWanUnetModel: recipe.wanUnetName,
          };
          return next;
        }, () => valid(controller));
        if (!valid(controller)) return;
        if (!saved && actorId !== null) throw new Error("레시피 설정을 기기에 저장하지 못했어요. 현재 입력은 보존했어요.");
        setMessage(
          `2D 레이어 박제 레시피(${recipe.templateId} · 시드 #${recipe.seed} · 해시 ${recipe.imageContentHash.slice(0, 8)})로 ComfyUI 설정을 복원했어요.`
        );
        });
      }),
    [actorId, updateConfig, run, valid, setMessage]
  );

  const registerUploadedNames = (names: readonly string[]): void => {
    setProbes((prev: Record<ScenarioRuntimeRole, ScenarioEndpointProbeState>) => {
      const existing = prev.comfyui.inputImages ?? [];
      const merged = [
        ...names,
        ...existing.filter((item) => !names.includes(item)),
      ].slice(0, 30);
      return {
        comfyui: { ...prev.comfyui, inputImages: merged },
        llm: prev.llm,
        t2v: prev.t2v,
      };
    });
  };

  const uploadComfyInput = (
    slot: "guide" | "face",
    source: ScenarioComfyUploadSource,
    opts?: {
      readonly activateTemplate?: "controlnet" | "faceid";
      readonly clearBridge?: boolean;
      readonly balloonSafeZoneLayout?: BalloonSafeZoneMaskLayout;
    }
  ): void => {
    void run("ComfyUI 입력 이미지 업로드", async (controller) => {
      const result = await uploadLiveComfyInputImage({
        comfyUiUrl,
        bearerToken: comfyToken,
        source,
        signal: controller.signal,
      });
      if (!valid(controller)) return;
      if (!result.ok) throw new Error(result.reasonKo);

      const saved = await updateConfig((prev) => {
        let nextTemplate = prev.comfyTemplateId;
        if (opts?.activateTemplate === "controlnet") {
          nextTemplate =
            prev.comfyTemplateId === "ipadapter-faceid" ||
            prev.comfyTemplateId === "controlnet-ipadapter-hybrid" ||
            Boolean(prev.comfyFaceRefImageName)
              ? "controlnet-ipadapter-hybrid"
              : "controlnet-lineart";
        } else if (opts?.activateTemplate === "faceid") {
          nextTemplate =
            prev.comfyTemplateId === "controlnet-lineart" ||
            prev.comfyTemplateId === "controlnet-ipadapter-hybrid" ||
            Boolean(prev.comfyGuideImageName)
              ? "controlnet-ipadapter-hybrid"
              : "ipadapter-faceid";
        }
        const next =
          slot === "guide"
            ? {
                ...prev,
                comfyTemplateId: nextTemplate,
                comfyGuideImageName: result.savedName,
              }
            : {
                ...prev,
                comfyTemplateId: nextTemplate,
                comfyFaceRefImageName: result.savedName,
              };
        return next;
      }, () => valid(controller));
      if (!valid(controller)) return;
      if (!saved && actorId !== null) throw new Error("입력 이미지는 업로드했지만 연결 설정을 기기에 저장하지 못했어요. 현재 입력은 보존했어요.");
      registerUploadedNames([result.savedName]);
      if (slot === "guide") {
        setAppliedSafeZoneLayout(opts?.balloonSafeZoneLayout ?? "none");
      }

      if (opts?.clearBridge) {
        if (slot === "guide") {
          clearStagedStudioComfyLineartGuide(actorId);
          setStagedGuide(null);
        } else {
          clearStagedStudioComfyFaceSheet(actorId);
          setStagedFace(null);
        }
      }
      setMessage(
        `ComfyUI 서버 input에 "${result.savedName}"(${result.width}×${result.height}) 이미지를 업로드하고 LoadImage 파일명에 자동 반영했어요.`
      );
    });
  };

  const applyHybridBundle = (): void => {
    if (!stagedGuide || !stagedFace) return;
    const guidePacket = stagedGuide;
    const facePacket = stagedFace;
    void run("ComfyUI 선화·얼굴 복합 업로드", async (controller) => {
      const guideRes = await uploadLiveComfyInputImage({
        comfyUiUrl,
        bearerToken: comfyToken,
        source: {
          kind: "data-url",
          dataUrl: guidePacket.dataUrl,
          suggestedFileName: guidePacket.suggestedFileName,
        },
        signal: controller.signal,
      });
      if (!valid(controller)) return;
      if (!guideRes.ok) throw new Error(guideRes.reasonKo);

      const faceRes = await uploadLiveComfyInputImage({
        comfyUiUrl,
        bearerToken: comfyToken,
        source: {
          kind: "data-url",
          dataUrl: facePacket.dataUrl,
          suggestedFileName: facePacket.suggestedFileName,
        },
        signal: controller.signal,
      });
      if (!valid(controller)) return;
      if (!faceRes.ok) throw new Error(faceRes.reasonKo);

      const saved = await updateConfig((prev) => {
        const next: ScenarioRuntimeConfig = {
          ...prev,
          comfyTemplateId: "controlnet-ipadapter-hybrid",
          comfyGuideImageName: guideRes.savedName,
          comfyFaceRefImageName: faceRes.savedName,
        };
        return next;
      }, () => valid(controller));
      if (!valid(controller)) return;
      if (!saved && actorId !== null) throw new Error("이미지는 업로드했지만 복합 설정을 기기에 저장하지 못했어요. 현재 입력은 보존했어요.");
      registerUploadedNames([guideRes.savedName, faceRes.savedName]);
      setAppliedSafeZoneLayout(guidePacket.balloonSafeZoneLayout ?? "none");
      clearStagedStudioComfyLineartGuide(actorId);
      clearStagedStudioComfyFaceSheet(actorId);
      setStagedGuide(null);
      setStagedFace(null);
      setMessage(
        `선화 가이드("${guideRes.savedName}")와 캐릭터 시트("${faceRes.savedName}")를 동시에 업로드하고 ControlNet + IPAdapter FaceID 복합 고정으로 전환했어요.`
      );
    });
  };

  return {
    stagedGuide,
    stagedFace,
    activeGuideSafeZoneLayout:
      stagedGuide?.balloonSafeZoneLayout ?? appliedSafeZoneLayout,
    uploadComfyInput,
    applyStagedGuide: () => {
      if (!stagedGuide) return;
      uploadComfyInput(
        "guide",
        {
          kind: "data-url",
          dataUrl: stagedGuide.dataUrl,
          suggestedFileName: stagedGuide.suggestedFileName,
        },
        {
          activateTemplate: "controlnet",
          clearBridge: true,
          balloonSafeZoneLayout: stagedGuide.balloonSafeZoneLayout,
        }
      );
    },
    dismissStagedGuide: () => {
      clearStagedStudioComfyLineartGuide(actorId);
      setStagedGuide(null);
    },
    applyStagedFace: () => {
      if (!stagedFace) return;
      uploadComfyInput(
        "face",
        {
          kind: "data-url",
          dataUrl: stagedFace.dataUrl,
          suggestedFileName: stagedFace.suggestedFileName,
        },
        { activateTemplate: "faceid", clearBridge: true }
      );
    },
    dismissStagedFace: () => {
      clearStagedStudioComfyFaceSheet(actorId);
      setStagedFace(null);
    },
    applyHybridBundle,
  };
}
