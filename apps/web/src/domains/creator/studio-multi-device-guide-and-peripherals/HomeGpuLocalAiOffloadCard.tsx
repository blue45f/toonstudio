/**
 * `/devices` 독립 안내 및 실동작 검증 카드 — 내 집 PC 남는 GPU · 로컬 AI(Ollama/LLaMA) + 무료 STUN/TURN 0원 방어 구조.
 *
 * - `studio-edge-accelerators`의 실제 0원 TURN 가드(`guardP2pPayloadAgainstPaidTurn`)와
 *   하드웨어 뷰포트 프리뷰 협상기(`buildHardwareViewportPreviewPlan`)를 연결해 경로별 안전 판정을 실시간 계산한다.
 * - 로컬 루프백 브리지(`http://127.0.0.1:48124/v1/bridge/health`)는 사용자가 명시적으로 버튼을 클릭할 때만
 *   조회하며, 마운트 시 자동 fetch를 절대 호출하지 않는다(운영 HTTPS 콘솔/CSP 오류 0건 유지).
 * - Calm Atelier 순수 시맨틱 토큰과 명시적 전환 속성만 사용한다(하드코딩 색상·Web Storage·광범위 전환 금지).
 */

import { useEffect, useId, useMemo, useRef, useState, type ReactElement } from "react";
import { useInRouterContext } from "react-router-dom";

import Link from "@/shared/navigation/router-link";

import {
  HOME_P2P_MAX_CHUNK_BYTES,
  TURN_FREE_MONTHLY_LIMIT_GB,
  TURN_FREE_SAFETY_CEILING_GB,
  buildHardwareViewportPreviewPlan,
  guardP2pPayloadAgainstPaidTurn,
  planEffortlessHomePairing,
  type IceCandidateKind,
} from "../studio-edge-accelerators";

const BRIDGE_SERVE_COMMAND = "npx toonstudio gpu-pair --serve";
const LOCAL_BRIDGE_HEALTH_URL = "http://127.0.0.1:48124/v1/bridge/health";
const BRIDGE_FETCH_TIMEOUT_MS = 2500;
const FOCUS_RING = "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent";
const ACTION_BTN_BASE = `inline-flex min-h-11 cursor-pointer items-center justify-center rounded-lg border px-3.5 py-2 text-xs font-semibold [word-break:keep-all] transition-[background-color,border-color,color,transform] duration-150 enabled:active:scale-[0.98] motion-reduce:transition-none motion-reduce:transform-none ${FOCUS_RING}`;
const ACTION_LINK_CLASS = `${ACTION_BTN_BASE} border-line bg-card text-fg hover:border-line-strong hover:bg-raised`;
const PRIMARY_BTN_CLASS = `${ACTION_BTN_BASE} border-accent bg-accent text-on-accent hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60`;

type PathScenarioId = "lan-direct" | "stun-direct" | "turn-relay-guard";

interface PathScenarioSpec {
  readonly id: PathScenarioId;
  readonly labelKo: string;
  readonly localIce: IceCandidateKind;
  readonly remoteIce: IceCandidateKind;
  readonly sameLan: boolean;
}

const PATH_SCENARIOS: readonly PathScenarioSpec[] = Object.freeze([
  Object.freeze({
    id: "lan-direct",
    labelKo: "같은 Wi-Fi 직결",
    localIce: "host",
    remoteIce: "host",
    sameLan: true,
  }),
  Object.freeze({
    id: "stun-direct",
    labelKo: "외부 무료 STUN 직결",
    localIce: "srflx",
    remoteIce: "srflx",
    sameLan: false,
  }),
  Object.freeze({
    id: "turn-relay-guard",
    labelKo: "대칭 NAT (TURN 차단 검증)",
    localIce: "relay",
    remoteIce: "srflx",
    sameLan: false,
  }),
]);

const TRANSPORT_PATH_LABELS_KO: Readonly<
  Record<"lan-host-direct" | "stun-direct-p2p" | "turn-control-only" | "local-fallback", string>
> = Object.freeze({
  "lan-host-direct": "같은 Wi-Fi 직접 연결",
  "stun-direct-p2p": "외부 직접 연결(STUN)",
  "turn-control-only": "제어 신호 전용 중계",
  "local-fallback": "이 기기에서 직접 처리",
});

const FALLBACK_TARGET_LABELS_KO: Readonly<Record<"local-webgpu" | "local-wasm64", string>> = Object.freeze({
  "local-webgpu": "이 기기 그래픽 엔진(WebGPU)",
  "local-wasm64": "이 기기 CPU 엔진(Wasm64)",
});

