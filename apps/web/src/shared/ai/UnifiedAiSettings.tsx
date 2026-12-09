import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Cloud,
  ExternalLink,
  Search,
  Settings2,
  ShieldCheck,
  Compass,
  WalletCards,
  Layers,
  X,
  Zap,
} from "lucide-react";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useT } from "@/shared/lib/i18n";

import "./ai-status-i18n";
import { isOpenRouterConnection, openRouterConnectionPrivacyIssue } from "./ai-data-transfer-policy";
import {
  connectionFromFreeAiPreset,
  FREE_AI_PRESETS,
  freeAiConnectionPolicyIssue,
  freeAiConnectionSetupIssue,
  type FreeAiPreset,
} from "./free-ai-policy";
import {
  applyByokPresetToWizard,
  STUDIO_AI_BYOK_PROVIDER_PRESETS,
} from "./studio-ai-byok-wizard-adapter";
import { AiCapabilityStatusBoard } from "./AiCapabilityStatusBoard";
import { AiQuickKeyPanel } from "./AiQuickKeyPanel";
import { getFreeAiPoolStatus, type FreeAiPoolStatus } from "./free-ai-pool-status";
import { SERVER_PROVIDER_LABELS } from "./unified-ai-provider-labels";
import {
  getUserAiSnapshot,
  setUserAiConfiguration,
  userAiConnectionsForCapability,
  useUserAi,
} from "./user-ai-store";
import {
  isUserAiQuotaExhaustion,
  userAiJson,
  UserAiTransportError,
} from "./user-ai-transport";
import {
  EMPTY_AI_CONNECTION,
  resolvedUserAiRoutes,
  userAiConnectionApiKeys,
  userAiConnectionModels,
  userAiRoutingSettings,
  USER_AI_CAPABILITIES,
  withPaidAutoUseChoice,
  type UserAiCapability,
  type UserAiConfiguration,
  type UserAiConnection,
  type UserAiRoutingMode,
  type UserAiServerProviderId,
} from "./user-ai-types";

const UnifiedAiAdvancedSettings = lazy(async () => {
  const module = await import("./UnifiedAiAdvancedSettings");
  return { default: module.UnifiedAiAdvancedSettings };
});

const INPUT = "min-h-11 w-full rounded-xl border border-line bg-panel px-3 py-2 text-sm text-fg outline-none transition-colors placeholder:text-fg-3 focus:border-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const BUTTON = "inline-flex min-h-11 items-center justify-center gap-2 rounded-xl border border-line px-4 py-2 text-sm font-semibold text-fg transition-colors hover:bg-raised focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-40";
const PRIMARY_BUTTON = `${BUTTON} border-accent bg-accent text-on-accent hover:bg-accent/90`;
const QUIET_BUTTON = `${BUTTON} border-transparent px-3 text-fg-2 hover:border-line`;

const CAPABILITY_LABELS: Readonly<Record<UserAiCapability, string>> = Object.freeze({
  text: "글·대사·번역",
  image: "이미지 생성·편집",
  inference: "영상·미디어",
  "three-d": "2D↔3D",
});

const ROUTING_MODES: ReadonlyArray<{
  id: UserAiRoutingMode;
  title: string;
  description: string;
  recommended?: boolean;
}> = Object.freeze([
  {
    id: "automatic",
    title: "자동 추천",
    description: "등록한 내 키를 먼저 쓰고, 키가 없거나 막히면 ToonStudio AI(고성능 → 무료)로 자동으로 이어서 실행해요.",
    recommended: true,
  },
  {
    id: "priority",
    title: "내가 정한 순서",
    description: "ToonStudio AI와 내 키 중 무엇을 먼저 쓸지 직접 정해요.",
  },
  {
    id: "manual",
    title: "하나만 고정",
    description: "기능마다 지정한 AI, 키, 모델만 사용하고 다른 경로로 넘어가지 않아요.",
  },
]);

type SettingsView = "start" | "order" | "advanced";
type WizardStep = "choose" | "credentials" | "done";
type PoolState =
  | { mode: "loading" }
  | { mode: "ready"; status: FreeAiPoolStatus }
  | { mode: "error" };

type PresetId = FreeAiPreset["id"];

const PRESET_DISPLAY: Readonly<Record<PresetId, {
  name: string;
  description: string;
  recommended?: boolean;
  badge?: string;
}>> = Object.freeze({
  "openrouter-free": {
    name: "OpenRouter",
    description: "여러 무료 텍스트 모델을 하나의 키로 간단히 사용해요.",
    recommended: true,
    badge: "가장 쉬움",
  },
  "gemini-free": {
    name: "Google Gemini",
    description: "Google AI Studio 키로 대사·요약·이미지 이해 작업을 연결해요.",
    recommended: true,
    badge: "추천",
  },
  "groq-free": {
    name: "Groq",
    description: "빠른 텍스트 생성과 대사 초안 작업에 적합해요.",
    recommended: true,
    badge: "빠름",
  },
  "mistral-free": {
    name: "Mistral",
    description: "글쓰기와 문서 이해에 사용할 무료 모드 키를 연결해요.",
  },
  "sambanova-free": {
    name: "SambaNova",
    description: "대형 오픈 모델의 무료 사용량을 활용해요.",
  },
  "zai-free": {
    name: "Z.AI",
    description: "무료 Flash 모델을 글·기획 작업에 연결해요.",
  },
  "qwen-beijing-free": {
    name: "Qwen",
    description: "Alibaba Model Studio 무료 할당량과 워크스페이스 주소를 연결해요.",
  },
  "siliconflow-free": {
    name: "SiliconFlow",
    description: "가격표상 무료인 텍스트 모델을 사용해요.",
  },
  "huggingface-free": {
    name: "Hugging Face",
    description: "계정에 포함된 소액 무료 추론 크레딧을 사용해요.",
  },
  "cerebras-free": {
    name: "Cerebras",
    description: "개발자 무료 범위의 빠른 텍스트 모델을 연결해요.",
  },
  "custom-cloud": {
    name: "기타 AI 서비스",
    description: "공개 HTTPS API 주소, 모델과 내 키를 직접 입력해요.",
    badge: "고급",
  },
});

function useFreeAiPoolState(): PoolState {
  const [pool, setPool] = useState<PoolState>({ mode: "loading" });
  useEffect(() => {
    const controller = new AbortController();
    void getFreeAiPoolStatus(controller.signal)
      .then((status) => setPool({ mode: "ready", status }))
      .catch(() => {
        if (!controller.signal.aborted) setPool({ mode: "error" });
      });
    return () => controller.abort();
  }, []);
  return pool;
}

function capabilityList(connection: UserAiConnection): UserAiCapability[] {
  return USER_AI_CAPABILITIES.filter((capability) =>
    userAiConnectionModels(connection, capability).length > 0,
  );
}

function connectionIsReady(connection: UserAiConnection): boolean {
  return capabilityList(connection).some((capability) =>
    resolvedUserAiRoutes(connection, capability).some((route) => freeAiConnectionPolicyIssue(route, capability) === null),
  );
}

function orderedConnections(configuration: UserAiConfiguration): UserAiConnection[] {
  return [...configuration.connections].sort((left, right) =>
    (left.priority ?? 100) - (right.priority ?? 100)
      || left.label.localeCompare(right.label),
  );
}

