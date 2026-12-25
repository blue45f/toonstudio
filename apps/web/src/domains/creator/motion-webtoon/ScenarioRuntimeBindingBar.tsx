import {
  COMFY_WORKFLOW_TEMPLATE_IDS,
  COMFY_WORKFLOW_TEMPLATES,
  type ComfyWorkflowTemplateId,
} from "@toonstudio/contracts/scenario-node-pipeline";
import {
  Activity,
  Check,
  Download,
  ExternalLink,
  Film,
  Plug,
  RefreshCw,
  Server,
  Upload,
  Video,
} from "lucide-react";
import type { JSX } from "react";

import type {
  StudioComfyFaceSheetPacket,
  StudioComfyLineartGuidePacket,
} from "../ai/studio-comfy-lineart-guide-bridge";
import type {
  ScenarioEndpointProbeState,
  ScenarioRuntimeConfig,
  ScenarioRuntimeRole,
} from "./scenario-runtime-endpoint-client";
import { ScenarioStudioBridgeCards } from "./ScenarioStudioBridgeCards";

interface ScenarioRuntimeBindingBarProps {
  readonly config: ScenarioRuntimeConfig;
  readonly probes: Readonly<
    Record<ScenarioRuntimeRole, ScenarioEndpointProbeState>
  >;
  readonly busyAction: string | null;
  readonly selectedSceneNumber: number;
  readonly hasActiveSceneRenderedCut?: boolean;
  readonly onChangeConfig: (patch: Partial<ScenarioRuntimeConfig>) => void;
  readonly onProbeRole: (role: ScenarioRuntimeRole) => void;
  readonly onProbeAll: () => void;
  readonly onRunLiveLlmBeats: () => void;
  readonly onRunLiveComfyCut: () => void;
  readonly onRunBatchComfyScenes?: () => void;
  readonly unrenderedSceneCount?: number;
  readonly batchProgressLabelKo?: string | null;
  readonly onRunLiveT2vShot: () => void;
  readonly stagedStudioGuide?: StudioComfyLineartGuidePacket | null;
  readonly stagedFaceSheet?: StudioComfyFaceSheetPacket | null;
  readonly onExportActiveComfyTemplateJson?: () => void;
  readonly onUploadComfyGuideFile?: (file: File) => void;
  readonly onUploadComfyFaceFile?: (file: File) => void;
  readonly onPromoteRenderedCutToComfyInput?: () => void;
  readonly onApplyStagedStudioGuide?: () => void;
  readonly onDismissStagedStudioGuide?: () => void;
  readonly onApplyStagedFaceSheet?: () => void;
  readonly onDismissStagedFaceSheet?: () => void;
  readonly onApplyHybridBundle?: () => void;
}

function probeBadgeClass(status: ScenarioEndpointProbeState["status"]): string {
  switch (status) {
    case "online":
      return "text-good";
    case "unauthorized":
    case "offline":
    case "invalid_url":
      return "text-bad";
    case "checking":
      return "text-accent";
    case "idle":
    default:
      return "text-fg-3";
  }
}