interface LocalBridgeHealthResult {
  readonly status: "idle" | "checking" | "connected" | "unreachable";
  readonly pairingCode: string | null;
  readonly gpuName: string | null;
  readonly ollamaReachable: boolean;
  readonly ollamaModels: readonly string[];
  readonly tokenVerified: boolean | null;
  readonly messageKo: string;
}

const INITIAL_BRIDGE_STATE: LocalBridgeHealthResult = Object.freeze({
  status: "idle",
  pairingCode: null,
  gpuName: null,
  ollamaReachable: false,
  ollamaModels: Object.freeze([]),
  tokenVerified: null,
  messageKo: "내 PC에서 브리지를 켠 뒤 버튼을 누르면 127.0.0.1:48124 상태와 설치된 Ollama 모델을 확인합니다.",
});

const OFFLOAD_PILLARS = Object.freeze([
  Object.freeze({
    id: "home-idle-gpu",
    stepKo: "01 · 남는 집 PC GPU",
    badgeKo: "E2EE 직결 · 원고 미유출",
    titleKo: "내 집 PC 남는 GPU로 4K 타일·3D 렌더 분산",
    descriptionKo:
      "외출 중 노트북·태블릿에서 10초 QR 또는 동일 계정 인증으로 집 데스크톱의 GPU(WebGPU · Blender Cycles)에 암호화 WebRTC 직결로 작업을 넘깁니다. 미공개 원고는 외부 클라우드에 올리지 않습니다.",
  }),
  Object.freeze({
    id: "local-ollama-llama",
    stepKo: "02 · 로컬 AI (Ollama / LLaMA)",
    badgeKo: "API 요금 ₩0 · 오프라인 우선",
    titleKo: "로컬 AI(Ollama · LLaMA) + 브라우저 WebGPU 우선",
    descriptionKo:
      "내 PC에서 실행 중인 Ollama · LLaMA 로컬 모델과 브라우저 WebGPU를 클라우드 API보다 먼저 사용해 대사 다듬기·콘티 보조를 API 요금 ₩0으로 처리합니다.",
  }),
  Object.freeze({
    id: "zero-overage-stun-turn",
    stepKo: "03 · 무료 STUN/TURN 0원 방어",
    badgeKo: "800GB 컷오프 · 900초 TTL",
    titleKo: "무제한 무료 STUN 우선 · TURN 초과 과금 ₩0 차단",
    descriptionKo:
      "무제한 무료 Cloudflare STUN 직결을 우선하고, 대칭 NAT 릴레이도 월 1,000GB 무료 구간 중 800GB(80%) 안전 상한·15분(900초) 단기 자격·4K 바이너리 차단으로 초과 시 자동 STUN 강등합니다.",
  }),
]);