function poolProviderOrder(pool: PoolState, fallback: readonly UserAiServerProviderId[]): string[] {
  if (pool.mode !== "ready") return [...fallback];
  const labels = pool.status.selection.order.map((id) => {
    const provider = pool.status.providers.find((item) => item.id === id);
    return provider?.label ?? SERVER_PROVIDER_LABELS[id as UserAiServerProviderId] ?? id;
  });
  return labels.length ? labels : [...fallback].map((id) => SERVER_PROVIDER_LABELS[id]);
}

export interface UnifiedAiSettingsEntryCardProps {
  readonly source?: "studio" | "inference" | "account";
  readonly title?: string;
  readonly description?: string;
  readonly className?: string;
}

/** Compact status + one canonical entry point for embedded Studio surfaces. */
export function UnifiedAiSettingsEntryCard({
  source = "studio",
  title = "AI 연결과 사용 순서",
  description = "키 없이도 바로 쓰고, 내 키·사용 순서는 AI 설정 한 곳에서 관리해요.",
  className = "",
}: UnifiedAiSettingsEntryCardProps) {
  const snapshot = useUserAi();
  const connections = snapshot.configuration.connections.filter((connection) => connection.enabled !== false);
  const configured = connections.filter(connectionIsReady).length;
  const routing = userAiRoutingSettings(snapshot.configuration);
  return (
    <section
      data-unified-ai-entry-card="true"
      className={`rounded-2xl border border-line bg-panel/70 p-4 text-fg ${className}`}
      aria-label={title}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent" aria-hidden>
              <Layers size={18} />
            </span>
            <div>
              <h3 className="font-bold">{title}</h3>
              <p className="mt-0.5 text-xs text-fg-3">
                {configured > 0
                  ? `내 AI ${configured}개 연결됨 · ${ROUTING_MODES.find((item) => item.id === routing.mode)?.title}`
                  : "키 없이 ToonStudio AI로 바로 시작할 수 있어요"}
              </p>
            </div>
          </div>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-fg-2">{description}</p>
        </div>
        <a
          href={`/settings/ai?source=${source}`}
          className={`${PRIMARY_BUTTON} shrink-0`}
        >
          AI 설정 열기 <ChevronRight size={16} aria-hidden />
        </a>
      </div>
    </section>
  );
}