export function ScenarioRuntimeBindingBar(
  props: ScenarioRuntimeBindingBarProps
): JSX.Element {
  const comfyModels = props.probes.comfyui.models;
  const controlNetModels = props.probes.comfyui.controlNetModels ?? [];
  const wanUnetModels = props.probes.comfyui.wanUnetModels ?? [];
  const inputImages = props.probes.comfyui.inputImages ?? [];
  const llmModels = props.probes.llm.models;
  const isBusy = props.busyAction !== null;

  const activeTemplateId = props.config.comfyTemplateId;
  const activeTemplateSpec = COMFY_WORKFLOW_TEMPLATES[activeTemplateId];
  const readiness = props.probes.comfyui.templateReadiness?.[activeTemplateId];

  const needsControlNet =
    activeTemplateId === "controlnet-lineart" ||
    activeTemplateId === "controlnet-ipadapter-hybrid";
  const needsFaceRef =
    activeTemplateId === "ipadapter-faceid" ||
    activeTemplateId === "controlnet-ipadapter-hybrid";
  const isWanVideo = activeTemplateId === "wanvideo-i2v";

  return (
    <details
      open
      data-testid="scenario-runtime-binding-bar"
      className="rounded-2xl bg-panel p-4 [word-break:keep-all]"
    >
      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 rounded-xl text-sm font-bold text-fg focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">
        <span className="inline-flex items-center gap-2">
          <Plug size={16} className="text-accent" aria-hidden="true" />
          개인 추론 서버 (ComfyUI 커스텀 노드 템플릿 · LLM 본문 · T2V 영상)
        </span>
        <span className="text-xs font-semibold tabular-nums text-fg-2">
          ComfyUI:{" "}
          {props.probes.comfyui.status === "online" ? "연결됨" : "대기"} · LLM:{" "}
          {props.probes.llm.status === "online" ? "연결됨" : "대기"} · T2V:{" "}
          {props.probes.t2v.status === "online" ? "연결됨" : "대기"}
        </span>
      </summary>

      <div className="mt-3 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-fg-2">
            워크스테이션 ComfyUI(ControlNet Lineart · IPAdapter FaceID · WanVideo
            I2V)나 사내 GPU 추론 URL을 연결하면 실모델 렌더링 결과를 콘티와
            타임라인에 바로 반영해요.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/settings/ai"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-raised px-3 py-2 text-xs font-bold text-fg-2 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
            >
              <ExternalLink size={13} aria-hidden="true" />
              통합 AI 설정
            </a>
            <button
              type="button"
              data-testid="runtime-probe-all-btn"
              disabled={isBusy}
              onClick={props.onProbeAll}
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl bg-raised px-3.5 py-2 text-xs font-bold text-fg hover:text-accent focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
            >
              <RefreshCw size={14} aria-hidden="true" />
              전체 엔드포인트 연결 점검
            </button>
          </div>
        </div>

        <div className="grid min-w-0 grid-cols-1 gap-3 lg:grid-cols-3">
          <div className="min-w-0 space-y-2 rounded-xl bg-raised/75 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
                <Server size={13} className="text-accent" aria-hidden="true" />
                04·05 ComfyUI 커스텀 노드 서버
              </span>
              <button
                type="button"
                data-testid="runtime-probe-comfyui-btn"
                disabled={isBusy}
                onClick={() => props.onProbeRole("comfyui")}
                className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-card px-2.5 py-1 text-xs font-bold text-fg hover:text-accent focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45"
              >
                <Activity size={13} aria-hidden="true" />
                연결 점검
              </button>
            </div>

            <label className="grid min-w-0 grid-cols-1 gap-1 text-xs font-semibold text-fg-2">
              ComfyUI 서버 주소
              <input
                data-testid="runtime-comfyui-url-input"
                type="text"
                maxLength={2048}
                value={props.config.comfyUiUrl}
                onChange={(e) =>
                  props.onChangeConfig({ comfyUiUrl: e.target.value })
                }
                className="min-h-11 min-w-0 w-full rounded-xl bg-card px-3 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
              />
            </label>

            <label className="grid min-w-0 grid-cols-1 gap-1 text-xs font-semibold text-fg-2">
              커스텀 노드 워크플로 템플릿
              <select
                data-testid="runtime-comfyui-template-select"
                value={activeTemplateId}
                onChange={(e) =>
                  props.onChangeConfig({
                    comfyTemplateId: e.target.value as ComfyWorkflowTemplateId,
                  })
                }
                className="min-h-11 min-w-0 w-full rounded-xl bg-card px-2.5 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
              >
                {COMFY_WORKFLOW_TEMPLATE_IDS.map((id) => (
                  <option key={id} value={id}>
                    {COMFY_WORKFLOW_TEMPLATES[id].labelKo}
                  </option>
                ))}
              </select>
            </label>

            <p className="text-xs text-fg-3">{activeTemplateSpec.summaryKo}</p>

            {readiness ? (
              <p
                data-testid="runtime-comfyui-template-readiness"
                className={`text-xs font-semibold tabular-nums ${
                  readiness.ready ? "text-good" : "text-warn"
                }`}
              >
                {readiness.ready
                  ? `필수 노드 ${activeTemplateSpec.requiredNodeClasses.length}개 준비됨`
                  : `미설치 노드: ${readiness.missingNodes.join(", ")}`}
              </p>
            ) : null}

            <ScenarioStudioBridgeCards
              isBusy={isBusy}
              stagedStudioGuide={props.stagedStudioGuide}
              stagedFaceSheet={props.stagedFaceSheet}
              onApplyStagedStudioGuide={props.onApplyStagedStudioGuide}
              onDismissStagedStudioGuide={props.onDismissStagedStudioGuide}
              onApplyStagedFaceSheet={props.onApplyStagedFaceSheet}
              onDismissStagedFaceSheet={props.onDismissStagedFaceSheet}
              onApplyHybridBundle={props.onApplyHybridBundle}
            />

            {isWanVideo ? (
              <label className="grid min-w-0 grid-cols-1 gap-1 text-xs font-semibold text-fg-2">
                WanVideo UNET 모델
                {wanUnetModels.length > 0 ? (
                  <select
                    data-testid="runtime-comfyui-wan-unet-input"
                    value={props.config.comfyWanUnetModel}
                    onChange={(e) =>
                      props.onChangeConfig({ comfyWanUnetModel: e.target.value })
                    }
                    className="min-h-11 min-w-0 w-full rounded-xl bg-card px-2 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
                  >
                    {wanUnetModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    data-testid="runtime-comfyui-wan-unet-input"
                    type="text"
                    value={props.config.comfyWanUnetModel}
                    onChange={(e) =>
                      props.onChangeConfig({ comfyWanUnetModel: e.target.value })
                    }
                    placeholder="wan2.2_ti2v_5B_fp16.safetensors"
                    className="min-h-11 min-w-0 w-full rounded-xl bg-card px-2.5 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
                  />
                )}
              </label>
            ) : (
              <label className="grid min-w-0 grid-cols-1 gap-1 text-xs font-semibold text-fg-2">
                체크포인트 모델
                {comfyModels.length > 0 ? (
                  <select
                    data-testid="runtime-comfyui-ckpt-select"
                    value={props.config.comfyCheckpoint}
                    onChange={(e) =>
                      props.onChangeConfig({ comfyCheckpoint: e.target.value })
                    }
                    className="min-h-11 min-w-0 w-full rounded-xl bg-card px-2 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
                  >
                    {comfyModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    type="text"
                    value={props.config.comfyCheckpoint}
                    onChange={(e) =>
                      props.onChangeConfig({ comfyCheckpoint: e.target.value })
                    }
                    placeholder="기본 SDXL 체크포인트"
                    className="min-h-11 min-w-0 w-full rounded-xl bg-card px-2.5 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
                  />
                )}
              </label>
            )}

            {needsControlNet ? (
              <label className="grid min-w-0 grid-cols-1 gap-1 text-xs font-semibold text-fg-2">
                ControlNet Lineart 모델
                {controlNetModels.length > 0 ? (
                  <select
                    data-testid="runtime-comfyui-controlnet-input"
                    value={props.config.comfyControlNetModel}
                    onChange={(e) =>
                      props.onChangeConfig({
                        comfyControlNetModel: e.target.value,
                      })
                    }
                    className="min-h-11 min-w-0 w-full rounded-xl bg-card px-2 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
                  >
                    {controlNetModels.map((m) => (
                      <option key={m} value={m}>
                        {m}
                      </option>
                    ))}
                  </select>
                ) : (
                  <input
                    data-testid="runtime-comfyui-controlnet-input"
                    type="text"
                    value={props.config.comfyControlNetModel}
                    onChange={(e) =>
                      props.onChangeConfig({
                        comfyControlNetModel: e.target.value,
                      })
                    }
                    placeholder="control_lora_rank128_v11p_sd15_lineart_fp16.safetensors"
                    className="min-h-11 min-w-0 w-full rounded-xl bg-card px-2.5 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
                  />
                )}
              </label>
            ) : null}

            {inputImages.length > 0 ? (
              <datalist id="runtime-comfyui-input-images-list">
                {inputImages.map((img) => (
                  <option key={img} value={img} />
                ))}
              </datalist>
            ) : null}

            {needsControlNet || isWanVideo ? (
              <div className="space-y-1.5">
                <label className="grid min-w-0 grid-cols-1 gap-1 text-xs font-semibold text-fg-2">
                  {isWanVideo
                    ? "시작 콘티 이미지 파일명 (input)"
                    : "스케치 가이드 파일명 (input)"}
                  <input
                    data-testid="runtime-comfyui-guide-input"
                    type="text"
                    list={
                      inputImages.length > 0
                        ? "runtime-comfyui-input-images-list"
                        : undefined
                    }
                    value={props.config.comfyGuideImageName}
                    onChange={(e) =>
                      props.onChangeConfig({
                        comfyGuideImageName: e.target.value,
                      })
                    }
                    placeholder="conti_sketch_guide.png"
                    className="min-h-11 min-w-0 w-full rounded-xl bg-card px-2.5 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
                  />
                </label>
                {props.onUploadComfyGuideFile ? (
                  <div className="flex flex-wrap gap-1.5">
                    <label
                      data-testid="runtime-comfyui-upload-guide-btn"
                      className={`inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-card px-2.5 py-1.5 text-xs font-bold text-fg ring-1 ring-inset ring-line hover:text-accent focus-within:ring-2 focus-within:ring-accent ${
                        isBusy
                          ? "cursor-not-allowed opacity-45"
                          : "cursor-pointer"
                      }`}
                    >
                      <Upload size={13} aria-hidden="true" />
                      {isWanVideo
                        ? "로컬 시작 이미지 업로드"
                        : "로컬 스케치 업로드"}
                      <input
                        data-testid="runtime-comfyui-upload-guide-file"
                        type="file"
                        accept="image/png,image/jpeg,image/webp"
                        disabled={isBusy}
                        className="sr-only"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          e.target.value = "";
                          if (file) props.onUploadComfyGuideFile?.(file);
                        }}
                      />
                    </label>
                    {props.hasActiveSceneRenderedCut &&
                    props.onPromoteRenderedCutToComfyInput ? (
                      <button
                        type="button"
                        data-testid="runtime-comfyui-promote-cut-btn"
                        disabled={isBusy}
                        onClick={props.onPromoteRenderedCutToComfyInput}
                        className="inline-flex min-h-11 items-center justify-center gap-1 rounded-xl bg-card px-2.5 py-1.5 text-xs font-bold tabular-nums text-accent ring-1 ring-inset ring-line hover:opacity-90 focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45"
                      >
                        <Upload size={13} aria-hidden="true" />
                        씬 #{props.selectedSceneNumber} 렌더 콘티 업로드
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}

            {needsFaceRef ? (
              <div className="space-y-1.5">
                <label className="grid min-w-0 grid-cols-1 gap-1 text-xs font-semibold text-fg-2">
                  캐릭터 얼굴 기준 시트 파일명 (input)
                  <input
                    data-testid="runtime-comfyui-face-input"
                    type="text"
                    list={
                      inputImages.length > 0
                        ? "runtime-comfyui-input-images-list"
                        : undefined
                    }
                    value={props.config.comfyFaceRefImageName}
                    onChange={(e) =>
                      props.onChangeConfig({
                        comfyFaceRefImageName: e.target.value,
                      })
                    }
                    placeholder="character_turnaround_front.png"
                    className="min-h-11 min-w-0 w-full rounded-xl bg-card px-2.5 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
                  />
                </label>
                {props.onUploadComfyFaceFile ? (
                  <label
                    data-testid="runtime-comfyui-upload-face-btn"
                    className={`inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-card px-2.5 py-1.5 text-xs font-bold text-fg ring-1 ring-inset ring-line hover:text-accent focus-within:ring-2 focus-within:ring-accent ${
                      isBusy
                        ? "cursor-not-allowed opacity-45"
                        : "cursor-pointer"
                    }`}
                  >
                    <Upload size={13} aria-hidden="true" />
                    로컬 캐릭터 시트 업로드
                    <input
                      data-testid="runtime-comfyui-upload-face-file"
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      disabled={isBusy}
                      className="sr-only"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (file) props.onUploadComfyFaceFile?.(file);
                      }}
                    />
                  </label>
                ) : null}
              </div>
            ) : null}

            <p
              data-testid="runtime-comfyui-probe-msg"
              className={`text-xs font-semibold tabular-nums ${probeBadgeClass(
                props.probes.comfyui.status
              )}`}
            >
              {props.probes.comfyui.messageKo}
            </p>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                data-testid="runtime-exec-comfyui-btn"
                disabled={isBusy}
                onClick={props.onRunLiveComfyCut}
                className="inline-flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-bold tabular-nums text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Film size={13} aria-hidden="true" />
                {isWanVideo
                  ? `씬 #${props.selectedSceneNumber} WanVideo 샷 렌더링`
                  : `씬 #${props.selectedSceneNumber} 콘티를 ComfyUI로 실렌더링`}
              </button>
              {props.onExportActiveComfyTemplateJson ? (
                <button
                  type="button"
                  data-testid="runtime-export-template-json-btn"
                  disabled={isBusy}
                  onClick={props.onExportActiveComfyTemplateJson}
                  aria-label="선택한 ComfyUI 템플릿 JSON 내보내기"
                  className="inline-flex min-h-11 min-w-11 items-center justify-center gap-1 rounded-xl bg-card px-2.5 py-2 text-xs font-bold text-fg hover:text-accent focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45"
                >
                  <Download size={13} aria-hidden="true" />
                  JSON
                </button>
              ) : null}
            </div>
            {!isWanVideo && props.onRunBatchComfyScenes ? (
              <button
                type="button"
                data-testid="runtime-exec-batch-comfyui-btn"
                disabled={isBusy}
                onClick={props.onRunBatchComfyScenes}
                className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-accent/50 bg-card px-3 py-2 text-xs font-bold tabular-nums text-accent hover:bg-raised focus-visible:outline-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
              >
                <Film size={13} aria-hidden="true" />
                {props.unrenderedSceneCount && props.unrenderedSceneCount > 0
                  ? `미렌더 ${props.unrenderedSceneCount}개 씬 순차 배치 렌더링`
                  : "전체 씬 콘티 순차 배치 재렌더링"}
              </button>
            ) : null}
            {props.batchProgressLabelKo ? (
              <p
                role="status"
                data-testid="runtime-batch-comfy-progress"
                className="font-mono text-xs font-semibold tabular-nums text-accent"
              >
                {props.batchProgressLabelKo}
              </p>
            ) : null}
          </div>

          <div className="min-w-0 space-y-2 rounded-xl bg-raised/75 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
                <Server size={13} className="text-accent" aria-hidden="true" />
                02·03 라이터 · 사내/로컬 LLM
              </span>
              <button
                type="button"
                data-testid="runtime-probe-llm-btn"
                disabled={isBusy}
                onClick={() => props.onProbeRole("llm")}
                className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-card px-2.5 py-1 text-xs font-bold text-fg hover:text-accent focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45"
              >
                <Activity size={13} aria-hidden="true" />
                연결 점검
              </button>
            </div>
            <label className="grid min-w-0 grid-cols-1 gap-1 text-xs font-semibold text-fg-2">
              OpenAI 호환 서버 주소
              <input
                data-testid="runtime-llm-url-input"
                type="text"
                maxLength={2048}
                value={props.config.llmBaseUrl}
                onChange={(e) =>
                  props.onChangeConfig({ llmBaseUrl: e.target.value })
                }
                className="min-h-11 min-w-0 w-full rounded-xl bg-card px-3 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
              />
            </label>
            <label className="grid min-w-0 grid-cols-1 gap-1 text-xs font-semibold text-fg-2">
              모델 식별자
              {llmModels.length > 0 ? (
                <select
                  data-testid="runtime-llm-model-select"
                  value={props.config.llmModel}
                  onChange={(e) =>
                    props.onChangeConfig({ llmModel: e.target.value })
                  }
                  className="min-h-11 min-w-0 w-full rounded-xl bg-card px-2 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
                >
                  {llmModels.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  value={props.config.llmModel}
                  onChange={(e) =>
                    props.onChangeConfig({ llmModel: e.target.value })
                  }
                  className="min-h-11 min-w-0 w-full rounded-xl bg-card px-2.5 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
                />
              )}
            </label>
            <p
              data-testid="runtime-llm-probe-msg"
              className={`text-xs font-semibold tabular-nums ${probeBadgeClass(
                props.probes.llm.status
              )}`}
            >
              {props.probes.llm.messageKo}
            </p>
            <button
              type="button"
              data-testid="runtime-exec-llm-btn"
              disabled={isBusy}
              onClick={props.onRunLiveLlmBeats}
              className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-bold tabular-nums text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Check size={13} aria-hidden="true" />
              실제 LLM으로 씬 #{props.selectedSceneNumber} 비트 생성
            </button>
          </div>

          <div className="min-w-0 space-y-2 rounded-xl bg-raised/75 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
                <Video size={13} className="text-accent" aria-hidden="true" />
                05 디렉터 · T2V/I2V 추론 서버
              </span>
              <button
                type="button"
                data-testid="runtime-probe-t2v-btn"
                disabled={isBusy}
                onClick={() => props.onProbeRole("t2v")}
                className="inline-flex min-h-11 items-center gap-1 rounded-xl bg-card px-2.5 py-1 text-xs font-bold text-fg hover:text-accent focus-visible:outline-2 focus-visible:outline-accent disabled:opacity-45"
              >
                <Activity size={13} aria-hidden="true" />
                연결 점검
              </button>
            </div>
            <label className="grid min-w-0 grid-cols-1 gap-1 text-xs font-semibold text-fg-2">
              외부 T2V 서버 주소
              <input
                data-testid="runtime-t2v-url-input"
                type="text"
                maxLength={2048}
                value={props.config.t2vBaseUrl}
                onChange={(e) =>
                  props.onChangeConfig({ t2vBaseUrl: e.target.value })
                }
                className="min-h-11 min-w-0 w-full rounded-xl bg-card px-3 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
              />
            </label>
            <p className="rounded-xl bg-card px-3 py-2.5 text-xs text-fg-2">
              선택한 샷의 프롬프트를 /videos/generations에 전송해 MP4·WebM을
              받아요. ComfyUI WanVideo를 쓰려면 왼쪽 템플릿에서 WanVideo I2V를
              선택하세요.
            </p>
            <p
              data-testid="runtime-t2v-probe-msg"
              className={`text-xs font-semibold tabular-nums ${probeBadgeClass(
                props.probes.t2v.status
              )}`}
            >
              {props.probes.t2v.messageKo}
            </p>
            <button
              type="button"
              data-testid="runtime-exec-t2v-btn"
              disabled={isBusy}
              onClick={props.onRunLiveT2vShot}
              className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-bold tabular-nums text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Video size={13} aria-hidden="true" />씬 #
              {props.selectedSceneNumber} 디렉터 샷 영상 실렌더링
            </button>
          </div>
        </div>
      </div>
    </details>
  );
}
