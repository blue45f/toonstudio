import { ChevronRight, CircleAlert, Cloud, Layers, ShieldCheck } from "lucide-react";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";

import { PageExtra } from "@/shared/components/scene/PageExtras";
import { SceneSwitch } from "@/shared/components/scene/SceneSwitch";
import { formatI18nTemplate, useBilingual } from "@/shared/lib/i18n-bilingual-copy";
import { lazyRetry } from "@/shared/lib/lazy-retry";

import { openRouterConnectionPrivacyIssue } from "./ai-data-transfer-policy";
import { AiCapabilityStatusBoard } from "./AiCapabilityStatusBoard";
import { AiQuickKeyPanel } from "./AiQuickKeyPanel";
import {
  connectionFromFreeAiPreset,
  FREE_AI_PRESETS,
  freeAiConnectionPolicyIssue,
  freeAiConnectionSetupIssue,
  type FreeAiPreset,
} from "./free-ai-policy";
import { getFreeAiPoolStatus } from "./free-ai-pool-status";
import {
  applyByokPresetToWizard,
  STUDIO_AI_BYOK_PROVIDER_PRESETS,
} from "./studio-ai-byok-wizard-adapter";
import { useGenerativeAiOn } from "./generative-ai-switch";
import { GenerativeAiSwitchCard } from "./GenerativeAiSwitchCard";
import { AiHomeSection } from "./UnifiedAiSettingsHome";
import { AiOrderSection, SimpleChoice } from "./UnifiedAiSettingsOrder";
import {
  PRESET_DISPLAY,
  PRIMARY_BUTTON,
  ROUTING_MODES,
  capabilityList,
  noticeCopy,
  orderedConnections,
  pickCopy,
} from "./UnifiedAiSettingsShared";
import type { PoolState, PresetId, UnifiedAiSettingsView, WizardStep } from "./UnifiedAiSettingsShared";
import { useUnifiedAiSettingsViews } from "./UnifiedAiSettingsViews";
import { ConnectionWizard } from "./UnifiedAiSettingsWizard";
import {
  getUserAiSnapshot,
  setUserAiConfiguration,
  userAiConnectionsForCapability,
  userAiTextKeyOrder,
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
  userAiRoutingSettings,
  USER_AI_CAPABILITIES,
  withPaidAutoUseChoice,
  type UserAiCapability,
  type UserAiConnection,
} from "./user-ai-types";

const UnifiedAiAdvancedSettings = lazyRetry(async () => {
  const module = await import("./UnifiedAiAdvancedSettings");
  return { default: module.UnifiedAiAdvancedSettings };
}, "UnifiedAiAdvancedSettings");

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

function connectionIsReady(connection: UserAiConnection): boolean {
  return capabilityList(connection).some((capability) =>
    resolvedUserAiRoutes(connection, capability).some((route) => freeAiConnectionPolicyIssue(route, capability) === null),
  );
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
  title: givenTitle,
  description: givenDescription,
  className = "",
}: UnifiedAiSettingsEntryCardProps) {
  const t = useBilingual("UnifiedAiSettings");
  const title = givenTitle ?? t("AI 연결과 사용 순서", "AI connections and order");
  const description = givenDescription ?? t("키 없이도 바로 쓰고, 내 키·사용 순서는 AI 설정 한 곳에서 관리해요.", "Start without a key. Manage your keys and their order in AI settings.");
  const snapshot = useUserAi();
  const connections = snapshot.configuration.connections.filter((connection) => connection.enabled !== false);
  const configured = connections.filter(connectionIsReady).length;
  const routing = userAiRoutingSettings(snapshot.configuration);
  const routingMode = ROUTING_MODES.find((item) => item.id === routing.mode);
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
                  ? formatI18nTemplate(t("내 AI {count}개 연결됨 · {mode}", "My AI: {count} connected · {mode}"), {
                    count: configured,
                    mode: routingMode ? pickCopy(t, routingMode.title) : "",
                  })
                  : t("키 없이 ToonStudio AI로 바로 시작할 수 있어요", "Start right away with ToonStudio AI, no key needed")}
              </p>
            </div>
          </div>
          <p className="mt-3 max-w-2xl text-sm leading-6 text-fg-2">{description}</p>
        </div>
        <a
          href={`/settings/ai?source=${source}`}
          className={`${PRIMARY_BUTTON} shrink-0`}
        >
          {t("AI 설정 열기", "Open AI settings")} <ChevronRight size={16} aria-hidden />
        </a>
      </div>
    </section>
  );
}