export function UnifiedAiSettings() {
  const snapshot = useUserAi();
  const pool = useFreeAiPoolState();
  const configuration = snapshot.configuration;
  const routing = userAiRoutingSettings(configuration);
  const [view, setView] = useState<SettingsView>("start");
  const [wizardOpen, setWizardOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState<WizardStep>("choose");
  const [providerSearch, setProviderSearch] = useState("");
  const [selectedPresetId, setSelectedPresetId] = useState<PresetId | null>(null);
  const [wizardLabel, setWizardLabel] = useState("");
  const [wizardBaseUrl, setWizardBaseUrl] = useState("");
  const [wizardApiKey, setWizardApiKey] = useState("");
  const [wizardModel, setWizardModel] = useState("");
  const [wizardCapability, setWizardCapability] = useState<UserAiCapability>("text");
  const [wizardConsent, setWizardConsent] = useState(false);
  const [showWizardSecret, setShowWizardSecret] = useState(false);
  const [wizardBusy, setWizardBusy] = useState(false);
  const [wizardError, setWizardError] = useState("");
  const [wizardResult, setWizardResult] = useState("");

  useEffect(() => {
    setWizardApiKey("");
    setShowWizardSecret(false);
  }, [snapshot.revision]);

  const connections = useMemo(() => orderedConnections(configuration), [configuration]);
  const readyConnections = useMemo(
    () => connections.filter((connection) => connection.enabled !== false && connectionIsReady(connection)),
    [connections],
  );
  const configuredPool = pool.mode === "ready" && pool.status.configured;
  const overallReady = configuredPool || readyConnections.length > 0;
  const hasPaidConnection = connections.some((connection) =>
    connection.enabled !== false && connection.costPolicy === "user-funded-byok",
  );
  // 유료 키 자동 사용이 켜져 있어도 자동 사용에 동의하지 않은 유료 키(예: AI 보조 카드에서 연결한 키)는 자동 경로에 들지 않는다.
  // "하나만 고정"에서는 고른 경로만 쓰고 이 동의를 보지 않으므로 이 안내를 띄우지 않는다(대신 고정한 유료 키를 알린다).
  const unconsentedPaidNames = routing.mode === "manual" ? [] : [...new Set(connections
    .filter((connection) => connection.enabled !== false && connection.costPolicy === "user-funded-byok" && connection.paidAutoUse !== true)
    .map((connection) => connection.label))];
  const pinnedPaidNames = routing.mode === "manual"
    ? [...new Set(USER_AI_CAPABILITIES
      .flatMap((capability) => userAiConnectionsForCapability(capability, configuration))
      .filter((route) => route.costPolicy === "user-funded-byok")
      .map((route) => route.label))]
    : [];
  const paidChoiceRef = useRef<HTMLDivElement>(null);
  // 결과 알림은 그 누름이 만든 설정에만 붙인다. 설정이 다시 바뀌면(동의 해제, 키 삭제·재연결 등) 알림 영역이 비어
  // 지난 결과가 남지 않고, 다음 누름에서는 같은 문구도 새로 써져 다시 읽힌다.
  const [paidUseAnnouncement, setPaidUseAnnouncement] = useState<{ readonly text: string; readonly revision: number } | null>(null);
  const choosePaidUse = (allowPaidFallback: boolean, preferPaidKeys: boolean) => {
    setUserAiConfiguration(withPaidAutoUseChoice(configuration, { allowPaidFallback, preferPaidKeys }));
  };
  const includeUnconsentedPaidKeys = () => {
    const names = unconsentedPaidNames.join(", ");
    choosePaidUse(true, routing.preferPaidKeys === true);
    setPaidUseAnnouncement({ text: `자동으로 쓰는 유료 키에 넣었어요: ${names}`, revision: getUserAiSnapshot().revision });
    // 누른 버튼은 안내와 함께 사라진다. 포커스를 잃지 않게 지금 고른 선택지로 옮긴다.
    paidChoiceRef.current?.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.focus({ preventScroll: true });
  };
  const readyCapabilities = new Set(readyConnections.flatMap(capabilityList));
  const managedTextState = pool.mode === "loading"
    ? "checking" as const
    : pool.mode === "ready" && pool.status.configured
      ? "ready" as const
      : "unavailable" as const;

  const updateRouting = (patch: Partial<typeof routing>) => {
    setUserAiConfiguration({
      ...configuration,
      routing: { ...routing, ...patch },
    });
  };

  const closeWizard = () => {
    setWizardOpen(false);
    setWizardStep("choose");
    setProviderSearch("");
    setSelectedPresetId(null);
    setWizardLabel("");
    setWizardBaseUrl("");
    setWizardApiKey("");
    setWizardModel("");
    setWizardCapability("text");
    setWizardConsent(false);
    setShowWizardSecret(false);
    setWizardBusy(false);
    setWizardError("");
    setWizardResult("");
  };

  const openWizard = () => {
    closeWizard();
    setWizardOpen(true);
  };

  const selectPreset = (preset: FreeAiPreset) => {
    const base = connectionFromFreeAiPreset(preset);
    const capability: UserAiCapability = preset.imageModel ? "image" : "text";
    const needsWorkspaceUrl = preset.baseUrl.includes("YOUR_WORKSPACE_ID");
    setSelectedPresetId(preset.id);
    setWizardLabel(PRESET_DISPLAY[preset.id].name);
    setWizardBaseUrl(needsWorkspaceUrl || preset.id === "custom-cloud" ? "" : base.baseUrl);
    setWizardApiKey("");
    setWizardModel(base.imageModel || base.textModel);
    setWizardCapability(capability);
    setWizardConsent(false);
    setShowWizardSecret(false);
    setWizardError("");
    setWizardResult("");
    setWizardStep("credentials");
  };

  const selectByokPreset = (presetId: string) => {
    const applied = applyByokPresetToWizard(presetId, {
      baseUrl: wizardBaseUrl,
      model: wizardModel,
    });
    if (!applied.found) {
      setWizardError("알 수 없는 BYOK 프리셋이에요.");
      return;
    }
    setWizardBaseUrl(applied.wizardBaseUrl);
    setWizardModel(applied.wizardModel);
    setWizardError("");
  };

  const saveWizardConnection = async () => {
    if (wizardBusy || !selectedPresetId) return;
    const startingRevision = getUserAiSnapshot().revision;
    setWizardBusy(true);
    setWizardError("");
    setWizardResult("");
    try {
      const preset = FREE_AI_PRESETS.find((item) => item.id === selectedPresetId);
      if (!preset) throw new Error("선택한 AI 서비스를 다시 선택해 주세요.");
      if (!wizardApiKey.trim()) throw new Error("API 키를 입력해 주세요.");
      if (!wizardModel.trim()) throw new Error("사용할 모델 이름을 입력해 주세요.");
      if (!wizardBaseUrl.trim()) throw new Error("공개 HTTPS API 주소를 입력해 주세요.");
      if (!wizardConsent) throw new Error("외부 전송과 비용 조건을 확인해 주세요.");

      const id = crypto.randomUUID();
      const apiKeyId = "key-1";
      const modelProfileId = "model-1";
      const connection: UserAiConnection = {
        ...structuredClone(EMPTY_AI_CONNECTION),
        ...connectionFromFreeAiPreset(preset),
        id,
        label: wizardLabel.trim() || PRESET_DISPLAY[preset.id].name,
        baseUrl: wizardBaseUrl.trim(),
        apiKey: wizardApiKey.trim(),
        textModel: wizardCapability === "text" ? wizardModel.trim() : "",
        imageModel: wizardCapability === "image" ? wizardModel.trim() : "",
        enabled: true,
        priority: Math.min(990, Math.max(10, (connections.length + 1) * 10)),
        apiKeys: [{
          id: apiKeyId,
          label: "기본 키",
          apiKey: wizardApiKey.trim(),
          openRouterFreeBillingConfirmed: preset.costPolicy === "openrouter-free" && wizardConsent,
          enabled: true,
          priority: 10,
        }],
        models: [{
          id: modelProfileId,
          label: wizardModel.trim(),
          model: wizardModel.trim(),
          capability: wizardCapability,
          enabled: true,
          priority: 10,
        }],
      };
      const route = resolvedUserAiRoutes(connection, wizardCapability)[0];
      if (!route) throw new Error("사용할 키와 모델을 확인해 주세요.");
      const policyIssue = freeAiConnectionSetupIssue(route, wizardCapability);
      if (policyIssue) throw new Error(policyIssue);

      let verificationMessage = "연결 정보를 확인하고 안전하게 저장했어요.";
      if (wizardCapability === "text") {
        const path = route.costPolicy === "openrouter-free" ? "/key" : "/models";
        try {
          await userAiJson("text", path, undefined, { connection: route, connectionId: connection.id, maxBytes: 1024 * 1024 });
          verificationMessage = "API 키 확인까지 완료했어요.";
        } catch (error) {
          if (error instanceof UserAiTransportError && error.code === "authentication") {
            throw new Error("키를 확인해 주세요. 입력한 API 키로 인증할 수 없어요.", { cause: error });
          }
          verificationMessage = isUserAiQuotaExhaustion(error)
            ? "키는 저장했지만 현재 무료 사용량이 소진되어 있어요."
            : "키를 저장했어요. 공급자의 브라우저 연결 제한 때문에 자동 확인은 완료하지 못했어요.";
        }
      }

      if (getUserAiSnapshot().revision !== startingRevision) {
        throw new Error("연결 확인 중 AI 설정이 변경됐어요. 키를 다시 입력해 주세요.");
      }

      const assignments = { ...configuration.assignments };
      const routeAssignments = {
        text: configuration.routeAssignments?.text ?? null,
        image: configuration.routeAssignments?.image ?? null,
        inference: configuration.routeAssignments?.inference ?? null,
        "three-d": configuration.routeAssignments?.["three-d"] ?? null,
      };
      if (!assignments[wizardCapability]) {
        assignments[wizardCapability] = connection.id;
        routeAssignments[wizardCapability] = {
          connectionId: connection.id,
          apiKeyId,
          modelId: modelProfileId,
        };
      }
      setUserAiConfiguration({
        ...configuration,
        connections: [...configuration.connections, connection],
        assignments,
        routeAssignments,
      });
      setWizardApiKey("");
      setShowWizardSecret(false);
      setWizardResult([verificationMessage, openRouterConnectionPrivacyIssue(route)].filter(Boolean).join(" "));
      setWizardStep("done");
    } catch (error) {
      setWizardError(error instanceof Error ? error.message : "AI 연결을 저장하지 못했어요.");
    } finally {
      setWizardBusy(false);
    }
  };

  const moveServerProvider = (id: UserAiServerProviderId, direction: -1 | 1) => {
    const order = [...routing.serverProviderOrder];
    const index = order.indexOf(id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target]!, order[index]!];
    updateRouting({ serverProviderOrder: order });
  };

  const moveConnection = (id: string, direction: -1 | 1) => {
    const order = orderedConnections(configuration);
    const index = order.findIndex((connection) => connection.id === id);
    const target = index + direction;
    if (index < 0 || target < 0 || target >= order.length) return;
    [order[index], order[target]] = [order[target]!, order[index]!];
    const priorities = new Map(order.map((connection, position) => [connection.id, (position + 1) * 10]));
    setUserAiConfiguration({
      ...configuration,
      connections: configuration.connections.map((connection) => ({
        ...connection,
        priority: priorities.get(connection.id) ?? connection.priority ?? 100,
      })),
    });
  };

  const presetResults = useMemo(() => {
    const query = providerSearch.trim().toLocaleLowerCase();
    const order = [...FREE_AI_PRESETS].sort((left, right) => {
      const leftRank = PRESET_DISPLAY[left.id].recommended ? 0 : left.id === "custom-cloud" ? 2 : 1;
      const rightRank = PRESET_DISPLAY[right.id].recommended ? 0 : right.id === "custom-cloud" ? 2 : 1;
      return leftRank - rightRank || PRESET_DISPLAY[left.id].name.localeCompare(PRESET_DISPLAY[right.id].name);
    });
    if (!query) return order;
    return order.filter((preset) => {
      const meta = PRESET_DISPLAY[preset.id];
      return `${meta.name} ${meta.description} ${preset.label}`.toLocaleLowerCase().includes(query);
    });
  }, [providerSearch]);

  const selectedPreset = selectedPresetId
    ? FREE_AI_PRESETS.find((preset) => preset.id === selectedPresetId) ?? null
    : null;
  const selectedMeta = selectedPreset ? PRESET_DISPLAY[selectedPreset.id] : null;
  const showEndpointField = selectedPreset?.id === "custom-cloud"
    || Boolean(selectedPreset?.baseUrl.includes("YOUR_WORKSPACE_ID"));
  const showModelField = selectedPreset?.id === "custom-cloud"
    || !selectedPreset?.textModel
    || !selectedPreset?.imageModel && wizardCapability === "image";

  return (
    <section
      data-unified-ai-settings="true"
      className="space-y-6 text-fg"
      aria-label="통합 AI 설정"
    >
      <header className="overflow-hidden rounded-3xl border border-line bg-panel/70">
        <div className="relative p-5 sm:p-7">
          <div className="pointer-events-none absolute -right-12 -top-16 size-52 rounded-full bg-accent/10 blur-3xl" aria-hidden />
          <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-2xl">
              <p className="eyebrow flex items-center gap-2 text-accent">
                <Compass size={14} aria-hidden /> AI QUICK SETUP
              </p>
              <h2 className="mt-2 text-2xl font-bold tracking-tight sm:text-3xl">
                {overallReady ? "AI를 사용할 준비가 됐어요" : "AI 연결을 시작해 볼까요?"}
              </h2>
              <p className="mt-2 text-sm leading-6 text-fg-2">
                키 없이도 모든 AI 기능을 바로 쓸 수 있어요. 내 키를 붙여 넣으면 그 키를 먼저 쓰고, 모델·경로 같은 기술 설정은 고급 설정에만 있어요.
              </p>
            </div>
            <div className="grid min-w-[260px] grid-cols-2 gap-2 rounded-2xl border border-line bg-card/60 p-3">
              <div className="rounded-xl bg-panel p-3">
                <span className="text-xs text-fg-3">내 AI 연결</span>
                <strong className="mt-1 block text-xl">{readyConnections.length}개</strong>
              </div>
              <div className="rounded-xl bg-panel p-3">
                <span className="text-xs text-fg-3">사용 방식</span>
                <strong className="mt-1 block text-sm">{ROUTING_MODES.find((item) => item.id === routing.mode)?.title}</strong>
              </div>
            </div>
          </div>
        </div>
        <div className="grid grid-cols-3 border-t border-line" aria-label="AI 설정 메뉴" role="tablist">
          <SettingsTab active={view === "start"} icon={<Layers size={16} />} label="시작하기" onClick={() => setView("start")} />
          <SettingsTab active={view === "order"} icon={<Zap size={16} />} label="AI 사용 순서" onClick={() => setView("order")} />
          <SettingsTab active={view === "advanced"} icon={<Settings2 size={16} />} label="고급 설정" onClick={() => setView("advanced")} />
        </div>
      </header>

      {snapshot.notice && (
        <p className="rounded-xl border border-line bg-panel/50 px-4 py-3 text-xs leading-5 text-fg-2" role="status">
          {snapshot.notice}
        </p>
      )}

      {view === "start" && (
        <div className="space-y-6">
          {wizardOpen ? (
            <ConnectionWizard
              step={wizardStep}
              providerSearch={providerSearch}
              presetResults={presetResults}
              selectedPreset={selectedPreset}
              selectedMeta={selectedMeta}
              label={wizardLabel}
              baseUrl={wizardBaseUrl}
              apiKey={wizardApiKey}
              model={wizardModel}
              capability={wizardCapability}
              consent={wizardConsent}
              showSecret={showWizardSecret}
              busy={wizardBusy}
              error={wizardError}
              result={wizardResult}
              showEndpointField={showEndpointField}
              showModelField={showModelField}
              onClose={closeWizard}
              onSearchChange={setProviderSearch}
              onSelectPreset={selectPreset}
              onApplyByokPreset={selectByokPreset}
              byokPresets={STUDIO_AI_BYOK_PROVIDER_PRESETS}
              onBack={() => {
                setWizardStep("choose");
                setWizardError("");
                setWizardApiKey("");
                setShowWizardSecret(false);
              }}
              onLabelChange={setWizardLabel}
              onBaseUrlChange={setWizardBaseUrl}
              onApiKeyChange={(value) => { setWizardApiKey(value); setWizardConsent(false); }}
              onModelChange={setWizardModel}
              onCapabilityChange={(value) => {
                setWizardCapability(value);
                setWizardModel("");
              }}
              onConsentChange={setWizardConsent}
              onShowSecretChange={setShowWizardSecret}
              onSave={() => void saveWizardConnection()}
            />
          ) : (
            <AiQuickKeyPanel
              poolStatus={pool.mode === "ready" ? pool.status : null}
              poolCheckFailed={pool.mode === "error"}
              onOpenAdvancedWizard={openWizard}
            />
          )}
          <AiCapabilityStatusBoard
            managedText={managedTextState}
            userText={readyCapabilities.has("text")}
            userImage={readyCapabilities.has("image")}
            userInference={readyCapabilities.has("inference")}
            userThreeD={readyCapabilities.has("three-d")}
          />

          <RoutingModeSection routingMode={routing.mode} onChange={(mode) => updateRouting({ mode })} />

          <section className="space-y-3 rounded-2xl border border-line bg-panel/50 p-4 sm:p-5" aria-labelledby="paid-ai-title">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-warn/10 text-warn" aria-hidden>
                <WalletCards size={19} />
              </span>
              <div>
                <h3 id="paid-ai-title" className="font-bold">유료 키 자동 사용</h3>
                <p className="mt-1 text-sm leading-6 text-fg-2">Claude·OpenAI처럼 비용이 드는 내 키를 자동 경로에서 쓸지 정해요. 키를 등록하며 비용 청구를 확인하면 그 키에 켜지고, 여기서 고르면 지금 등록한 유료 키 모두에 적용돼요.</p>
              </div>
            </div>
            <div ref={paidChoiceRef} className="grid gap-2 sm:grid-cols-3" role="radiogroup" aria-label="유료 AI 자동 사용">
              <label className={`cursor-pointer rounded-xl border p-3 ${!routing.allowPaidFallback ? "border-accent bg-accent/5" : "border-line"}`}>
                <span className="flex items-start gap-2">
                  <input type="radio" name="paid-ai-use" aria-label="자동으로 사용하지 않음" checked={!routing.allowPaidFallback} onChange={() => choosePaidUse(false, false)} className="mt-1" />
                  <span><strong className="block text-sm">자동으로 사용하지 않음</strong><span className="mt-1 block text-xs leading-5 text-fg-3">유료 키는 비용을 먼저 보여 주는 AI 보조 대화상자에서만 써요.</span></span>
                </span>
              </label>
              <label className={`rounded-xl border p-3 ${routing.allowPaidFallback && routing.preferPaidKeys !== true ? "border-accent bg-accent/5" : "border-line"} ${hasPaidConnection ? "cursor-pointer" : "cursor-not-allowed opacity-60"}`}>
                <span className="flex items-start gap-2">
                  <input type="radio" name="paid-ai-use" aria-label="무료 경로가 끝나면 내 유료 키 사용" disabled={!hasPaidConnection} checked={routing.allowPaidFallback && routing.preferPaidKeys !== true} onChange={() => choosePaidUse(true, false)} className="mt-1" />
                  <span><strong className="block text-sm">무료 경로가 끝나면 사용</strong><span className="mt-1 block text-xs leading-5 text-fg-3">내 무료 키와 ToonStudio AI를 먼저 쓰고, 둘 다 안 될 때만 유료 키를 써요.</span></span>
                </span>
              </label>
              <label className={`rounded-xl border p-3 ${routing.allowPaidFallback && routing.preferPaidKeys === true ? "border-accent bg-accent/5" : "border-line"} ${hasPaidConnection ? "cursor-pointer" : "cursor-not-allowed opacity-60"}`}>
                <span className="flex items-start gap-2">
                  <input type="radio" name="paid-ai-use" aria-label="내 유료 키를 먼저 사용" disabled={!hasPaidConnection} checked={routing.allowPaidFallback && routing.preferPaidKeys === true} onChange={() => choosePaidUse(true, true)} className="mt-1" />
                  <span><strong className="block text-sm">내 유료 키를 먼저 사용</strong><span className="mt-1 block text-xs leading-5 text-fg-3">등록한 순서대로 내 키를 먼저 쓰고, 안 될 때 ToonStudio AI로 넘겨요. 내 계정에 비용이 청구돼요.</span></span>
                </span>
              </label>
            </div>
            {!hasPaidConnection && <p className="text-xs text-fg-3">유료 서비스 키를 등록하면 나머지 옵션을 고를 수 있어요.</p>}
            {routing.allowPaidFallback && unconsentedPaidNames.length > 0 && (
              <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-fg-3" data-paid-unconsented="true">
                <span>{`자동으로 쓰지 않는 유료 키: ${unconsentedPaidNames.join(", ")}`}</span>
                <button
                  type="button"
                  className="min-h-11 rounded-lg px-2 font-semibold text-accent underline underline-offset-2"
                  onClick={includeUnconsentedPaidKeys}
                >
                  이 키도 자동으로 쓰기
                </button>
              </p>
            )}
            {pinnedPaidNames.length > 0 && (
              <p className="text-xs text-warn" data-paid-pinned="true">
                {`“하나만 고정”으로 고른 유료 키(${pinnedPaidNames.join(", ")})는 이 설정과 상관없이 요청마다 내 계정에 비용이 청구돼요.`}
              </p>
            )}
            <p className="sr-only" role="status">{paidUseAnnouncement?.revision === snapshot.revision ? paidUseAnnouncement.text : ""}</p>
          </section>

          <section className="grid gap-3 sm:grid-cols-2" aria-label="AI 데이터와 보안 안내">
            <div className="rounded-2xl border border-line bg-panel/40 p-4">
              <div className="flex items-center gap-2 font-semibold"><ShieldCheck size={17} className="text-good" aria-hidden /> 키 보관</div>
              <p className="mt-2 text-sm leading-6 text-fg-2">기본은 현재 문서 메모리 전용이며, 고급 설정에서 이 기기에 암호화 저장할 수 있어요.</p>
            </div>
            <div className="rounded-2xl border border-line bg-panel/40 p-4">
              <div className="flex items-center gap-2 font-semibold"><Cloud size={17} className="text-accent" aria-hidden /> 외부 전송</div>
              <p className="mt-2 text-sm leading-6 text-fg-2">AI를 실행할 때 프롬프트와 선택한 원고만 해당 공급자에 전송돼요. 결과 적용은 항상 사용자가 결정해요.</p>
            </div>
          </section>
        </div>
      )}

      {view === "order" && (
        <div className="space-y-6">
          <RoutingModeSection routingMode={routing.mode} onChange={(mode) => updateRouting({ mode })} />

          {routing.mode === "automatic" && (
            <section className="space-y-4 rounded-2xl border border-line bg-panel/50 p-5" aria-labelledby="automatic-order-title">
              <div>
                <h3 id="automatic-order-title" className="font-bold">현재 자동 선택 방식</h3>
                <p className="mt-1 text-sm leading-6 text-fg-2">등록한 내 키를 먼저 쓰고, 명확한 한도 소진이나 키 오류일 때만 ToonStudio AI로 안전하게 넘어가요.</p>
              </div>
              <div className="grid gap-3 lg:grid-cols-2">
                <OrderSummary title="1. 내 키" items={connections.filter((item) => item.enabled !== false).map((item) => item.label)} empty="등록한 키가 없어 건너뛰어요" />
                <OrderSummary title="2. ToonStudio AI" items={poolProviderOrder(pool, routing.serverProviderOrder)} empty="ToonStudio AI가 아직 준비되지 않았어요" />
              </div>
              <p className="rounded-xl border border-line bg-card/60 px-3 py-2 text-xs leading-5 text-fg-3">
                네트워크 오류, 시간 초과, 서버 오류처럼 결과 생성 여부가 불확실한 경우에는 중복 생성과 중복 과금을 막기 위해 다른 AI로 자동 재전송하지 않아요.
              </p>
            </section>
          )}

          {routing.mode === "priority" && (
            <>
              <section className="space-y-3 rounded-2xl border border-line bg-panel/50 p-5" aria-labelledby="priority-group-title">
                <div>
                  <h3 id="priority-group-title" className="font-bold">어느 그룹을 먼저 사용할까요?</h3>
                  <p className="mt-1 text-sm text-fg-2">세부 숫자 대신 두 그룹의 앞뒤만 정하면 돼요.</p>
                </div>
                <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="AI 그룹 사용 순서">
                  <SimpleChoice
                    name="priority-group"
                    checked={!readyConnections.length || (readyConnections[0]?.priority ?? 100) >= routing.managedPoolPriority}
                    title="ToonStudio AI 먼저"
                    description="키 없이 쓰는 ToonStudio AI(고성능 → 무료)를 먼저 쓰고 내 키를 다음에 써요."
                    onChange={() => updateRouting({ managedPoolPriority: 1 })}
                  />
                  <SimpleChoice
                    name="priority-group"
                    checked={Boolean(readyConnections.length && (readyConnections[0]?.priority ?? 100) < routing.managedPoolPriority)}
                    title="내 키 먼저"
                    description="내가 등록한 키를 먼저 쓰고, 막히면 ToonStudio AI로 넘어가요."
                    onChange={() => updateRouting({ managedPoolPriority: 999 })}
                    disabled={!readyConnections.length}
                  />
                </div>
              </section>

              <section className="space-y-3 rounded-2xl border border-line bg-panel/50 p-5" aria-labelledby="free-provider-order-title">
                <div>
                  <h3 id="free-provider-order-title" className="font-bold">자동 무료 AI 사용 순서</h3>
                  <p className="mt-1 text-sm text-fg-2">위에 있는 AI를 먼저 시도해요. 사용할 수 없는 공급자는 자동으로 건너뛰어요.</p>
                </div>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {routing.serverProviderOrder.map((id, index) => {
                    const status = pool.mode === "ready" ? pool.status.providers.find((item) => item.id === id) : undefined;
                    return (
                      <OrderRow
                        key={id}
                        index={index}
                        label={status?.label ?? SERVER_PROVIDER_LABELS[id]}
                        detail={status && !status.configured ? "현재 사용 준비 안 됨" : undefined}
                        first={index === 0}
                        last={index === routing.serverProviderOrder.length - 1}
                        onUp={() => moveServerProvider(id, -1)}
                        onDown={() => moveServerProvider(id, 1)}
                      />
                    );
                  })}
                </div>
              </section>

              <section className="space-y-3 rounded-2xl border border-line bg-panel/50 p-5" aria-labelledby="personal-provider-order-title">
                <div>
                  <h3 id="personal-provider-order-title" className="font-bold">내 AI 연결 사용 순서</h3>
                  <p className="mt-1 text-sm text-fg-2">첫 번째 연결이 안 되면 명확한 키·한도 오류일 때만 다음 연결을 사용해요.</p>
                </div>
                {connections.length ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {connections.map((connection, index) => (
                      <OrderRow
                        key={connection.id}
                        index={index}
                        label={connection.label}
                        detail={capabilityList(connection).map((item) => CAPABILITY_LABELS[item]).join(" · ")}
                        first={index === 0}
                        last={index === connections.length - 1}
                        onUp={() => moveConnection(connection.id, -1)}
                        onDown={() => moveConnection(connection.id, 1)}
                      />
                    ))}
                  </div>
                ) : <p className="rounded-xl border border-dashed border-line p-4 text-sm text-fg-2">먼저 개인 AI를 연결해 주세요.</p>}
              </section>
            </>
          )}

          {routing.mode === "manual" && (
            <ManualRouteSettings configuration={configuration} />
          )}
        </div>
      )}

      {view === "advanced" && (
        <div className="space-y-4">
          <div className="rounded-2xl border border-warn/30 bg-warn/5 p-4">
            <div className="flex items-start gap-3">
              <CircleAlert size={18} className="mt-0.5 shrink-0 text-warn" aria-hidden />
              <div>
                <h3 className="font-bold">전문가용 설정</h3>
                <p className="mt-1 text-sm leading-6 text-fg-2">여러 키·모델, 직접 API 주소, 세부 경로, 3D 런타임과 암호화 보관함을 관리해요. 일반적인 연결은 시작하기 화면을 권장해요.</p>
              </div>
            </div>
          </div>
          <Suspense fallback={<div className="rounded-2xl border border-line bg-panel/40 p-6 text-sm text-fg-2" role="status">고급 설정을 불러오는 중…</div>}>
            <UnifiedAiAdvancedSettings />
          </Suspense>
        </div>
      )}
    </section>
  );
}

