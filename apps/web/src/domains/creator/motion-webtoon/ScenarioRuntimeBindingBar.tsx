import {
  Activity,
  Check,
  ExternalLink,
  Plug,
  RefreshCw,
  Server,
  Video,
  WandSparkles,
} from "lucide-react";
import type { JSX } from "react";

import type {
  ScenarioEndpointProbeState,
  ScenarioRuntimeConfig,
  ScenarioRuntimeRole,
} from "./scenario-runtime-endpoint-client";

interface ScenarioRuntimeBindingBarProps {
  readonly config: ScenarioRuntimeConfig;
  readonly probes: Readonly<
    Record<ScenarioRuntimeRole, ScenarioEndpointProbeState>
  >;
  readonly busyAction: string | null;
  readonly selectedSceneNumber: number;
  readonly onChangeConfig: (patch: Partial<ScenarioRuntimeConfig>) => void;
  readonly onProbeRole: (role: ScenarioRuntimeRole) => void;
  readonly onProbeAll: () => void;
  readonly onRunLiveLlmBeats: () => void;
  readonly onRunLiveComfyCut: () => void;
  readonly onRunLiveT2vShot: () => void;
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
  const llmModels = props.probes.llm.models;
  const isBusy = props.busyAction !== null;

  return (
    <details
      open
      data-testid="scenario-runtime-binding-bar"
      className="rounded-2xl bg-panel p-4 break-keep"
    >
      <summary className="flex min-h-11 cursor-pointer flex-wrap items-center justify-between gap-2 text-sm font-bold text-fg">
        <span className="inline-flex items-center gap-2">
          <Plug size={16} className="text-accent" aria-hidden="true" />
          개인 추론 서버 (ComfyUI 콘티 · LLM 본문 · T2V 영상)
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
            워크스테이션 ComfyUI나 사내 GPU 추론 URL을 바인딩하면 실모델 렌더링
            결과를 콘티와 타임라인에 바로 반영해요. LLM 주소가 비어 있으면 통합
            AI 설정에서 허용한 경로를 사용해요.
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

        <div className="grid gap-3 lg:grid-cols-3">
          <div className="space-y-2 rounded-xl bg-raised/75 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 text-xs font-bold text-fg">
                <Server size={13} className="text-accent" aria-hidden="true" />
                04 콘티 · ComfyUI 서버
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
            <label className="grid gap-1 text-[11px] font-semibold text-fg-2">
              ComfyUI 서버 주소
              <input
                data-testid="runtime-comfyui-url-input"
                type="text"
                maxLength={2048}
                value={props.config.comfyUiUrl}
                onChange={(e) =>
                  props.onChangeConfig({ comfyUiUrl: e.target.value })
                }
                className="min-h-11 rounded-xl bg-card px-3 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
              />
            </label>
            <label className="grid gap-1 text-[11px] font-semibold text-fg-2">
              체크포인트 모델
              {comfyModels.length > 0 ? (
                <select
                  data-testid="runtime-comfyui-ckpt-select"
                  value={props.config.comfyCheckpoint}
                  onChange={(e) =>
                    props.onChangeConfig({ comfyCheckpoint: e.target.value })
                  }
                  className="min-h-11 rounded-xl bg-card px-2 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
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
                  className="min-h-11 rounded-xl bg-card px-2.5 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
                />
              )}
            </label>
            <p
              data-testid="runtime-comfyui-probe-msg"
              className={`text-[11px] font-semibold tabular-nums ${probeBadgeClass(
                props.probes.comfyui.status
              )}`}
            >
              {props.probes.comfyui.messageKo}
            </p>
            <button
              type="button"
              data-testid="runtime-exec-comfyui-btn"
              disabled={isBusy}
              onClick={props.onRunLiveComfyCut}
              className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-bold text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
            >
              <WandSparkles size={13} aria-hidden="true" />씬 #
              {props.selectedSceneNumber} 콘티를 ComfyUI로 실렌더링
            </button>
          </div>

          <div className="space-y-2 rounded-xl bg-raised/75 p-3">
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
            <label className="grid gap-1 text-[11px] font-semibold text-fg-2">
              OpenAI 호환 서버 주소
              <input
                data-testid="runtime-llm-url-input"
                type="text"
                maxLength={2048}
                value={props.config.llmBaseUrl}
                onChange={(e) =>
                  props.onChangeConfig({ llmBaseUrl: e.target.value })
                }
                className="min-h-11 rounded-xl bg-card px-3 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
              />
            </label>
            <label className="grid gap-1 text-[11px] font-semibold text-fg-2">
              모델 식별자
              {llmModels.length > 0 ? (
                <select
                  data-testid="runtime-llm-model-select"
                  value={props.config.llmModel}
                  onChange={(e) =>
                    props.onChangeConfig({ llmModel: e.target.value })
                  }
                  className="min-h-11 rounded-xl bg-card px-2 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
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
                  className="min-h-11 rounded-xl bg-card px-2.5 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
                />
              )}
            </label>
            <p
              data-testid="runtime-llm-probe-msg"
              className={`text-[11px] font-semibold tabular-nums ${probeBadgeClass(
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
              className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-bold text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
            >
              <Check size={13} aria-hidden="true" />
              실제 LLM으로 씬 #{props.selectedSceneNumber} 비트 생성
            </button>
          </div>

          <div className="space-y-2 rounded-xl bg-raised/75 p-3">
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
            <label className="grid gap-1 text-[11px] font-semibold text-fg-2">
              외부 T2V 서버 주소
              <input
                data-testid="runtime-t2v-url-input"
                type="text"
                maxLength={2048}
                value={props.config.t2vBaseUrl}
                onChange={(e) =>
                  props.onChangeConfig({ t2vBaseUrl: e.target.value })
                }
                className="min-h-11 rounded-xl bg-card px-3 py-1.5 text-xs text-fg outline-none ring-1 ring-inset ring-line focus:ring-2 focus:ring-accent"
              />
            </label>
            <p className="rounded-xl bg-card px-3 py-2.5 text-[11px] text-fg-2">
              선택한 샷의 프롬프트를 /videos/generations에 전송해 MP4·WebM을
              받아요. 영상은 이 탭에서 미리보고 다운로드할 수 있어요.
            </p>
            <p
              data-testid="runtime-t2v-probe-msg"
              className={`text-[11px] font-semibold tabular-nums ${probeBadgeClass(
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
              className="inline-flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-accent px-3 py-2 text-xs font-bold text-on-accent hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-45"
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
