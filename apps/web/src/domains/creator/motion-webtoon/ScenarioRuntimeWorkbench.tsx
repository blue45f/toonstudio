import {
  exportComfyUiContiWorkflowJson,
  type ComfyWorkflowTemplateId,
  type ScenarioNodeGraphDocument,
  type ToneStyleProfile,
} from "@toonstudio/contracts/scenario-node-pipeline";
import { useLayoutEffect, useRef, useState, type JSX } from "react";

import { useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import type { ComfyProvenanceRecipeInput } from "../ai/studio-conti-layered-roundtrip-bridge";
import {
  executeLiveComfyContiRender,
  executeLiveLlmCompletion,
  executeLiveT2vShotRender,
  probeScenarioEndpoint,
  type ScenarioEndpointProbeState,
  type ScenarioRuntimeConfig,
  type ScenarioRuntimeRole,
  type ScenarioRuntimeTokens,
} from "./scenario-runtime-endpoint-client";
import {
  scenarioCutInputFingerprint,
  scenarioSceneInputFingerprint,
  scenarioShotInputFingerprint,
} from "./scenario-runtime-identity";
import { ScenarioRuntimeBindingBar } from "./ScenarioRuntimeBindingBar";
import {
  ScenarioRuntimeMediaShelf,
  type ScenarioRuntimeVideoItem,
} from "./ScenarioRuntimeMediaShelf";
import { recordScenarioRuntimeYieldEvent, type RecordScenarioRuntimeYieldInput } from "./scenario-runtime-yield-telemetry";
import { useScenarioRuntimeConfig } from "./use-scenario-runtime-config";
import { ScenarioRuntimeYieldTelemetryPanel } from "./ScenarioRuntimeYieldTelemetryPanel";
import { useScenarioComfyBatchQueue } from "./use-scenario-comfy-batch-queue";
import { useStudioComfyBridgeSync } from "./use-studio-comfy-bridge-sync";

export interface ScenarioRenderedImage {
  readonly dataUrl: string;
  readonly sceneFingerprint: string;
  readonly recipe?: ComfyProvenanceRecipeInput;
}
export interface ScenarioRenderedVideo {
  readonly url: string;
  readonly sceneFingerprint: string;
}
interface Props {
  readonly actorId: string | null;
  readonly graph: ScenarioNodeGraphDocument;
  readonly selectedSceneNumber: number;
  readonly tone: ToneStyleProfile;
  readonly onEdit: (graph: ScenarioNodeGraphDocument) => boolean;
  readonly onImages: (
    projectId: string,
    images: Readonly<Record<string, ScenarioRenderedImage>>
  ) => void;
  readonly onVideos?: (
    projectId: string,
    videos: Readonly<Record<string, ScenarioRenderedVideo>>
  ) => void;
  readonly onApplied?: (tab: "writer" | "conti" | "director") => void;
}
interface ComfyReceipt {
  readonly projectId: string;
  readonly sceneId: string;
  readonly cutId: string;
  readonly shotKey: string | null;
  readonly sceneNumber: number;
  readonly templateId: ComfyWorkflowTemplateId;
  readonly safeZoneLayout: import("../ai/studio-comfy-balloon-safezone-mask").BalloonSafeZoneMaskLayout;
  readonly startedAtMs: number;
  readonly sceneFingerprint: string;
  readonly shotFingerprint: string | null;
  readonly baseUrl: string;
  readonly token: string;
  readonly workflowJson: string;
  readonly checkpoint: string;
  readonly wanUnet: string;
  readonly recipe: ComfyProvenanceRecipeInput;
  readonly promptId: string | null;
}
const initialProbe = (): ScenarioEndpointProbeState => ({
  status: "idle",
  latencyMs: null,
  models: [],
  messageKo: "아직 연결을 확인하지 않았어요.",
});

function downloadWorkflowJson(filename: string, content: string): void {
  const blob = new Blob([content], { type: "application/json;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ScenarioRuntimeWorkbench(props: Props): JSX.Element {
  const bt = useBilingual("ScenarioRuntimeWorkbench");
  const configPersistence = useScenarioRuntimeConfig(props.actorId);
  const { config, updateConfig } = configPersistence;
  const [tokens, setTokens] = useState<ScenarioRuntimeTokens>({
    comfyToken: "",
    llmToken: "",
    t2vToken: "",
  });
  const [probes, setProbes] = useState({
    comfyui: initialProbe(),
    llm: initialProbe(),
    t2v: initialProbe(),
  });
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [textResult, setTextResult] = useState("");
  const [videos, setVideos] = useState<readonly ScenarioRuntimeVideoItem[]>([]);
  const [images, setImages] = useState<Record<string, string>>({});
  const appliedImages = useRef<Record<string, ScenarioRenderedImage>>({});
  const appliedVideos = useRef<Readonly<Record<string, ScenarioRenderedVideo>>>(
    {}
  );
  const [receipt, setReceipt] = useState<ComfyReceipt | null>(null);
  const receiptRef = useRef<ComfyReceipt | null>(null);
  const current = useRef(props);
  current.current = props;
  const pending = useRef<AbortController | null>(null);
  const pendingScope = useRef<() => boolean>(() => false);
  const alive = useRef(true);
  const mediaUrls = useRef(new Set<string>());
  useLayoutEffect(() => {
    alive.current = true;
    setBusy(null); setTokens({ comfyToken: "", llmToken: "", t2vToken: "" });
    const urls = mediaUrls.current;
    return () => {
      alive.current = false;
      pending.current?.abort();
      pending.current = null;
      for (const url of urls) URL.revokeObjectURL(url);
      urls.clear();
    };
  }, [props.actorId, configPersistence.capture]);
  const valid = (controller: AbortController): boolean =>
    alive.current &&
    pendingScope.current() &&
    pending.current === controller &&
    !controller.signal.aborted;
  const remember = (next: ComfyReceipt | null): void => {
    receiptRef.current = next;
    setReceipt(next);
  };
  const run = async (
    label: string,
    work: (controller: AbortController) => Promise<void>
  ): Promise<void> => {
    if (pending.current || !configPersistence.ready) return;
    pendingScope.current = configPersistence.capture();
    if (!pendingScope.current()) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(label);
    setError("");
    setMessage("");
    try {
      await work(controller);
    } catch (cause) {
      if (valid(controller))
        setError(
          cause instanceof Error || cause instanceof DOMException
            ? cause.message
            : "생성 요청을 처리하지 못했어요."
        );
    } finally {
      if (alive.current && pending.current === controller) {
        pending.current = null;
        setBusy(null);
      }
    }
  };
  const cancel = (): void => {
    pending.current?.abort();
    pending.current = null;
    setBusy(null);
    setMessage(
      "브라우저 요청을 중단했어요. 이미 접수된 서버 작업은 계속될 수 있으며 ComfyUI는 같은 작업 번호로 다시 확인할 수 있어요."
    );
  };
  const changeConfig = (patch: Partial<ScenarioRuntimeConfig>): void => { void updateConfig(patch); };
  const noteYield = async (input: RecordScenarioRuntimeYieldInput, controller: AbortController): Promise<boolean> => {
    try { await recordScenarioRuntimeYieldEvent(input, () => valid(controller)); }
    catch { if (valid(controller)) setError("제작 기록을 기기에 저장하지 못했어요. 생성 결과와 현재 원고는 유지했어요."); }
    return valid(controller);
  };
  const buildCurrentTemplateWorkflow = (
    cutId?: string,
    templateOverride?: ComfyWorkflowTemplateId,
  ): string =>
    exportComfyUiContiWorkflowJson(props.graph, cutId, {
      templateId: templateOverride ?? config.comfyTemplateId,
      checkpointName: config.comfyCheckpoint || undefined,
      controlNetName: config.comfyControlNetModel || undefined,
      guideImageName: config.comfyGuideImageName || undefined,
      faceReferenceImageName: config.comfyFaceRefImageName || undefined,
      wanUnetName: config.comfyWanUnetModel || undefined,
    });
  const handleExportTemplateJson = (): void => {
    setError("");
    try {
      const scene = props.graph.scenes.find(
        (item) => item.sceneNumber === props.selectedSceneNumber
      );
      const cutId = scene?.cuts[0]?.id;
      const json = buildCurrentTemplateWorkflow(cutId);
      downloadWorkflowJson(
        `${props.graph.projectId}-${config.comfyTemplateId}.json`,
        json
      );
      setMessage(
        `${config.comfyTemplateId} 템플릿 ComfyUI 워크플로 JSON을 내보냈어요.`
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "ComfyUI 워크플로 JSON을 내보내지 못했어요."
      );
    }
  };
  const probe = async (
    role: ScenarioRuntimeRole,
    controller: AbortController
  ): Promise<void> => {
    if (!valid(controller)) return;
    const url =
      role === "comfyui"
        ? config.comfyUiUrl
        : role === "llm"
        ? config.llmBaseUrl
        : config.t2vBaseUrl;
    if (role === "llm" && !url.trim()) {
      if (valid(controller))
        setProbes((value) => ({
          ...value,
          llm: {
            ...initialProbe(),
            messageKo:
              "통합 AI 설정의 허용된 텍스트 경로를 사용해요. 연결 점검은 해당 설정에서 할 수 있어요.",
          },
        }));
      return;
    }
    setProbes((value) => ({
      ...value,
      [role]: { ...value[role], status: "checking" },
    }));
    const token =
      role === "comfyui"
        ? tokens.comfyToken
        : role === "llm"
        ? tokens.llmToken
        : tokens.t2vToken;
    const result = await probeScenarioEndpoint(
      role,
      url,
      token,
      undefined,
      controller.signal
    );
    if (valid(controller)) {
      setProbes((value) => ({ ...value, [role]: result }));
      const firstModel = result.models[0];
      const firstCn = result.controlNetModels?.[0];
      const firstWan = result.wanUnetModels?.[0];
      await updateConfig((value) => {
        let next = value;
        if (role === "comfyui") {
          if (firstModel && !next.comfyCheckpoint) {
            next = { ...next, comfyCheckpoint: firstModel };
          }
          if (firstCn && !next.comfyControlNetModel) {
            next = { ...next, comfyControlNetModel: firstCn };
          }
          if (firstWan && !next.comfyWanUnetModel) {
            next = { ...next, comfyWanUnetModel: firstWan };
          }
        } else if (role === "llm" && firstModel && !next.llmModel) {
          next = { ...next, llmModel: firstModel };
        }
        return next;
      }, () => valid(controller));
    }
  };
  const runLlm = (): void => {
    void run("LLM 본문 생성", async (controller) => {
      const scene = props.graph.scenes.find(
        (item) => item.sceneNumber === props.selectedSceneNumber
      );
      if (!scene) throw new Error("생성할 씬을 선택해 주세요.");
      const fingerprint = scenarioSceneInputFingerprint(props.graph, scene);
      const llmStartedAt = Date.now();
      const result = await executeLiveLlmCompletion({
        baseUrl: config.llmBaseUrl,
        model: config.llmModel,
        bearerToken: tokens.llmToken,
        signal: controller.signal,
        systemPrompt: `시나리오를 소설 비트로 작성한다. 대사와 사건을 보존한다. 문체 프로필: ${JSON.stringify(
          props.tone
        )}`,
        userPrompt: JSON.stringify({
          title: props.graph.title,
          worldSetting: props.graph.worldSetting,
          scene,
        }),
      });
      if (!valid(controller)) return;
      if (!result.ok) {
        if (!await noteYield({ actorId: props.actorId, projectId: props.graph.projectId, kind: "llm-beat", sceneNumber: scene.sceneNumber, targetId: scene.id, durationMs: Date.now() - llmStartedAt, adopted: false, failed: true }, controller)) return;
        throw new Error(result.reasonKo);
      }
      setTextResult(result.text);
      const graph = current.current.graph;
      if (
        graph.projectId !== props.graph.projectId ||
        (() => {
          const fresh = graph.scenes.find((item) => item.id === scene.id);
          return (
            !fresh ||
            scenarioSceneInputFingerprint(graph, fresh) !== fingerprint ||
            graph.title !== props.graph.title ||
            JSON.stringify(current.current.tone) !== JSON.stringify(props.tone)
          );
        })()
      ) {
        if (!await noteYield({ actorId: props.actorId, projectId: props.graph.projectId, kind: "llm-beat", sceneNumber: scene.sceneNumber, targetId: scene.id, durationMs: Date.now() - llmStartedAt, adopted: false }, controller)) return;
        setMessage("요청 후 씬이 바뀌어 생성 본문을 별도로 보관했어요. 아래 결과에서 복사할 수 있어요.");
        return;
      }
      const applied = current.current.onEdit({
        ...graph,
        scenes: graph.scenes.map((item) =>
          item.id !== scene.id
            ? item
            : {
                ...item,
                beats: item.beats.map((beat, index) =>
                  index === 0
                    ? {
                        ...beat,
                        generatedProse: result.text,
                        toneProfileId: props.tone.id,
                      }
                    : beat
                ),
              }
        ),
      });
      if (!await noteYield({ actorId: props.actorId, projectId: graph.projectId, kind: "llm-beat", sceneNumber: scene.sceneNumber, targetId: scene.id, durationMs: Date.now() - llmStartedAt, adopted: applied }, controller)) return;
      if (applied) {
        setMessage(`씬 #${scene.sceneNumber}에 실제 LLM 본문을 적용했어요.`);
        current.current.onApplied?.("writer");
      }
    });
  };
  const runComfy = (): void => {
    void run("ComfyUI 작업 확인", async (controller) => {
      let active = receiptRef.current;
      if (active && !active.promptId)
        throw new Error(
          "이전 제출의 접수 여부를 확인하지 못했어요. 서버 대기열을 확인한 뒤 새 요청을 허용해 주세요."
        );
      if (!active) {
        const scene = props.graph.scenes.find(
          (item) => item.sceneNumber === props.selectedSceneNumber
        );
        const cut = scene?.cuts[0];
        if (!scene || !cut)
          throw new Error("렌더링할 콘티 컷을 선택해 주세요.");
        const shot = scene.shots[0];
        const take = shot?.retakes[shot.activeRetakeIndex];
        active = {
          projectId: props.graph.projectId,
          sceneId: scene.id,
          cutId: cut.id,
          shotKey: shot && take ? `${shot.id}:r${take.versionIndex}` : null,
          sceneNumber: scene.sceneNumber,
          templateId: config.comfyTemplateId,
          safeZoneLayout: bridge.activeGuideSafeZoneLayout,
          startedAtMs: Date.now(),
          sceneFingerprint: scenarioCutInputFingerprint(
            props.graph,
            scene,
            cut
          ),
          shotFingerprint:
            shot && take
              ? scenarioShotInputFingerprint(props.graph, scene, shot, take)
              : null,
          baseUrl: config.comfyUiUrl,
          token: tokens.comfyToken,
          workflowJson: buildCurrentTemplateWorkflow(cut.id),
          checkpoint: config.comfyCheckpoint,
          wanUnet: config.comfyWanUnetModel,
          recipe: { templateId: config.comfyTemplateId, workflowJson: buildCurrentTemplateWorkflow(cut.id), checkpointName: config.comfyCheckpoint, controlNetName: config.comfyControlNetModel, guideImageName: config.comfyGuideImageName, faceReferenceImageName: config.comfyFaceRefImageName, wanUnetName: config.comfyWanUnetModel, promptFingerprint: scenarioCutInputFingerprint(props.graph, scene, cut) },
          promptId: null,
        };
        remember(active);
      }
      const operation = active;
      const result = await executeLiveComfyContiRender({
        comfyUiUrl: operation.baseUrl,
        bearerToken: operation.token,
        workflowJson: operation.workflowJson,
        checkpointOverride: operation.checkpoint,
        wanUnetOverride: operation.wanUnet,
        ...(operation.promptId ? { resumePromptId: operation.promptId } : {}),
        signal: controller.signal,
        onPromptAccepted: (promptId) => {
          if (valid(controller)) remember({ ...operation, promptId });
        },
      });
      if (!valid(controller)) return;
      if (!result.ok) {
        if (!await noteYield({ actorId: props.actorId, projectId: operation.projectId, kind: "comfy-conti", sceneNumber: operation.sceneNumber, targetId: operation.cutId, durationMs: Date.now() - operation.startedAtMs, adopted: false, failed: true, templateId: operation.templateId, balloonSafeZoneLayout: operation.safeZoneLayout }, controller)) return;
        if (result.promptId) remember({ ...operation, promptId: result.promptId });
        else if (!result.submitted) remember(null);
        throw new Error(result.reasonKo);
      }
      if (result.status === "pending") {
        remember({ ...operation, promptId: result.promptId });
        setMessage(
          "ComfyUI가 작업 중이에요. 같은 작업 번호로 다시 조회하면 새 생성을 제출하지 않아요."
        );
        return;
      }
      if (result.status === "complete-video") {
        mediaUrls.current.add(result.videoObjectUrl);
        setVideos((items) => [
          ...items,
          {
            id: crypto.randomUUID(),
            title: `ComfyUI WanVideo · ${operation.cutId}`,
            url: result.videoObjectUrl,
            bytes: result.byteLength,
            contentType: result.contentType,
          },
        ]);
        const graph = current.current.graph;
        const [shotId, rev] = (operation.shotKey ?? "").split(":r");
        const fresh = graph.scenes.find((s) => s.id === operation.sceneId);
        const freshShot = fresh?.shots.find((s) => s.id === shotId);
        const freshTake = freshShot?.retakes.find(
          (t) => String(t.versionIndex) === rev
        );
        if (
          graph.projectId === operation.projectId &&
          operation.shotKey &&
          fresh &&
          freshShot &&
          freshTake &&
          scenarioShotInputFingerprint(graph, fresh, freshShot, freshTake) ===
            operation.shotFingerprint
        ) {
          const next = {
            ...appliedVideos.current,
            [operation.shotKey]: {
              url: result.videoObjectUrl,
              sceneFingerprint: operation.shotFingerprint,
            },
          };
          appliedVideos.current = next;
          current.current.onVideos?.(graph.projectId, next);
          current.current.onApplied?.("director");
          if (!await noteYield({ actorId: props.actorId, projectId: operation.projectId, kind: "comfy-conti", sceneNumber: operation.sceneNumber, targetId: operation.cutId, durationMs: Date.now() - operation.startedAtMs, adopted: true, templateId: operation.templateId, balloonSafeZoneLayout: operation.safeZoneLayout }, controller)) return;
          setMessage("ComfyUI WanVideo I2V 영상을 해당 디렉터 샷에 연결했어요.");
        } else {
          if (!await noteYield({ actorId: props.actorId, projectId: operation.projectId, kind: "comfy-conti", sceneNumber: operation.sceneNumber, targetId: operation.cutId, durationMs: Date.now() - operation.startedAtMs, adopted: false, templateId: operation.templateId, balloonSafeZoneLayout: operation.safeZoneLayout }, controller)) return;
          setMessage("요청 후 씬이 바뀌어 현재 디렉터 샷에는 적용하지 않았어요. 아래에서 생성 영상을 다운로드할 수 있어요.");
        }
        remember(null);
        return;
      }
      if (
        Object.values({
          ...images,
          [operation.cutId]: result.imageDataUrl,
        }).reduce((total, value) => total + value.length, 0) > 64_000_000
      )
        throw new Error(
          "결과 보관 한도에 도달했어요. 기존 이미지를 다운로드한 뒤 닫고 같은 작업을 다시 조회해 주세요."
        );
      const graph = current.current.graph;
      if (
        graph.projectId !== operation.projectId ||
        (() => {
          const fresh = graph.scenes.find(
            (item) => item.id === operation.sceneId
          );
          const cut = fresh?.cuts.find((item) => item.id === operation.cutId);
          return (
            !fresh ||
            !cut ||
            scenarioCutInputFingerprint(graph, fresh, cut) !==
              operation.sceneFingerprint
          );
        })()
      ) {
        if (!await noteYield({ actorId: props.actorId, projectId: operation.projectId, kind: "comfy-conti", sceneNumber: operation.sceneNumber, targetId: operation.cutId, durationMs: Date.now() - operation.startedAtMs, adopted: false, templateId: operation.templateId, balloonSafeZoneLayout: operation.safeZoneLayout }, controller)) return;
        setMessage("요청 후 씬이 바뀌어 현재 콘티를 덮어쓰지 않았어요. 결과 이미지는 아래에서 다운로드할 수 있어요.");
      } else {
        const next = { ...appliedImages.current, [operation.cutId]: { dataUrl: result.imageDataUrl, sceneFingerprint: operation.sceneFingerprint, recipe: operation.recipe } };
        appliedImages.current = next;
        current.current.onImages(graph.projectId, next);
        current.current.onApplied?.("conti");
        if (!await noteYield({ actorId: props.actorId, projectId: operation.projectId, kind: "comfy-conti", sceneNumber: operation.sceneNumber, targetId: operation.cutId, durationMs: Date.now() - operation.startedAtMs, adopted: true, templateId: operation.templateId, balloonSafeZoneLayout: operation.safeZoneLayout }, controller)) return;
        setMessage("검증한 ComfyUI 이미지를 콘티와 모션 타임라인 연결에 적용했어요.");
      }
      setImages((value) => ({
        ...value,
        [operation.cutId]: result.imageDataUrl,
      }));
      remember(null);
    });
  };
  const runVideo = (): void => {
    void run("디렉터 영상 생성", async (controller) => {
      if (
        videos.length >= 4 ||
        videos.reduce((total, video) => total + video.bytes, 0) > 64_000_000
      )
        throw new Error(
          "보관한 영상을 다운로드한 뒤 닫으면 새 영상을 생성할 수 있어요."
        );
      const scene = props.graph.scenes.find(
        (item) => item.sceneNumber === props.selectedSceneNumber
      );
      const shot = scene?.shots[0];
      const take = shot?.retakes[shot.activeRetakeIndex];
      if (!scene || !shot || !take)
        throw new Error("생성할 샷 계획을 선택해 주세요.");
      const fingerprint = scenarioShotInputFingerprint(
        props.graph,
        scene,
        shot,
        take
      );
      const videoStartedAt = Date.now();
      const result = await executeLiveT2vShotRender({
        t2vBaseUrl: config.t2vBaseUrl,
        bearerToken: tokens.t2vToken,
        prompt: take.videoPrompt,
        seed: take.seed,
        durationSec: take.durationSec,
        signal: controller.signal,
      });
      if (!result.ok) {
        if (valid(controller)) throw new Error(result.reasonKo);
        return;
      }
      if (!valid(controller)) {
        URL.revokeObjectURL(result.videoObjectUrl);
        return;
      }
      mediaUrls.current.add(result.videoObjectUrl);
      setVideos((items) => [
        ...items,
        {
          id: crypto.randomUUID(),
          title: `씬 ${scene?.sceneNumber ?? ""} · 테이크 ${
            take.versionIndex + 1
          }`,
          url: result.videoObjectUrl,
          bytes: result.byteLength,
          contentType: result.contentType,
        },
      ]);
      const graph = current.current.graph;
      const fresh = graph.scenes.find((item) => item.id === scene.id);
      const freshShot = fresh?.shots.find((item) => item.id === shot.id);
      const freshTake = freshShot?.retakes.find(
        (item) => item.versionIndex === take.versionIndex
      );
      if (
        graph.projectId === props.graph.projectId &&
        fresh &&
        freshShot &&
        freshTake &&
        scenarioShotInputFingerprint(graph, fresh, freshShot, freshTake) ===
          fingerprint
      ) {
        const next = {
          ...appliedVideos.current,
          [`${shot.id}:r${take.versionIndex}`]: {
            url: result.videoObjectUrl,
            sceneFingerprint: fingerprint,
          },
        };
        appliedVideos.current = next;
        current.current.onVideos?.(graph.projectId, next);
        current.current.onApplied?.("director");
        if (!await noteYield({ actorId: props.actorId, projectId: graph.projectId, kind: "director-video", sceneNumber: scene.sceneNumber, targetId: shot.id, durationMs: Date.now() - videoStartedAt, adopted: true }, controller)) return;
        setMessage("첫 화면까지 재생 확인한 영상을 해당 디렉터 샷에 연결했어요. 영상은 이 탭에서 미리보고 다운로드할 수 있어요.");
      } else {
        if (!await noteYield({ actorId: props.actorId, projectId: props.graph.projectId, kind: "director-video", sceneNumber: scene.sceneNumber, targetId: shot.id, durationMs: Date.now() - videoStartedAt, adopted: false }, controller)) return;
        setMessage("요청 후 씬이 바뀌어 현재 디렉터 샷에는 적용하지 않았어요. 아래에서 생성 영상을 다운로드할 수 있어요.");
      }
    });
  };
  const bridge = useStudioComfyBridgeSync({
    actorId: props.actorId,
    comfyUiUrl: config.comfyUiUrl,
    comfyToken: tokens.comfyToken,
    run,
    valid,
    updateConfig,
    setProbes,
    setMessage,
  });
  const batchQueue = useScenarioComfyBatchQueue({
    actorId: props.actorId,
    graph: props.graph,
    selectedSceneNumber: props.selectedSceneNumber,
    config,
    comfyToken: tokens.comfyToken,
    activeSafeZoneLayout: bridge.activeGuideSafeZoneLayout,
    images,
    setImages,
    appliedImages,
    currentGraphRef: current,
    buildWorkflowForCut: (cutId, templateOverride) =>
      buildCurrentTemplateWorkflow(cutId, templateOverride),
    run,
    valid,
    setMessage,
    setError,
  });

  const activeScene = props.graph.scenes.find(
    (item) => item.sceneNumber === props.selectedSceneNumber
  );
  const activeCutId = activeScene?.cuts[0]?.id;
  const activeRenderedCutUrl = activeCutId ? images[activeCutId] : undefined;

  return (
    <section className="space-y-3" aria-label="개인 추론 서버 실행">
      {configPersistence.error && <p role={props.actorId === null ? "status" : "alert"} className="text-sm text-bad">{configPersistence.error}</p>}
      {!configPersistence.ready && <button type="button" className="min-h-11 rounded-lg border border-line px-3" onClick={configPersistence.retry}>{bt("연결 설정 다시 읽기", "Read connection settings again")}</button>}
      <button type="button" className="min-h-11 rounded-lg border border-line px-3" disabled={!configPersistence.ready || busy !== null || !props.actorId} onClick={() => { void configPersistence.importLegacy(); }}>{bt("이전 기기 연결 설정 가져오기", "Import earlier device connection settings")}</button>
      <fieldset disabled={busy !== null || !configPersistence.ready} className="min-w-0 space-y-3">
        <ScenarioRuntimeBindingBar
          config={config}
          probes={probes}
          busyAction={busy}
          selectedSceneNumber={props.selectedSceneNumber}
          hasActiveSceneRenderedCut={Boolean(activeRenderedCutUrl)}
          stagedStudioGuide={bridge.stagedGuide}
          stagedFaceSheet={bridge.stagedFace}
          onChangeConfig={changeConfig}
          onProbeRole={(role) => {
            void run("연결 확인", (controller) => probe(role, controller));
          }}
          onProbeAll={() => {
            void run("연결 확인", async (controller) => {
              for (const role of ["comfyui", "llm", "t2v"] as const)
                await probe(role, controller);
            });
          }}
          onRunLiveLlmBeats={runLlm}
          onRunLiveComfyCut={runComfy}
          onRunBatchComfyScenes={batchQueue.runBatchComfyScenes}
          unrenderedSceneCount={batchQueue.unrenderedSceneCount}
          batchProgressLabelKo={batchQueue.batchProgressLabelKo}
          onRunLiveT2vShot={runVideo}
          onExportActiveComfyTemplateJson={handleExportTemplateJson}
          onUploadComfyGuideFile={(file) =>
            bridge.uploadComfyInput("guide", { kind: "file", file })
          }
          onUploadComfyFaceFile={(file) =>
            bridge.uploadComfyInput("face", { kind: "file", file })
          }
          onPromoteRenderedCutToComfyInput={
            activeRenderedCutUrl && activeCutId
              ? () =>
                  bridge.uploadComfyInput("guide", {
                    kind: "data-url",
                    dataUrl: activeRenderedCutUrl,
                    suggestedFileName: `${activeCutId}_conti.png`,
                  })
              : undefined
          }
          onApplyStagedStudioGuide={
            bridge.stagedGuide ? bridge.applyStagedGuide : undefined
          }
          onDismissStagedStudioGuide={
            bridge.stagedGuide ? bridge.dismissStagedGuide : undefined
          }
          onApplyStagedFaceSheet={
            bridge.stagedFace ? bridge.applyStagedFace : undefined
          }
          onDismissStagedFaceSheet={
            bridge.stagedFace ? bridge.dismissStagedFace : undefined
          }
          onApplyHybridBundle={
            bridge.stagedGuide && bridge.stagedFace
              ? bridge.applyHybridBundle
              : undefined
          }
        />
        <details className="rounded-xl border border-line p-3">
          <summary className="min-h-11 cursor-pointer text-xs font-semibold">
            직접 연결 인증 토큰 (현재 탭에서만 사용)
          </summary>
          <div className="grid gap-3 md:grid-cols-3">
            {(
              [
                ["comfyToken", "ComfyUI"],
                ["llmToken", "LLM"],
                ["t2vToken", "T2V"],
              ] as const
            ).map(([key, label]) => (
              <label key={key} className="grid gap-1 text-xs">
                {label} 토큰
                <input
                  type="password"
                  autoComplete="off"
                  value={tokens[key]}
                  onChange={(event) =>
                    setTokens((value) => ({
                      ...value,
                      [key]: event.target.value,
                    }))
                  }
                  className="min-h-11 min-w-0 rounded-lg border border-line bg-card px-3 text-fg"
                />
              </label>
            ))}
          </div>
        </details>
      </fieldset>
      <ScenarioRuntimeMediaShelf
        busy={busy}
        hasReceipt={receipt !== null}
        receiptPromptId={receipt?.promptId ?? null}
        error={error}
        message={message}
        textResult={textResult}
        images={images}
        videos={videos}
        onCancel={cancel}
        onDismissReceipt={() => remember(null)}
        onDismissImage={(cutId) => {
          setImages((value) =>
            Object.fromEntries(
              Object.entries(value).filter(([id]) => id !== cutId)
            )
          );
          appliedImages.current = Object.fromEntries(
            Object.entries(appliedImages.current).filter(([id]) => id !== cutId)
          );
          props.onImages(props.graph.projectId, appliedImages.current);
        }}
        onDismissVideo={(video) => {
          appliedVideos.current = Object.fromEntries(
            Object.entries(appliedVideos.current).filter(
              ([, item]) => item.url !== video.url
            )
          );
          props.onVideos?.(props.graph.projectId, appliedVideos.current);
          URL.revokeObjectURL(video.url);
          mediaUrls.current.delete(video.url);
          setVideos((items) => items.filter((item) => item.id !== video.id));
        }}
        onSendImageToLayeredStage={batchQueue.sendShelfImageToLayeredStage}
      />
      <ScenarioRuntimeYieldTelemetryPanel
        actorId={props.actorId}
        graph={props.graph}
        comfyTemplateId={config.comfyTemplateId}
        comfyGuideImageName={config.comfyGuideImageName}
        comfyFaceRefImageName={config.comfyFaceRefImageName}
        hasStagedGuide={bridge.stagedGuide !== null}
        hasStagedFace={bridge.stagedFace !== null}
        renderedCutCount={Object.keys(images).length}
      />
    </section>
  );
}