function SettingsTab({
  active,
  icon,
  label,
  onClick,
}: {
  readonly active: boolean;
  readonly icon: React.ReactNode;
  readonly label: string;
  readonly onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-label={label}
      aria-selected={active}
      onClick={onClick}
      // eslint-disable-next-line shadcn/no-raw-colors -- 오탐: focus-visible:outline-inset은 아웃라인 위치 값으로 색상이 아닌데 룰이 미선언 색 토큰으로 오인한다. 예외 원장: docs/SHADCN_RAW_COLORS_EXCEPTIONS.md
      className={`inline-flex min-h-14 items-center justify-center gap-2 px-2 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-accent ${active ? "bg-accent/10 text-accent" : "text-fg-2 hover:bg-raised hover:text-fg"}`}
    >
      {icon}<span className="hidden sm:inline">{label}</span><span className="sm:hidden">{label.replace("AI ", "")}</span>
    </button>
  );
}

function RoutingModeSection({
  routingMode,
  onChange,
}: {
  readonly routingMode: UserAiRoutingMode;
  readonly onChange: (mode: UserAiRoutingMode) => void;
}) {
  return (
    <section className="space-y-3" aria-labelledby="ai-use-mode-title">
      <div>
        <h3 id="ai-use-mode-title" className="text-lg font-bold">AI 사용 방식</h3>
        <p className="mt-1 text-sm text-fg-2">잘 모르겠다면 자동 추천을 그대로 사용하세요.</p>
      </div>
      <div className="grid gap-3 md:grid-cols-3" role="radiogroup" aria-label="AI 사용 방식">
        {ROUTING_MODES.map((mode) => {
          const selected = routingMode === mode.id;
          return (
            <label key={mode.id} className={`relative cursor-pointer rounded-2xl border p-4 transition-colors ${selected ? "border-accent bg-accent/5" : "border-line bg-panel/40 hover:bg-panel"}`}>
              <span className="flex items-start gap-3">
                <input type="radio" name="ai-routing-mode" aria-label={mode.title} checked={selected} onChange={() => onChange(mode.id)} className="mt-1" />
                <span>
                  <span className="flex flex-wrap items-center gap-2">
                    <strong className="text-sm">{mode.title}</strong>
                    {mode.recommended && <span className="rounded-full bg-accent/10 px-2 py-0.5 text-xs font-bold text-accent">추천</span>}
                  </span>
                  <span className="mt-1 block text-xs leading-5 text-fg-3">{mode.description}</span>
                </span>
              </span>
            </label>
          );
        })}
      </div>
    </section>
  );
}