export interface UnifiedAiSettingsProps {
  /** 보일 화면. onViewChange와 함께 주면 바깥(쪽 머리)이 고르고, 없으면 스스로 이름표를 단다. */
  readonly view?: UnifiedAiSettingsView;
  readonly onViewChange?: (view: UnifiedAiSettingsView) => void;
}

/** AI 설정 본문. 한 번에 한 화면만 보인다. */
export function UnifiedAiSettings({ view: givenView, onViewChange }: UnifiedAiSettingsProps = {}) {
  const t = useBilingual("UnifiedAiSettings");
  const viewItems = useUnifiedAiSettingsViews();
  const generativeAiOn = useGenerativeAiOn();
  const [ownView, setOwnView] = useState<UnifiedAiSettingsView>(givenView ?? "home");
  const view = onViewChange ? givenView ?? "home" : ownView;
  const snapshot = useUserAi();
  // 화면을 연 뒤 바뀐 알림(저장·잠금 결과)만 본문에 보인다. 늘 같은 보관 안내는 귀퉁이 단추에 있다.
  const [openingNotice] = useState(snapshot.notice);
  const pool = useFreeAiPoolState();
  const configuration = snapshot.configuration;
  const routing = userAiRoutingSettings(configuration);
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
    setPaidUseAnnouncement({ text: formatI18nTemplate(t("자동으로 쓰는 유료 키에 넣었어요: {names}", "Added to automatic paid keys: {names}"), { names }), revision: getUserAiSnapshot().revision });
    // 누른 버튼은 안내와 함께 사라진다. 포커스를 잃지 않게 지금 고른 선택지로 옮긴다.
    paidChoiceRef.current?.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.focus({ preventScroll: true });
  };
  const readyCapabilities = new Set(readyConnections.flatMap(capabilityList));
  const managedTextState = pool.mode === "loading"
    ? "checking" as const
    : pool.mode === "ready" && pool.status.configured
      ? "ready" as const
      : "unavailable" as const;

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
    setWizardLabel(pickCopy(t, PRESET_DISPLAY[preset.id].name));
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
      setWizardError(t("알 수 없는 AI 서비스예요.", "Unknown AI service."));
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
      if (!preset) throw new Error(t("선택한 AI 서비스를 다시 선택해 주세요.", "Choose the AI service again."));
      if (!wizardApiKey.trim()) throw new Error(t("API 키를 입력해 주세요.", "Enter an API key."));
      if (!wizardModel.trim()) throw new Error(t("사용할 모델 이름을 입력해 주세요.", "Enter a model name."));
      if (!wizardBaseUrl.trim()) throw new Error(t("공개 HTTPS API 주소를 입력해 주세요.", "Enter a public HTTPS API address."));
      if (!wizardConsent) throw new Error(t("외부 전송과 비용 조건을 확인해 주세요.", "Confirm the data transfer and cost terms."));

      const id = crypto.randomUUID();
      const apiKeyId = "key-1";
      const modelProfileId = "model-1";
      const connection: UserAiConnection = {
        ...structuredClone(EMPTY_AI_CONNECTION),
        ...connectionFromFreeAiPreset(preset),
        id,
        label: wizardLabel.trim() || pickCopy(t, PRESET_DISPLAY[preset.id].name),
        baseUrl: wizardBaseUrl.trim(),
        apiKey: wizardApiKey.trim(),
        textModel: wizardCapability === "text" ? wizardModel.trim() : "",
        imageModel: wizardCapability === "image" ? wizardModel.trim() : "",
        enabled: true,
        priority: Math.min(990, Math.max(10, (connections.length + 1) * 10)),
        apiKeys: [{
          id: apiKeyId,
          label: t("기본 키", "Default key"),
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
      if (!route) throw new Error(t("사용할 키와 모델을 확인해 주세요.", "Check the key and model."));
      const policyIssue = freeAiConnectionSetupIssue(route, wizardCapability);
      if (policyIssue) throw new Error(policyIssue);

      let verificationMessage = t("연결 정보를 확인하고 안전하게 저장했어요.", "Connection checked and saved safely.");
      if (wizardCapability === "text") {
        const path = route.costPolicy === "openrouter-free" ? "/key" : "/models";
        try {
          await userAiJson("text", path, undefined, { connection: route, connectionId: connection.id, maxBytes: 1024 * 1024 });
          verificationMessage = t("API 키 확인까지 완료했어요.", "API key checked.");
        } catch (error) {
          if (error instanceof UserAiTransportError && error.code === "authentication") {
            throw new Error(t("키를 확인해 주세요. 입력한 API 키로 인증할 수 없어요.", "Check the key. This API key was not accepted."), { cause: error });
          }
          verificationMessage = isUserAiQuotaExhaustion(error)
            ? t("키는 저장했지만 현재 무료 사용량이 소진되어 있어요.", "Key saved, but its free allowance is used up for now.")
            : t("키를 저장했어요. 공급자의 브라우저 연결 제한 때문에 자동 확인은 완료하지 못했어요.", "Key saved. The provider limits browser connections, so it could not be checked automatically.");
        }
      }

      if (getUserAiSnapshot().revision !== startingRevision) {
        throw new Error(t("연결 확인 중 AI 설정이 변경됐어요. 키를 다시 입력해 주세요.", "AI settings changed during the check. Enter the key again."));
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
      setWizardError(error instanceof Error ? error.message : t("AI 연결을 저장하지 못했어요.", "Could not save the AI connection."));
    } finally {
      setWizardBusy(false);
    }
  };

  const presetResults = useMemo(() => {
    const query = providerSearch.trim().toLocaleLowerCase();
    const order = [...FREE_AI_PRESETS].sort((left, right) => {
      const leftRank = PRESET_DISPLAY[left.id].recommended ? 0 : left.id === "custom-cloud" ? 2 : 1;
      const rightRank = PRESET_DISPLAY[right.id].recommended ? 0 : right.id === "custom-cloud" ? 2 : 1;
      return leftRank - rightRank || PRESET_DISPLAY[left.id].name.ko.localeCompare(PRESET_DISPLAY[right.id].name.ko);
    });
    if (!query) return order;
    return order.filter((preset) => {
      const meta = PRESET_DISPLAY[preset.id];
      return `${pickCopy(t, meta.name)} ${pickCopy(t, meta.description)} ${preset.label}`.toLocaleLowerCase().includes(query);
    });
  }, [providerSearch, t]);

  const selectedPreset = selectedPresetId
    ? FREE_AI_PRESETS.find((preset) => preset.id === selectedPresetId) ?? null
    : null;
  const selectedMeta = selectedPreset ? PRESET_DISPLAY[selectedPreset.id] : null;
  const showEndpointField = selectedPreset?.id === "custom-cloud"
    || Boolean(selectedPreset?.baseUrl.includes("YOUR_WORKSPACE_ID"));
  const showModelField = selectedPreset?.id === "custom-cloud"
    || !selectedPreset?.textModel
    || !selectedPreset?.imageModel && wizardCapability === "image";

  const notice = (
    <p className="m-0 text-sm leading-6 text-fg-2" role="status">{noticeCopy(t, snapshot.notice)}</p>
  );
  const poolStatus = pool.mode === "ready" ? pool.status : null;
  const paidUse = pinnedPaidNames.length > 0
    ? "pinned" as const
    : !routing.allowPaidFallback || !hasPaidConnection
      ? "off" as const
      : routing.preferPaidKeys === true ? "first" as const : "after-free" as const;

  return (
    <section data-unified-ai-settings="true" className="space-y-5 text-fg" aria-label={t("통합 AI 설정", "AI settings")}>
      {onViewChange ? null : (
        <SceneSwitch label={t("AI 설정 화면", "AI settings view")} items={viewItems.map((item) => ({ ...item, active: item.id === view, onSelect: () => setOwnView(item.id) }))} />
      )}

      {view === "home" && <GenerativeAiSwitchCard />}
      {/* 꺼 두면 «AI를 사용할 준비가 됐어요»가 거짓이 된다. */}
      {view === "home" && generativeAiOn && (
        <AiHomeSection pool={pool} readyCount={readyConnections.length} keyOrder={userAiTextKeyOrder(configuration)} paidUse={paidUse} />
      )}

      {!snapshot.notice ? null : snapshot.notice === openingNotice ? <PageExtra>{notice}</PageExtra> : notice}

      {view === "keys" && (
        wizardOpen ? (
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
            poolStatus={poolStatus}
            poolCheckFailed={pool.mode === "error"}
            onOpenAdvancedWizard={openWizard}
          />
        )
      )}

      {view === "order" && (
        <AiOrderSection configuration={configuration} pool={pool} connections={connections} readyConnections={readyConnections} />
      )}

      {view === "cost" && (
        <section className="space-y-3" aria-labelledby="paid-ai-title">
          <h3 id="paid-ai-title" className="text-lg font-bold">{t("유료 키 자동 사용", "Automatic paid key use")}</h3>
          <div ref={paidChoiceRef} className="grid gap-3 md:grid-cols-3" role="radiogroup" aria-label={t("유료 AI 자동 사용", "Automatic paid AI use")}>
            <SimpleChoice
              name="paid-ai-use"
              ariaLabel={t("자동으로 사용하지 않음", "Off, never use paid keys automatically")}
              title={t("안 씀", "Off")}
              description={t("돈이 드는 키는 값을 먼저 보여 준 뒤에만 써요.", "Paid keys are used only after you see the price.")}
              checked={!routing.allowPaidFallback}
              onChange={() => choosePaidUse(false, false)}
            />
            <SimpleChoice
              name="paid-ai-use"
              ariaLabel={t("무료 경로가 끝나면 내 유료 키 사용", "After free, use your paid keys when free AI runs out")}
              title={t("무료 다음에", "After free")}
              description={t("무료 AI가 모두 안 될 때만 내 계정에서 돈이 나가요.", "Your account is charged only when no free AI works.")}
              checked={routing.allowPaidFallback && routing.preferPaidKeys !== true}
              disabled={!hasPaidConnection}
              onChange={() => choosePaidUse(true, false)}
            />
            <SimpleChoice
              name="paid-ai-use"
              ariaLabel={t("내 유료 키를 먼저 사용", "Paid first, use your paid keys before free AI")}
              title={t("유료 먼저", "Paid first")}
              description={t("내 키를 등록한 순서대로 먼저 써요. 내 계정에서 돈이 나가요.", "Uses your keys first, in the order you added them. Your account is charged.")}
              checked={routing.allowPaidFallback && routing.preferPaidKeys === true}
              disabled={!hasPaidConnection}
              onChange={() => choosePaidUse(true, true)}
            />
          </div>
          {!hasPaidConnection && <p className="text-sm text-fg-2">{t("유료 서비스 키를 등록하면 나머지 옵션을 고를 수 있어요.", "Add a paid service key to choose the other options.")}</p>}
          {routing.allowPaidFallback && unconsentedPaidNames.length > 0 && (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-fg-2" data-paid-unconsented="true">
              <span>{formatI18nTemplate(t("자동으로 쓰지 않는 유료 키: {names}", "Paid keys not used automatically: {names}"), { names: unconsentedPaidNames.join(", ") })}</span>
              <button
                type="button"
                className="min-h-11 rounded-lg px-2 font-semibold text-accent underline underline-offset-2"
                onClick={includeUnconsentedPaidKeys}
              >
                {t("이 키도 자동으로 쓰기", "Use these automatically too")}
              </button>
            </p>
          )}
          {pinnedPaidNames.length > 0 && (
            <p className="text-sm text-warn" data-paid-pinned="true">
              {formatI18nTemplate(
                t("“하나만 고정”으로 고른 유료 키({names})는 이 설정과 상관없이 요청마다 내 계정에 비용이 청구돼요.", "Paid keys chosen with “Pin one” ({names}) charge your account on every request, whatever is set here."),
                { names: pinnedPaidNames.join(", ") },
              )}
            </p>
          )}
          <p className="sr-only" role="status">{paidUseAnnouncement?.revision === snapshot.revision ? paidUseAnnouncement.text : ""}</p>
        </section>
      )}

      {view === "status" && (
        <AiCapabilityStatusBoard
          managedText={managedTextState}
          userText={readyCapabilities.has("text")}
          userImage={readyCapabilities.has("image")}
          userInference={readyCapabilities.has("inference")}
          userThreeD={readyCapabilities.has("three-d")}
        />
      )}

      {view === "advanced" && (
        <>
          <h3 className="flex items-center gap-2 text-lg font-bold">
            <CircleAlert size={18} className="shrink-0 text-warn" aria-hidden /> {t("전문가용 설정", "Expert settings")}
          </h3>
          <Suspense fallback={<div className="py-6 text-sm text-fg-2" role="status">{t("고급 설정을 불러오는 중…", "Loading advanced settings…")}</div>}>
            <UnifiedAiAdvancedSettings />
          </Suspense>
        </>
      )}

      <PageExtra>
        <section className="space-y-2" aria-label={t("AI 데이터와 보안 안내", "AI data and security")}>
          <p className="m-0 flex items-start gap-2"><ShieldCheck size={17} className="mt-0.5 shrink-0 text-good" aria-hidden /> {t("내 키는 이 화면이 열린 동안만 남아 있어요. 고급 설정에서 이 기기에 암호로 잠가 둘 수 있어요.", "Your keys stay only while this page is open. In Advanced, you can lock them on this device with a password.")}</p>
          <p className="m-0 flex items-start gap-2"><Cloud size={17} className="mt-0.5 shrink-0 text-accent" aria-hidden /> {t("AI를 쓸 때 적은 글과 고른 원고만 그 AI 회사로 보내요. 결과를 원고에 넣을지는 내가 정해요.", "Only the text you write and the pages you choose go to that AI company. You decide whether a result goes into your work.")}</p>
        </section>
      </PageExtra>
    </section>
  );
}