export function HomeGpuLocalAiOffloadCard(): ReactElement {
  const uid = useId();
  const inRouter = useInRouterContext();
  const [scenarioId, setScenarioId] = useState<PathScenarioId>("stun-direct");
  const [pairTokenInput, setPairTokenInput] = useState("");
  const [copiedCommand, setCopiedCommand] = useState(false);
  const [bridgeState, setBridgeState] = useState<LocalBridgeHealthResult>(INITIAL_BRIDGE_STATE);
  const activeFetchRef = useRef<AbortController | null>(null);

  useEffect(() => () => {
    activeFetchRef.current?.abort();
  }, []);

  const activeScenario = useMemo(
    () => PATH_SCENARIOS.find((item) => item.id === scenarioId) ?? PATH_SCENARIOS[1]!,
    [scenarioId],
  );

  const liveEvaluation = useMemo(() => {
    const turnGuard = guardP2pPayloadAgainstPaidTurn({
      localCandidateType: activeScenario.localIce,
      remoteCandidateType: activeScenario.remoteIce,
      channel: "tiles",
      payloadKind: "tile-binary",
      payloadBytes: HOME_P2P_MAX_CHUNK_BYTES,
      chunkBytes: HOME_P2P_MAX_CHUNK_BYTES,
      e2eeVerified: true,
      monthlyTurnUsedGb: 120,
      monthlyTurnSafetyCeilingGb: TURN_FREE_SAFETY_CEILING_GB,
    });
    const viewportPreview = buildHardwareViewportPreviewPlan({
      supportedHardwareCodecs: ["AV1", "VP9", "H.264"],
      targetWidth: 1920,
      targetHeight: 1080,
      targetFps: 60,
      localIceCandidateType: activeScenario.localIce,
      remoteIceCandidateType: activeScenario.remoteIce,
    });
    const pairingPlan = planEffortlessHomePairing({
      localAccountId: "creator-local",
      targetPeerScope: "same-account-device",
      presenceDevices: [],
      sameLanDetected: activeScenario.sameLan,
    });
    return { turnGuard, viewportPreview, pairingPlan };
  }, [activeScenario]);

  const handleCopyCommand = (): void => {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(BRIDGE_SERVE_COMMAND).catch(() => undefined);
    }
    setCopiedCommand(true);
  };

  const handleCheckLocalBridge = async (): Promise<void> => {
    activeFetchRef.current?.abort();
    const controller = new AbortController();
    activeFetchRef.current = controller;
    const timer = globalThis.setTimeout(() => controller.abort(), BRIDGE_FETCH_TIMEOUT_MS);

    setBridgeState({
      status: "checking",
      pairingCode: null,
      gpuName: null,
      ollamaReachable: false,
      ollamaModels: [],
      tokenVerified: null,
      messageKo: "로컬 PC 브리지(127.0.0.1:48124) 응답을 확인하는 중입니다…",
    });

    try {
      const headers: Record<string, string> = { Accept: "application/json" };
      const trimmedToken = pairTokenInput.trim();
      if (trimmedToken.length > 0) {
        headers["X-ToonStudio-Pair-Token"] = trimmedToken;
      }

      const response = await globalThis.fetch(LOCAL_BRIDGE_HEALTH_URL, {
        method: "GET",
        headers,
        signal: controller.signal,
      });

      if (!response.ok) {
        setBridgeState({
          status: "unreachable",
          pairingCode: null,
          gpuName: null,
          ollamaReachable: false,
          ollamaModels: [],
          tokenVerified: null,
          messageKo: `로컬 브리지가 HTTP ${response.status} 오류를 반환했습니다. 허용된 도메인인지 확인해 주세요.`,
        });
        return;
      }

      const data = (await response.json()) as {
        ok?: boolean;
        pairingCode?: string;
        gpu?: { name?: string };
        ollama?: { reachable?: boolean; modelNames?: string[]; models?: Array<{ name?: string }> };
        tokenVerified?: boolean;
      };

      const modelNames = Array.isArray(data.ollama?.modelNames)
        ? data.ollama.modelNames.filter((item): item is string => typeof item === "string")
        : Array.isArray(data.ollama?.models)
          ? data.ollama.models
              .map((entry) => entry?.name)
              .filter((item): item is string => typeof item === "string")
          : [];
      const ollamaReachable = Boolean(data.ollama?.reachable);
      const pairingCode = typeof data.pairingCode === "string" ? data.pairingCode : null;
      const gpuName = typeof data.gpu?.name === "string" ? data.gpu.name : "감지된 로컬 GPU";
      const tokenVerified = typeof data.tokenVerified === "boolean" ? data.tokenVerified : null;

      setBridgeState({
        status: "connected",
        pairingCode,
        gpuName,
        ollamaReachable,
        ollamaModels: modelNames,
        tokenVerified,
        messageKo: ollamaReachable
          ? `로컬 브리지 연결됨(${pairingCode ?? "세션 확인"}) · GPU: ${gpuName} · Ollama 모델 ${modelNames.length}종 준비`
          : `로컬 브리지 연결됨(${pairingCode ?? "세션 확인"}) · GPU: ${gpuName} · Ollama 미실행(ollama serve 필요)`,
      });
    } catch {
      setBridgeState({
        status: "unreachable",
        pairingCode: null,
        gpuName: null,
        ollamaReachable: false,
        ollamaModels: [],
        tokenVerified: null,
        messageKo: "로컬 브리지(127.0.0.1:48124)에 닿지 않았습니다. 내 PC 터미널에서 `npx toonstudio gpu-pair --serve`를 먼저 실행해 주세요.",
      });
    } finally {
      globalThis.clearTimeout(timer);
      if (activeFetchRef.current === controller) {
        activeFetchRef.current = null;
      }
    }
  };

  const { turnGuard, viewportPreview, pairingPlan } = liveEvaluation;

  return (
    <section
      aria-labelledby={`${uid}-home-gpu-offload-title`}
      data-home-gpu-offload-card="true"
      className="rounded-2xl border border-line bg-card p-5 shadow-sm sm:p-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-3xl space-y-1.5">
          <h2
            id={`${uid}-home-gpu-offload-title`}
            className="text-lg font-bold tracking-tight text-fg sm:text-xl [text-wrap:balance] [word-break:keep-all]"
          >
            내 집 PC 남는 GPU · 로컬 AI(Ollama/LLaMA) + 무료 STUN/TURN 0원 방어 구조
          </h2>
          <p className="text-xs leading-relaxed text-fg-2 sm:text-sm [word-break:keep-all]">
            보조 기기뿐 아니라 집에 켜 둔 데스크톱 GPU와 로컬 AI(Ollama/LLaMA)까지 한 흐름으로 묶어
            클라우드 서버 부담을 줄이고, TURN 릴레이는 무료 한도 안에서만 동작하도록 자동 강등 가드를 적용합니다.
          </p>
        </div>

        <span className="inline-flex shrink-0 items-center rounded-md border border-good bg-good-soft px-2.5 py-1 text-xs font-semibold tabular-nums text-good">
          초과 과금 ₩{turnGuard.overageCostKrw} · STUN 우선
        </span>
      </div>

      <div className="mt-4 grid gap-3 md:grid-cols-3">
        {OFFLOAD_PILLARS.map((pillar) => (
          <article
            key={pillar.id}
            className="flex flex-col gap-2 rounded-xl border border-line bg-panel p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-bold tabular-nums text-fg-3">
                {pillar.stepKo}
              </span>
              <span className="rounded-md border border-accent bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent">
                {pillar.badgeKo}
              </span>
            </div>
            <h3 className="text-sm font-bold text-fg [word-break:keep-all]">
              {pillar.titleKo}
            </h3>
            <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
              {pillar.descriptionKo}
            </p>
          </article>
        ))}
      </div>

      {/* 1줄 로컬 브리지 실행 & 명시적 클릭 전용 연결 확인 */}
      <div className="mt-4 grid gap-3 lg:grid-cols-2">
        <div
          data-local-bridge-console="true"
          className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-panel p-4"
        >
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-fg [word-break:keep-all]">
                집 PC 로컬 GPU · Ollama 브리지 1줄 실행
              </h3>
              <span className="rounded-md border border-good bg-good-soft px-2 py-0.5 text-[11px] font-semibold tabular-nums text-good">
                127.0.0.1 전용 · ₩0
              </span>
            </div>
            <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
              외부 네트워크에 열지 않고 내 PC 루프백에서만 동작합니다. 아래 명령을 실행한 뒤 연결 확인 버튼을 눌러 보세요.
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-card px-3 py-2">
            <code
              data-bridge-command="true"
              className="font-mono text-xs font-semibold text-fg"
            >
              {BRIDGE_SERVE_COMMAND}
            </code>
            <button
              type="button"
              data-copy-gpu-bridge-cmd="true"
              onClick={handleCopyCommand}
              className={ACTION_LINK_CLASS}
            >
              {copiedCommand ? "명령 복사됨" : "명령 복사"}
            </button>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <label htmlFor={`${uid}-pair-token`} className="min-w-44 flex-1 space-y-1">
              <span className="block text-[11px] font-semibold text-fg-3 [word-break:keep-all]">
                세션 페어링 토큰 (선택 · 채팅 인증 확인)
              </span>
              <input
                id={`${uid}-pair-token`}
                type="password"
                autoComplete="off"
                value={pairTokenInput}
                onChange={(event) => setPairTokenInput(event.target.value)}
                placeholder="터미널의 X-ToonStudio-Pair-Token"
                className={`min-h-11 w-full rounded-lg border border-line bg-card px-3 text-xs text-fg ${FOCUS_RING}`}
              />
            </label>
            <button
              type="button"
              data-check-local-bridge-btn="true"
              disabled={bridgeState.status === "checking"}
              onClick={() => void handleCheckLocalBridge()}
              className={PRIMARY_BTN_CLASS}
            >
              {bridgeState.status === "checking" ? "확인 중…" : "로컬 브리지 연결 확인"}
            </button>
          </div>

          <div
            role="status"
            aria-live="polite"
            data-local-bridge-status={bridgeState.status}
            className="rounded-lg border border-line bg-card px-3 py-2.5 text-xs leading-relaxed text-fg-2 [word-break:keep-all]"
          >
            <p className="font-semibold text-fg">{bridgeState.messageKo}</p>
            {bridgeState.status === "connected" ? (
              <p className="mt-1 text-[11px] tabular-nums text-fg-3">
                {bridgeState.ollamaModels.length > 0
                  ? `설치된 로컬 모델: ${bridgeState.ollamaModels.join(", ")}`
                  : "설치된 모델이 없으면 터미널에서 `ollama pull qwen2.5:7b`를 실행하세요."}
                {bridgeState.tokenVerified !== null
                  ? ` · 토큰 검증: ${bridgeState.tokenVerified ? "일치" : "불일치"}`
                  : ""}
              </p>
            ) : null}
          </div>
        </div>

        {/* 실시간 STUN 우선 · 0원 TURN 가드 및 3D 뷰포트 협상 시뮬레이터 */}
        <div
          data-p2p-guard-evaluator="true"
          className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-panel p-4"
        >
          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-fg [word-break:keep-all]">
                실시간 STUN 우선 · 0원 TURN 가드 검증
              </h3>
              <span
                data-guard-decision-code={turnGuard.code}
                className={`rounded-md border px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                  turnGuard.allowed
                    ? "border-good bg-good-soft text-good"
                    : "border-line bg-warning-soft text-warn"
                }`}
              >
                {turnGuard.allowed ? "직결 승인 · ₩0" : "TURN 차단 · 이 기기에서 처리 ₩0"}
              </span>
            </div>
            <p className="text-xs leading-relaxed text-fg-2 [word-break:keep-all]">
              네트워크 경로별 4K 타일 전송(64KB 청크)과 3D 뷰포트 스트림 허용 여부를 실제 가드 엔진으로 확인합니다.
            </p>
          </div>

          <div
            role="group"
            aria-label="네트워크 경로별 0원 가드 검증"
            className="flex flex-wrap gap-1.5"
          >
            {PATH_SCENARIOS.map((scenario) => {
              const selected = scenario.id === activeScenario.id;
              return (
                <button
                  key={scenario.id}
                  type="button"
                  aria-pressed={selected}
                  data-p2p-scenario={scenario.id}
                  onClick={() => setScenarioId(scenario.id)}
                  className={
                    selected
                      ? `${ACTION_BTN_BASE} border-accent bg-accent text-on-accent`
                      : ACTION_LINK_CLASS
                  }
                >
                  {scenario.labelKo}
                </button>
              );
            })}
          </div>

          <dl className="grid gap-2 rounded-lg border border-line bg-card p-3 text-xs tabular-nums">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="font-semibold text-fg-3">전송 경로 · 무료 상한</dt>
              <dd className="font-semibold text-fg" data-transport-path={turnGuard.transportPath}>
                {TRANSPORT_PATH_LABELS_KO[turnGuard.transportPath]} · 월 {TURN_FREE_SAFETY_CEILING_GB}/{TURN_FREE_MONTHLY_LIMIT_GB}GB 캡
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="font-semibold text-fg-3">3D 프리뷰 협상</dt>
              <dd
                className="font-semibold text-fg"
                data-viewport-preview-summary="true"
                data-fallback-target={viewportPreview.enabled ? undefined : (viewportPreview.fallbackTarget ?? "local-webgpu")}
              >
                {viewportPreview.enabled
                  ? `${viewportPreview.selectedCodec} ${viewportPreview.width}×${viewportPreview.height}@${viewportPreview.fps}fps`
                  : `릴레이 차단 → ${FALLBACK_TARGET_LABELS_KO[viewportPreview.fallbackTarget ?? "local-webgpu"]}`}
              </dd>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <dt className="font-semibold text-fg-3">포트포워딩·IP 입력</dt>
              <dd className="font-semibold text-fg">
                {pairingPlan.requiresPortForwardingOrIpInput ? "필요" : "불필요"} · 예상 지연 {pairingPlan.estimatedLatencyMs}ms
              </dd>
            </div>
          </dl>

          <p className="text-[11px] leading-relaxed text-fg-2 [word-break:keep-all]">
            {turnGuard.reason} {viewportPreview.notes}
          </p>
        </div>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-panel px-4 py-3">
        <p className="text-xs leading-relaxed text-fg-2 tabular-nums [word-break:keep-all]">
          4K 영상·렌더 타일 바이너리는 TURN 릴레이를 통과하지 못하며, 직결이 어려우면 WebGPU로 이 기기에서 바로 처리합니다.
        </p>
        <div className="flex flex-wrap items-center gap-2">
          {inRouter ? (
            <>
              <Link
                href="/integrations"
                className={ACTION_LINK_CLASS}
                data-devices-integrations-link="true"
              >
                로컬 Ollama · CLI 연동 안내
              </Link>
              <Link
                href="/about/technology/infrastructure"
                className={ACTION_LINK_CLASS}
                data-devices-infra-guide-link="true"
              >
                분산 인프라 · 0원 방어 구성도 보기
              </Link>
            </>
          ) : (
            <>
              <a
                href="/integrations"
                className={ACTION_LINK_CLASS}
                data-devices-integrations-link="true"
              >
                로컬 Ollama · CLI 연동 안내
              </a>
              <a
                href="/about/technology/infrastructure"
                className={ACTION_LINK_CLASS}
                data-devices-infra-guide-link="true"
              >
                분산 인프라 · 0원 방어 구성도 보기
              </a>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