interface ConnectionWizardProps {
  readonly step: WizardStep;
  readonly providerSearch: string;
  readonly presetResults: readonly FreeAiPreset[];
  readonly selectedPreset: FreeAiPreset | null;
  readonly selectedMeta: (typeof PRESET_DISPLAY)[PresetId] | null;
  readonly label: string;
  readonly baseUrl: string;
  readonly apiKey: string;
  readonly model: string;
  readonly capability: UserAiCapability;
  readonly consent: boolean;
  readonly showSecret: boolean;
  readonly busy: boolean;
  readonly error: string;
  readonly result: string;
  readonly showEndpointField: boolean;
  readonly showModelField: boolean;
  readonly onClose: () => void;
  readonly onSearchChange: (value: string) => void;
  readonly onSelectPreset: (preset: FreeAiPreset) => void;
  readonly onApplyByokPreset: (presetId: string) => void;
  readonly byokPresets: readonly {
    readonly id: string;
    readonly label: string;
    readonly note: string;
  }[];
  readonly onBack: () => void;
  readonly onLabelChange: (value: string) => void;
  readonly onBaseUrlChange: (value: string) => void;
  readonly onApiKeyChange: (value: string) => void;
  readonly onModelChange: (value: string) => void;
  readonly onCapabilityChange: (value: UserAiCapability) => void;
  readonly onConsentChange: (value: boolean) => void;
  readonly onShowSecretChange: (value: boolean) => void;
  readonly onSave: () => void;
}

