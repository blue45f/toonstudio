import { useEffect, useRef, useState } from "react";
import { DEFAULT_TONE_STYLE_PROFILES, exportComfyUiContiWorkflowJson, type ScenarioNodeGraphDocument, type ToneStyleProfile } from "@toonstudio/contracts/scenario-node-pipeline";

import { stageContiForLayeredStage, type ComfyProvenanceRecipeInput, type ContiRoundtripTargetStage } from "../ai/studio-conti-layered-roundtrip-bridge";
import { ScenarioDeviceScopeChangedError, useScenarioDeviceScope, type ScenarioDeviceGuard } from "./scenario-device-store";
import { importLegacyScenarioToneProfiles, loadSavedToneProfiles } from "./scenario-node-storage";
import { loadSavedScenarioRuntimeConfig } from "./scenario-runtime-endpoint-client";
import { recordScenarioRuntimeYieldEvent } from "./scenario-runtime-yield-telemetry";

export function useScenarioWorkbenchDevice(actorId: string | null, graph: ScenarioNodeGraphDocument) {
  const { epoch: deviceEpoch, capture: captureDeviceScope } = useScenarioDeviceScope(actorId);
  const latestGraph = useRef(graph);
  latestGraph.current = graph;
  const [toneProfiles, setToneProfiles] = useState<readonly ToneStyleProfile[]>(DEFAULT_TONE_STYLE_PROFILES);
  const [ready, setReady] = useState(actorId === null);
  const [error, setError] = useState("");
  useEffect(() => {
    const current = captureDeviceScope();
    let active = true;
    const valid = () => active && current();
    setReady(actorId === null); setError("");
    if (!actorId) { setToneProfiles(DEFAULT_TONE_STYLE_PROFILES); return; }
    void loadSavedToneProfiles(actorId, valid).then((profiles) => {
      if (valid()) setToneProfiles(profiles);
    }).catch(() => {
      if (valid()) setError("저장한 문체를 읽지 못했어요. 기존 원문은 보존했고 현재 화면에는 기본 문체를 표시해요.");
    }).finally(() => { if (valid()) setReady(true); });
    return () => { active = false; };
  }, [actorId, deviceEpoch, captureDeviceScope]);

  const capture = (): ScenarioDeviceGuard => {
    const current = captureDeviceScope();
    return () => current() && latestGraph.current === graph;
  };
  async function importLegacyProfiles(current: ScenarioDeviceGuard): Promise<void> {
    if (!ready || !current()) return;
    if (!await importLegacyScenarioToneProfiles(actorId, current)) throw new Error("이미 기기에 저장된 문체가 있거나 가져올 이전 문체가 없어요.");
    const profiles = await loadSavedToneProfiles(actorId, current);
    if (current()) { setToneProfiles(profiles); setError(""); }
  }
  return { toneProfiles, setToneProfiles, ready, error, capture, importLegacyProfiles };
}

export async function prepareScenarioComfyExport(actorId: string | null, graph: ScenarioNodeGraphDocument, current: ScenarioDeviceGuard) {
  const saved = await loadSavedScenarioRuntimeConfig(actorId, current);
  if (!current()) throw new ScenarioDeviceScopeChangedError();
  const json = exportComfyUiContiWorkflowJson(graph, undefined, {
    templateId: saved.comfyTemplateId, checkpointName: saved.comfyCheckpoint || undefined,
    controlNetName: saved.comfyControlNetModel || undefined, guideImageName: saved.comfyGuideImageName || undefined,
    faceReferenceImageName: saved.comfyFaceRefImageName || undefined, wanUnetName: saved.comfyWanUnetModel || undefined,
  });
  return { json, templateId: saved.comfyTemplateId };
}

export async function stageScenarioContiWithSavedRecipe(input: {
  readonly actorId: string | null; readonly graph: ScenarioNodeGraphDocument; readonly sceneNumber: number;
  readonly cutId: string; readonly dataUrl: string; readonly stage: ContiRoundtripTargetStage;
  readonly recipe?: ComfyProvenanceRecipeInput; readonly current: ScenarioDeviceGuard;
}) {
  const saved = await loadSavedScenarioRuntimeConfig(input.actorId, input.current);
  if (!input.current()) throw new ScenarioDeviceScopeChangedError();
  const workflowJson = exportComfyUiContiWorkflowJson(input.graph, input.cutId, {
    templateId: saved.comfyTemplateId, checkpointName: saved.comfyCheckpoint || undefined,
    controlNetName: saved.comfyControlNetModel || undefined, guideImageName: saved.comfyGuideImageName || undefined,
    faceReferenceImageName: saved.comfyFaceRefImageName || undefined, wanUnetName: saved.comfyWanUnetModel || undefined,
  });
  const staged = stageContiForLayeredStage({
    actorId: input.actorId, targetStage: input.stage, projectTitle: input.graph.title, sceneNumber: input.sceneNumber,
    cutId: input.cutId, dataUrl: input.dataUrl, recipe: input.recipe ?? {
      templateId: saved.comfyTemplateId, workflowJson, checkpointName: saved.comfyCheckpoint,
      controlNetName: saved.comfyControlNetModel, guideImageName: saved.comfyGuideImageName,
      faceReferenceImageName: saved.comfyFaceRefImageName, wanUnetName: saved.comfyWanUnetModel,
    },
  });
  let recorded: boolean;
  try {
    await recordScenarioRuntimeYieldEvent({ actorId: input.actorId, projectId: input.graph.projectId, kind: "layered-roundtrip",
      sceneNumber: input.sceneNumber, targetId: input.cutId, adopted: true,
      templateId: staged.recipeSnapshot?.templateId ?? saved.comfyTemplateId, roundtripTargetStage: input.stage }, input.current);
    recorded = true;
  } catch { recorded = false; }
  if (!input.current()) throw new ScenarioDeviceScopeChangedError();
  return { staged, recorded };
}