function ConnectionWizard(props: ConnectionWizardProps) {
  const t = useT();
  return (
    <section className="rounded-3xl border border-accent/30 bg-panel/80 p-4 shadow-sm sm:p-6" aria-labelledby="ai-connection-wizard-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wider text-accent">{props.step === "choose" ? "1 / 2" : props.step === "credentials" ? "2 / 2" : "완료"}</p>
          <h4 id="ai-connection-wizard-title" className="mt-1 text-lg font-bold">
            {props.step === "choose" ? "어떤 AI를 연결할까요?" : props.step === "credentials" ? `${props.selectedMeta?.name ?? "AI"} 연결` : isOpenRouterConnection(props.baseUrl) ? t("shared.aiStatus.privacy.connectionSaved", "연결 정보를 저장했어요. 데이터 처리 확인이 필요해요.") : "AI가 연결됐어요"}
          </h4>
        </div>
        <button type="button" className="grid size-11 place-items-center rounded-xl text-fg-2 hover:bg-raised" aria-label="AI 연결 창 닫기" onClick={props.onClose}>
          <X size={18} />
        </button>
      </div>

      {props.step === "choose" && (
        <div className="mt-5 space-y-4">
          <label className="relative block">
            <Search size={17} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-fg-3" aria-hidden />
            <input className={`${INPUT} pl-10`} value={props.providerSearch} onChange={(event) => props.onSearchChange(event.target.value)} placeholder="AI 서비스 검색" aria-label="AI 서비스 검색" />
          </label>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {props.presetResults.map((preset) => {
              const meta = PRESET_DISPLAY[preset.id];
              return (
                <button
                  key={preset.id}
                  type="button"
                  className="group min-h-32 rounded-2xl border border-line bg-card/60 p-4 text-left transition-colors hover:border-accent hover:bg-accent/5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                  onClick={() => props.onSelectPreset(preset)}
                >
                  <span className="flex items-start justify-between gap-2">
                    <span className="grid size-10 place-items-center rounded-xl bg-accent/10 font-bold text-accent" aria-hidden>{meta.name.slice(0, 1)}</span>
                    {meta.badge && <span className="rounded-full bg-raised px-2 py-1 text-xs font-bold text-fg-2">{meta.badge}</span>}
                  </span>
                  <strong className="mt-3 block text-sm">{meta.name}</strong>
                  <span className="mt-1 block text-xs leading-5 text-fg-3">{meta.description}</span>
                </button>
              );
            })}
          </div>
          {!props.presetResults.length && <p className="rounded-xl border border-dashed border-line p-4 text-sm text-fg-2">검색 결과가 없어요. 기타 AI 서비스를 선택해 직접 연결할 수 있어요.</p>}
        </div>
      )}

      {props.step === "credentials" && props.selectedPreset && (
        <div className="mt-5 space-y-4">
          <div className="rounded-2xl border border-line bg-card/60 p-4">
            <div className="flex items-start gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-accent/10 font-bold text-accent" aria-hidden>{props.selectedMeta?.name.slice(0, 1)}</span>
              <div>
                <strong>{props.selectedMeta?.name}</strong>
                <p className="mt-1 text-xs leading-5 text-fg-3">{props.selectedMeta?.description}</p>
                {props.selectedPreset.docsUrl && (
                  <a href={props.selectedPreset.docsUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex min-h-8 items-center gap-1 text-xs font-semibold text-accent hover:underline">
                    API 키 만드는 방법 <ExternalLink size={12} aria-hidden />
                  </a>
                )}
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-line bg-card/60 p-4">
            <p className="text-sm font-semibold">BYOK 프리셋</p>
            <p className="mt-1 text-xs leading-5 text-fg-3">
              OpenAI 호환 주소를 위저드 주소에 채워요. 키는 건드리지 않고,
              모델명은 그대로 유지돼요.
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              {props.byokPresets.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  className="rounded-xl border border-line bg-panel px-3 py-2 text-xs font-semibold text-fg hover:border-accent"
                  title={preset.note}
                  onClick={() => props.onApplyByokPreset(preset.id)}
                >
                  {preset.label}
                </button>
              ))}
            </div>
          </div>

          {props.selectedPreset.id === "custom-cloud" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-sm font-semibold">연결 이름</span>
                <input className={INPUT} value={props.label} onChange={(event) => props.onLabelChange(event.target.value)} placeholder="예: 내 이미지 AI" />
              </label>
              <label className="space-y-1">
                <span className="text-sm font-semibold">사용 기능</span>
                <select className={INPUT} value={props.capability} onChange={(event) => props.onCapabilityChange(event.target.value as UserAiCapability)}>
                  {USER_AI_CAPABILITIES.map((capability) => <option key={capability} value={capability}>{CAPABILITY_LABELS[capability]}</option>)}
                </select>
              </label>
            </div>
          )}

          {props.showEndpointField && (
            <label className="block space-y-1">
              <span className="text-sm font-semibold">공개 HTTPS API 주소</span>
              <input className={INPUT} type="url" value={props.baseUrl} onChange={(event) => props.onBaseUrlChange(event.target.value)} placeholder="https://api.example.com/v1" spellCheck={false} />
              <span className="block text-xs leading-5 text-fg-3">localhost와 사설망 주소는 보안을 위해 사용할 수 없어요.</span>
            </label>
          )}

          <label className="block space-y-1">
            <span className="text-sm font-semibold">API Key</span>
            <span className="relative block">
              <input
                className={`${INPUT} pr-12`}
                type={props.showSecret ? "text" : "password"}
                value={props.apiKey}
                onChange={(event) => props.onApiKeyChange(event.target.value)}
                placeholder="발급받은 키를 붙여넣으세요"
                autoComplete="off"
                spellCheck={false}
              />
              <button type="button" className="absolute right-0 top-0 grid size-11 place-items-center rounded-xl text-xs font-semibold text-fg-3 hover:bg-raised" onClick={() => props.onShowSecretChange(!props.showSecret)} aria-label={props.showSecret ? "API 키 숨기기" : "API 키 표시"}>
                {props.showSecret ? "숨김" : "보기"}
              </button>
            </span>
          </label>

          {props.showModelField ? (
            <label className="block space-y-1">
              <span className="text-sm font-semibold">사용할 모델</span>
              <input className={INPUT} value={props.model} onChange={(event) => props.onModelChange(event.target.value)} placeholder="공급자 콘솔에 표시된 모델 이름" spellCheck={false} />
              <span className="block text-xs leading-5 text-fg-3">무료로 사용할 모델 이름을 공급자 콘솔에서 확인해 주세요. 앱이 유료 모델을 임의로 고르지 않아요.</span>
            </label>
          ) : (
            <div className="flex items-start gap-2 rounded-xl border border-line bg-card/60 px-3 py-3 text-sm">
              <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-good" aria-hidden />
              <span><strong className="block">추천 모델 자동 설정</strong><span className="mt-1 block text-xs text-fg-3">이 서비스의 검토된 무료 모델 설정을 사용해요.</span></span>
            </div>
          )}

          <label className="flex min-h-11 items-start gap-3 rounded-xl border border-line p-3 text-sm leading-6">
            <input type="checkbox" checked={props.consent} onChange={(event) => props.onConsentChange(event.target.checked)} className="mt-1.5" />
            <span>{props.selectedPreset?.costPolicy === "openrouter-free"
              ? <>{t("shared.aiStatus.settings.openRouterTransfer", "프롬프트와 선택한 작업물이 OpenRouter로 전송돼요.")}{" "}
                {t("shared.aiStatus.settings.openRouterFreeConfirmation", "OpenRouter 계정에서 이 키의 추가 과금이 차단되고 조직이 강제하는 유료 플러그인이 모두 꺼져 있는지 확인했어요.")}</>
              : "프롬프트와 선택한 작업물이 이 AI 서비스로 전송되며, 무료 한도 또는 내 공급자 계정의 비용 조건이 적용될 수 있음을 확인했어요."}</span>
          </label>

          {props.error && <p role="alert" className="rounded-xl border border-bad/40 bg-bad/5 p-3 text-sm text-bad">{props.error}</p>}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={QUIET_BUTTON} onClick={props.onBack} disabled={props.busy}>← 다른 AI 선택</button>
            <button type="button" className={PRIMARY_BUTTON} onClick={props.onSave} disabled={props.busy || !props.consent}>
              {props.busy ? "연결 확인 중…" : "연결하기"}
            </button>
          </div>
        </div>
      )}

      {props.step === "done" && (
        <div className="mt-6 rounded-2xl border border-good/30 bg-good/5 p-5 text-center">
          <span className="mx-auto grid size-12 place-items-center rounded-full bg-good/15 text-good" aria-hidden><Check size={23} /></span>
          <h5 className="mt-3 font-bold">{props.selectedMeta?.name} {isOpenRouterConnection(props.baseUrl) ? t("shared.aiStatus.privacy.keySaved", "키 저장 완료") : "연결 완료"}</h5>
          <p className="mt-2 text-sm leading-6 text-fg-2">{props.result}</p>
          <button type="button" className={`${PRIMARY_BUTTON} mt-4`} onClick={props.onClose}>완료</button>
        </div>
      )}
    </section>
  );
}

function SimpleChoice({
  name,
  checked,
  title,
  description,
  onChange,
  disabled = false,
}: {
  readonly name: string;
  readonly checked: boolean;
  readonly title: string;
  readonly description: string;
  readonly onChange: () => void;
  readonly disabled?: boolean;
}) {
  return (
    <label className={`rounded-xl border p-3 ${checked ? "border-accent bg-accent/5" : "border-line"} ${disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer"}`}>
      <span className="flex items-start gap-2">
        <input type="radio" name={name} aria-label={title} checked={checked} disabled={disabled} onChange={onChange} className="mt-1" />
        <span><strong className="block text-sm">{title}</strong><span className="mt-1 block text-xs leading-5 text-fg-3">{description}</span></span>
      </span>
    </label>
  );
}

function OrderSummary({
  title,
  items,
  empty,
}: {
  readonly title: string;
  readonly items: readonly string[];
  readonly empty: string;
}) {
  return (
    <div className="rounded-2xl border border-line bg-card/60 p-4">
      <h4 className="text-sm font-bold">{title}</h4>
      {items.length ? (
        <ol className="mt-3 space-y-2">
          {items.map((item, index) => (
            <li key={`${item}-${index}`} className="flex items-center gap-2 text-sm text-fg-2">
              <span className="grid size-6 shrink-0 place-items-center rounded-full bg-raised text-xs font-bold text-fg-3">{index + 1}</span>
              <span className="truncate">{item}</span>
            </li>
          ))}
        </ol>
      ) : <p className="mt-3 text-sm text-fg-3">{empty}</p>}
    </div>
  );
}

function OrderRow({
  index,
  label,
  detail,
  first,
  last,
  onUp,
  onDown,
}: {
  readonly index: number;
  readonly label: string;
  readonly detail?: string;
  readonly first: boolean;
  readonly last: boolean;
  readonly onUp: () => void;
  readonly onDown: () => void;
}) {
  return (
    <div className="flex min-h-16 items-center gap-3 rounded-xl border border-line bg-card/60 p-3">
      <span className="grid size-7 shrink-0 place-items-center rounded-full bg-raised text-xs font-bold text-fg-3">{index + 1}</span>
      <span className="min-w-0 flex-1"><strong className="block truncate text-sm">{label}</strong>{detail && <span className="mt-0.5 block truncate text-xs text-fg-3">{detail}</span>}</span>
      <span className="flex shrink-0 gap-1">
        <button type="button" className="grid size-11 place-items-center rounded-xl border border-line text-fg-2 hover:bg-raised disabled:opacity-30" disabled={first} onClick={onUp} aria-label={`${label} 위로`}><ArrowUp size={15} /></button>
        <button type="button" className="grid size-11 place-items-center rounded-xl border border-line text-fg-2 hover:bg-raised disabled:opacity-30" disabled={last} onClick={onDown} aria-label={`${label} 아래로`}><ArrowDown size={15} /></button>
      </span>
    </div>
  );
}

function ManualRouteSettings({ configuration }: { readonly configuration: UserAiConfiguration }) {
  return (
    <section className="space-y-4 rounded-2xl border border-line bg-panel/50 p-5" aria-labelledby="manual-route-title">
      <div>
        <h3 id="manual-route-title" className="font-bold">기능마다 사용할 AI 고정</h3>
        <p className="mt-1 text-sm leading-6 text-fg-2">선택한 AI, 키, 모델만 사용해요. 실패해도 다른 경로로 자동 전환하지 않아요.</p>
      </div>
      <div className="space-y-4">
        {USER_AI_CAPABILITIES.map((capability) => (
          <ManualCapabilityRoute key={capability} capability={capability} configuration={configuration} />
        ))}
      </div>
    </section>
  );
}

function ManualCapabilityRoute({
  capability,
  configuration,
}: {
  readonly capability: UserAiCapability;
  readonly configuration: UserAiConfiguration;
}) {
  const connectionId = configuration.routeAssignments?.[capability]?.connectionId
    ?? configuration.assignments[capability]
    ?? "";
  const connection = configuration.connections.find((item) => item.id === connectionId);
  const keys = connection ? userAiConnectionApiKeys(connection) : [];
  const models = connection ? userAiConnectionModels(connection, capability) : [];
  const assignment = configuration.routeAssignments?.[capability];
  const candidates = configuration.connections.filter((item) =>
    item.enabled !== false && userAiConnectionModels(item, capability).length > 0,
  );

  const setAssignment = (value: { connectionId: string; apiKeyId: string | null; modelId: string | null } | null) => {
    setUserAiConfiguration({
      ...configuration,
      assignments: { ...configuration.assignments, [capability]: value?.connectionId ?? null },
      routeAssignments: {
        text: configuration.routeAssignments?.text ?? null,
        image: configuration.routeAssignments?.image ?? null,
        inference: configuration.routeAssignments?.inference ?? null,
        "three-d": configuration.routeAssignments?.["three-d"] ?? null,
        [capability]: value,
      },
    });
  };

  return (
    <fieldset className="rounded-2xl border border-line bg-card/60 p-4">
      <legend className="px-1 text-sm font-bold">{CAPABILITY_LABELS[capability]}</legend>
      <div className="mt-2 grid gap-3 lg:grid-cols-3">
        <label className="space-y-1">
          <span className="text-xs font-semibold text-fg-2">AI 서비스</span>
          <select className={INPUT} value={connectionId} onChange={(event) => {
            const next = configuration.connections.find((item) => item.id === event.target.value);
            const nextKey = next ? userAiConnectionApiKeys(next)[0] : undefined;
            const nextModel = next ? userAiConnectionModels(next, capability)[0] : undefined;
            setAssignment(next && nextKey && nextModel ? { connectionId: next.id, apiKeyId: nextKey.id, modelId: nextModel.id } : null);
          }}>
            <option value="">사용하지 않음</option>
            {candidates.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold text-fg-2">키</span>
          <select className={INPUT} disabled={!connection} value={assignment?.apiKeyId ?? keys[0]?.id ?? ""} onChange={(event) => connection && setAssignment({ connectionId: connection.id, apiKeyId: event.target.value || null, modelId: assignment?.modelId ?? models[0]?.id ?? null })}>
            {keys.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
        <label className="space-y-1">
          <span className="text-xs font-semibold text-fg-2">모델</span>
          <select className={INPUT} disabled={!connection} value={assignment?.modelId ?? models[0]?.id ?? ""} onChange={(event) => connection && setAssignment({ connectionId: connection.id, apiKeyId: assignment?.apiKeyId ?? keys[0]?.id ?? null, modelId: event.target.value || null })}>
            {models.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </label>
      </div>
    </fieldset>
  );
}
